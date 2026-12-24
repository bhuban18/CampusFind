import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import type { CampusItem, VisualAnalysisProfile } from '../src/types.ts';
import {
  evaluateItemPairWithGemini,
  extractVisualAnalysisWithGemini,
  GEMINI_VISION_MODEL,
  MAX_GEMINI_CANDIDATES_TO_EVALUATE,
  selectTopCandidatesForGemini,
} from './aiMatchingEngine.ts';

interface InlineImagePart {
  inlineData: {
    mimeType: string;
    data: string;
  };
  byteLength: number;
  sha256: string;
}

function getStatelessAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
}

function parseImageDataUrl(dataUrl?: string, fallbackMimeType?: string): {
  part: InlineImagePart;
  sha256: string;
} | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const trimmed = dataUrl.trim();
  const dataUrlMatch = trimmed.match(
    /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i
  );

  let rawMime = '';
  let cleanBase64 = '';
  if (dataUrlMatch) {
    rawMime = dataUrlMatch[1].toLowerCase();
    cleanBase64 = dataUrlMatch[2].replace(/\s+/g, '');
  } else if (
    fallbackMimeType &&
    /^image\/(?:jpeg|jpg|png|webp)$/i.test(fallbackMimeType.trim()) &&
    /^[A-Za-z0-9+/=\s]+$/.test(trimmed)
  ) {
    rawMime = fallbackMimeType.trim().toLowerCase();
    cleanBase64 = trimmed.replace(/\s+/g, '');
  } else {
    return null;
  }

  const mimeType =
    rawMime === 'image/png' ? 'image/png' : rawMime === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
    return null;
  }
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return {
    part: {
      inlineData: {
        mimeType,
        data: buffer.toString('base64'),
      },
      byteLength: buffer.length,
      sha256,
    },
    sha256,
  };
}

function redactSecret(text: string): string {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (key && key.length >= 8 && text.includes(key)) {
    return text.split(key).join('[REDACTED]');
  }
  return text;
}

function sendGeminiError(
  res: Response,
  err: unknown,
  fallbackMessage: string,
  fallbackCode: string
) {
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  let message = rawMessage || fallbackMessage;
  let upstreamStatus: number | undefined =
    typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number'
      ? err.status
      : undefined;
  let upstreamCode = '';

  const jsonStart = rawMessage.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
      };
      if (parsed?.error) {
        if (typeof parsed.error.code === 'number') upstreamStatus = parsed.error.code;
        if (typeof parsed.error.status === 'string') upstreamCode = parsed.error.status;
        if (typeof parsed.error.message === 'string' && parsed.error.message.trim()) {
          message = parsed.error.message.trim();
        }
      }
    } catch {
      // Keep original message if not JSON
    }
  }

  const isPermissionDenied =
    upstreamStatus === 403 || upstreamCode === 'PERMISSION_DENIED' || /PERMISSION_DENIED/i.test(rawMessage);
  const isQuotaExceeded =
    upstreamStatus === 429 || upstreamCode === 'RESOURCE_EXHAUSTED' || /RESOURCE_EXHAUSTED/i.test(rawMessage);
  const isInvalidKey =
    /API_KEY_INVALID|API key not valid/i.test(rawMessage) || upstreamCode === 'INVALID_ARGUMENT';

  let httpStatus = 502;
  let code = fallbackCode;
  let clientMessage = redactSecret(message);

  if (isPermissionDenied) {
    httpStatus = 403;
    code = 'GEMINI_PERMISSION_DENIED';
    if (/free tier is not available/i.test(message)) {
      clientMessage =
        'Gemini API free tier is not available for the selected project key. Please select a billing-enabled API key in Settings > Secrets or enable billing for the project.';
    }
  } else if (isQuotaExceeded) {
    httpStatus = 429;
    code = 'GEMINI_QUOTA_EXCEEDED';
  } else if (isInvalidKey) {
    httpStatus = 400;
    code = 'GEMINI_API_KEY_INVALID';
    clientMessage =
      'The configured Gemini API key was rejected. Please verify GEMINI_API_KEY in Settings > Secrets.';
  }

  return res.status(httpStatus).json({
    error: clientMessage || fallbackMessage,
    code,
  });
}

function respondNoGeminiKey(res: Response) {
  return res.status(503).json({
    error:
      'Gemini AI matching requires GEMINI_API_KEY to be configured in your server environment secrets.',
    code: 'NO_API_KEY',
  });
}

export function registerStatelessAiRoutes(app: Express) {
  // Stateless photo trait extraction (does not require Supabase)
  app.post('/api/ai/analyze-item', async (req: Request, res: Response) => {
    const ai = getStatelessAiClient();
    if (!ai) return respondNoGeminiKey(res);

    const { imageBase64, mimeType, fileName, title, description, category } = req.body as {
      imageBase64?: string;
      mimeType?: string;
      fileName?: string;
      title?: string;
      description?: string;
      category?: string;
    };

    const parsed = parseImageDataUrl(imageBase64, mimeType);
    if (!parsed) {
      return res.status(400).json({
        error: 'Please upload a valid JPG, PNG, or WEBP photograph (under 5 MB).',
        code: 'INVALID_IMAGE',
      });
    }

    try {
      const result = await extractVisualAnalysisWithGemini(ai, parsed.part, {
        fileName,
        title,
        description,
        category,
      });
      return res.json({
        suggestedTitle: result.suggestedTitle,
        category: result.category,
        categoryLabel: result.categoryLabel,
        description: result.description,
        clarityLabel: result.clarityLabel,
        visualAnalysis: result.profile,
        imageSha256: parsed.sha256,
        mode: 'gemini-ai',
      });
    } catch (err: unknown) {
      console.error(
        '[CampusFind][AI] analyze-item failed:',
        redactSecret(err instanceof Error ? err.message : String(err))
      );
      return sendGeminiError(
        res,
        err,
        'Gemini Vision analysis failed.',
        'GEMINI_ANALYSIS_FAILED'
      );
    }
  });

  // Stateless candidate matching for Firestore-backed reports
  app.post('/api/ai/match-candidates', async (req: Request, res: Response) => {
    const ai = getStatelessAiClient();
    if (!ai) return respondNoGeminiKey(res);

    const { targetItem, targetImageSha256, candidates } = req.body as {
      targetItem?: CampusItem & { imageSha256?: string };
      targetImageSha256?: string;
      candidates?: Array<CampusItem & { imageSha256?: string }>;
    };

    if (!targetItem || !targetItem.id || !targetItem.type) {
      return res.status(400).json({
        error: 'Target item details are required.',
        code: 'INVALID_TARGET_ITEM',
      });
    }

    const validCandidates = Array.isArray(candidates)
      ? candidates.filter((c) => c && c.id && c.status !== 'Returned')
      : [];

    if (validCandidates.length === 0) {
      return res.json({
        targetVisualAnalysis: targetItem.visualAnalysis || null,
        matches: [],
        matchingStatus: 'no_candidates',
        modelVersion: `${GEMINI_VISION_MODEL} VisionNet`,
      });
    }

    try {
      const targetImgParsed = parseImageDataUrl(targetItem.imageUrl);
      const effectiveTargetSha = targetImageSha256 || targetItem.imageSha256 || targetImgParsed?.sha256 || '';

      let targetVisualAnalysis: VisualAnalysisProfile | undefined = targetItem.visualAnalysis;
      if (!targetVisualAnalysis?.objectName && targetImgParsed) {
        const extracted = await extractVisualAnalysisWithGemini(ai, targetImgParsed.part, {
          title: targetItem.title,
          category: targetItem.category,
          description: targetItem.description,
        });
        targetVisualAnalysis = extracted.profile;
      }

      const enrichedTarget = {
        ...targetItem,
        visualAnalysis: targetVisualAnalysis,
        imageSha256: effectiveTargetSha,
      };

      const preRanked = selectTopCandidatesForGemini(
        {
          id: enrichedTarget.id,
          category: enrichedTarget.category,
          title: enrichedTarget.title,
          description: enrichedTarget.description,
          campusZone: enrichedTarget.location,
          imageSha256: effectiveTargetSha,
          visualAnalysis: targetVisualAnalysis,
        },
        validCandidates.map((c) => ({
          id: c.id,
          category: c.category,
          title: c.title,
          description: c.description,
          campusZone: c.location,
          imageSha256: c.imageSha256 || parseImageDataUrl(c.imageUrl)?.sha256 || '',
          visualAnalysis: c.visualAnalysis,
          raw: c,
        })),
        MAX_GEMINI_CANDIDATES_TO_EVALUATE
      );

      const evaluatedResults = [];
      for (const ranked of preRanked) {
        const cand = ranked.raw;
        const candImgParsed = parseImageDataUrl(cand.imageUrl);
        const exactShaMatch = Boolean(
          effectiveTargetSha &&
            (cand.imageSha256 || candImgParsed?.sha256) &&
            effectiveTargetSha === (cand.imageSha256 || candImgParsed?.sha256)
        );

        const isTargetLost = enrichedTarget.type === 'lost';
        const lostItem = isTargetLost ? enrichedTarget : cand;
        const foundItem = isTargetLost ? cand : enrichedTarget;
        const lostImg = isTargetLost ? targetImgParsed?.part || null : candImgParsed?.part || null;
        const foundImg = isTargetLost ? candImgParsed?.part || null : targetImgParsed?.part || null;

        const pairResult = await evaluateItemPairWithGemini(
          ai,
          lostItem,
          lostImg,
          foundItem,
          foundImg,
          cand.id,
          exactShaMatch
        );

        if (pairResult.qualified) {
          evaluatedResults.push({
            ...pairResult,
            lostItemId: lostItem.id,
            foundItemId: foundItem.id,
            ownerUserId: lostItem.reporterId,
            finderUserId: foundItem.reporterId,
            headline: `Potential Match: ${lostItem.title} & ${foundItem.title}`,
            subtitleLocation: `${lostItem.location} ↔ ${foundItem.location}`,
            modelVersion: `${GEMINI_VISION_MODEL} VisionNet`,
          });
        }
      }

      evaluatedResults.sort((a, b) => b.overallScore - a.overallScore);

      return res.json({
        targetVisualAnalysis: targetVisualAnalysis || null,
        targetImageSha256: effectiveTargetSha || null,
        matches: evaluatedResults,
        matchingStatus: evaluatedResults.length > 0 ? 'matched' : 'no_match',
        modelVersion: `${GEMINI_VISION_MODEL} VisionNet`,
      });
    } catch (err: unknown) {
      console.error(
        '[CampusFind][AI] match-candidates failed:',
        redactSecret(err instanceof Error ? err.message : String(err))
      );
      return sendGeminiError(
        res,
        err,
        'Gemini candidate matching failed.',
        'GEMINI_MATCH_FAILED'
      );
    }
  });

  // Stateless pair re-evaluation for MatchReviewPage
  app.post('/api/ai/evaluate-pair', async (req: Request, res: Response) => {
    const ai = getStatelessAiClient();
    if (!ai) return respondNoGeminiKey(res);

    const { lostItem, foundItem } = req.body as {
      lostItem?: CampusItem & { imageSha256?: string };
      foundItem?: CampusItem & { imageSha256?: string };
    };

    if (!lostItem || !foundItem) {
      return res.status(400).json({
        error: 'Both lostItem and foundItem are required.',
        code: 'MISSING_PAIR',
      });
    }

    try {
      const lostImgParsed = parseImageDataUrl(lostItem.imageUrl);
      const foundImgParsed = parseImageDataUrl(foundItem.imageUrl);
      const lostSha = lostItem.imageSha256 || lostImgParsed?.sha256 || '';
      const foundSha = foundItem.imageSha256 || foundImgParsed?.sha256 || '';
      const exactShaMatch = Boolean(lostSha && foundSha && lostSha === foundSha);

      const evaluated = await evaluateItemPairWithGemini(
        ai,
        lostItem,
        lostImgParsed?.part || null,
        foundItem,
        foundImgParsed?.part || null,
        foundItem.id,
        exactShaMatch
      );

      return res.json({
        overallScore: evaluated.overallScore,
        confidenceBand: evaluated.confidenceBand,
        confidenceBandLabel: evaluated.confidenceBandLabel,
        badgeText: evaluated.scoreSummary,
        explanation: evaluated.explanation,
        diagnostics: evaluated.diagnostics,
        visualComparison: evaluated.visualComparison,
        modelVersion: `${GEMINI_VISION_MODEL} VisionNet`,
      });
    } catch (err: unknown) {
      console.error(
        '[CampusFind][AI] evaluate-pair failed:',
        redactSecret(err instanceof Error ? err.message : String(err))
      );
      return sendGeminiError(
        res,
        err,
        'Gemini pair evaluation failed.',
        'GEMINI_EVAL_FAILED'
      );
    }
  });
}
