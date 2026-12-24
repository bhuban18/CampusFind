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

function parseImageDataUrl(dataUrl?: string): {
  part: InlineImagePart;
  sha256: string;
} | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const trimmed = dataUrl.trim();
  const match = trimmed.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  const mimeType =
    rawMime === 'image/png' ? 'image/png' : rawMime === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const cleanBase64 = match[2].replace(/\s+/g, '');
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

    const { imageBase64, fileName, title, description, category } = req.body as {
      imageBase64?: string;
      fileName?: string;
      title?: string;
      description?: string;
      category?: string;
    };

    const parsed = parseImageDataUrl(imageBase64);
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
      console.error('[CampusFind][AI] analyze-item failed:', err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Gemini Vision analysis failed.',
        code: 'GEMINI_ANALYSIS_FAILED',
      });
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
      console.error('[CampusFind][AI] match-candidates failed:', err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Gemini candidate matching failed.',
        code: 'GEMINI_MATCH_FAILED',
      });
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
      console.error('[CampusFind][AI] evaluate-pair failed:', err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Gemini pair evaluation failed.',
        code: 'GEMINI_EVAL_FAILED',
      });
    }
  });
}
