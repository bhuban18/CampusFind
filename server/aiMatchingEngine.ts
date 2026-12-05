import { GoogleGenAI, Type } from '@google/genai';
import type {
  CampusItem,
  ItemCategory,
  MatchConfidenceBand,
  MatchDiagnostic,
  MatchVisualComparison,
  VisualAnalysisProfile,
} from '../src/types.ts';
import type { GeminiImagePart } from './supabase.ts';

export const GEMINI_VISION_MODEL = 'gemini-4-hydrogen';
export const CANDIDATE_INCLUSION_THRESHOLD = 40;
export const MAX_ACTIVE_CANDIDATES_FETCH = 100;
export const MAX_GEMINI_CANDIDATES_TO_EVALUATE = 18;

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'this',
  'that',
  'near',
  'lost',
  'found',
  'item',
  'report',
  'campus',
  'tezpur',
  'university',
  'area',
  'main',
  'colour',
  'color',
  'looks',
  'like',
  'has',
  'have',
  'was',
  'were',
  'black', // keep colors? actually colors are useful signals, don't filter them!
]);
STOP_WORDS.delete('black');

export interface ExtractedPhotoAnalysisResult {
  profile: VisualAnalysisProfile;
  suggestedTitle: string;
  category: ItemCategory;
  categoryLabel: string;
  description: string;
  clarityLabel: string;
}

export interface RawGeminiPairComparison {
  isUnrelatedObject: boolean;
  sameBrandAndModel: boolean;
  marksCompatibility:
    | 'matching_unique_marks'
    | 'compatible_or_unclear'
    | 'conflicting_unique_marks';
  marksSummary: string;
  rawOverallScore: number;
  brandModelAndTypeScore: number;
  brandModelAndTypeReasoning: string;
  physicalMarksScore: number;
  physicalMarksReasoning: string;
  spatiotemporalScore: number;
  spatiotemporalReasoning: string;
  explanation: string;
}

export interface EvaluatedPairResult {
  candidateId: string;
  qualified: boolean;
  overallScore: number;
  confidenceBand: MatchConfidenceBand;
  confidenceBandLabel: string;
  scoreSummary: string;
  explanation: string;
  diagnostics: MatchDiagnostic[];
  visualComparison: MatchVisualComparison;
}

export interface PreRankCandidateInput {
  id: string;
  category: string;
  title: string;
  description: string;
  campusZone: string;
  imageSha256?: string | null;
  visualAnalysis?: VisualAnalysisProfile | null;
  createdAt?: string;
}

export function classifyConfidenceBand(score: number): {
  band: MatchConfidenceBand;
  label: string;
} {
  const clamped = Math.min(100, Math.max(0, Math.round(score)));
  if (clamped >= 85) {
    return { band: 'strong', label: 'Strong potential match' };
  }
  if (clamped >= 65) {
    return { band: 'possible', label: 'Possible match' };
  }
  return { band: 'low_priority', label: 'Low-priority candidate' };
}

function normalizeTokenText(text?: string | null): string {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeMeaningful(text?: string | null): Set<string> {
  const normalized = normalizeTokenText(text);
  const tokens = new Set<string>();
  for (const part of normalized.split(' ')) {
    if (part.length >= 2 && !STOP_WORDS.has(part)) {
      tokens.add(part);
    }
  }
  return tokens;
}

function isUnknownField(val?: string | null): boolean {
  const norm = normalizeTokenText(val);
  return (
    !norm ||
    norm === 'unknown' ||
    norm === 'not visible' ||
    norm === 'unidentifiable' ||
    norm === 'none' ||
    norm === 'n a' ||
    norm === 'na'
  );
}

export function checkBrandAndModelMatch(
  a?: VisualAnalysisProfile | null,
  b?: VisualAnalysisProfile | null
): { sameBrand: boolean; sameModel: boolean; sameBrandAndModel: boolean } {
  if (!a || !b) {
    return { sameBrand: false, sameModel: false, sameBrandAndModel: false };
  }
  const brandA = normalizeTokenText(a.brand);
  const brandB = normalizeTokenText(b.brand);
  const modelA = normalizeTokenText(a.model);
  const modelB = normalizeTokenText(b.model);

  const validBrand = !isUnknownField(brandA) && !isUnknownField(brandB);
  const validModel = !isUnknownField(modelA) && !isUnknownField(modelB);

  const sameBrand =
    validBrand && (brandA === brandB || brandA.includes(brandB) || brandB.includes(brandA));

  let sameModel = false;
  if (validModel) {
    if (modelA === modelB || modelA.includes(modelB) || modelB.includes(modelA)) {
      sameModel = true;
    } else {
      const tokensA = tokenizeMeaningful(modelA);
      const tokensB = tokenizeMeaningful(modelB);
      let overlap = 0;
      for (const t of tokensA) {
        if (tokensB.has(t)) overlap += 1;
      }
      const minLen = Math.min(tokensA.size, tokensB.size);
      if (minLen >= 2 && overlap >= Math.ceil(minLen * 0.7)) {
        sameModel = true;
      }
    }
  }

  return {
    sameBrand,
    sameModel,
    sameBrandAndModel: sameBrand && sameModel,
  };
}

export function computeCandidatePreRankScore(
  target: PreRankCandidateInput,
  candidate: PreRankCandidateInput
): number {
  let score = 0;

  if (target.imageSha256 && candidate.imageSha256 && target.imageSha256 === candidate.imageSha256) {
    score += 1000;
  }

  const bmMatch = checkBrandAndModelMatch(target.visualAnalysis, candidate.visualAnalysis);
  if (bmMatch.sameBrandAndModel) {
    score += 220;
  } else if (bmMatch.sameBrand || bmMatch.sameModel) {
    score += 90;
  }

  if (target.visualAnalysis && candidate.visualAnalysis) {
    const objA = tokenizeMeaningful(
      `${target.visualAnalysis.objectCategory} ${target.visualAnalysis.objectName}`
    );
    const objB = tokenizeMeaningful(
      `${candidate.visualAnalysis.objectCategory} ${candidate.visualAnalysis.objectName}`
    );
    let objOverlap = 0;
    for (const t of objA) {
      if (objB.has(t)) objOverlap += 1;
    }
    score += Math.min(80, objOverlap * 25);

    const featA = tokenizeMeaningful(
      `${target.visualAnalysis.colorAndAppearance} ${target.visualAnalysis.buttonsLabelsFeatures} ${target.visualAnalysis.shapeAndDimensions}`
    );
    const featB = tokenizeMeaningful(
      `${candidate.visualAnalysis.colorAndAppearance} ${candidate.visualAnalysis.buttonsLabelsFeatures} ${candidate.visualAnalysis.shapeAndDimensions}`
    );
    let featOverlap = 0;
    for (const t of featA) {
      if (featB.has(t)) featOverlap += 1;
    }
    score += Math.min(60, featOverlap * 10);
  }

  if (normalizeTokenText(target.category) === normalizeTokenText(candidate.category)) {
    score += 45;
  }

  const textA = tokenizeMeaningful(`${target.title} ${target.description}`);
  const textB = tokenizeMeaningful(`${candidate.title} ${candidate.description}`);
  let textOverlap = 0;
  for (const t of textA) {
    if (textB.has(t)) textOverlap += 1;
  }
  score += Math.min(80, textOverlap * 16);

  if (
    target.campusZone &&
    candidate.campusZone &&
    normalizeTokenText(target.campusZone) === normalizeTokenText(candidate.campusZone)
  ) {
    score += 15;
  }

  return score;
}

export function selectTopCandidatesForGemini<T extends PreRankCandidateInput>(
  target: PreRankCandidateInput,
  candidates: T[],
  maxCandidates = MAX_GEMINI_CANDIDATES_TO_EVALUATE
): T[] {
  const scored = candidates.map((cand) => ({
    cand,
    preScore: computeCandidatePreRankScore(target, cand),
  }));

  scored.sort((a, b) => {
    if (a.preScore !== b.preScore) return b.preScore - a.preScore;
    return (b.cand.createdAt || '').localeCompare(a.cand.createdAt || '');
  });

  return scored.slice(0, maxCandidates).map((s) => s.cand);
}

export function parseGeminiJson<T>(rawText: string | undefined, fallback: T): T {
  const cleaned = (rawText ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return fallback;
  return JSON.parse(cleaned) as T;
}

async function callGeminiWithRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = /\b(429|500|502|503|504|rate|quota|temporar|timeout|econnreset)\b/i.test(
        msg
      );
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = 350 * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}

function coerceItemCategory(rawCategory?: string): ItemCategory {
  const norm = normalizeTokenText(rawCategory);
  if (norm.includes('electron') || norm.includes('calc') || norm.includes('laptop') || norm.includes('phone') || norm.includes('usb')) {
    return 'Electronics';
  }
  if (norm.includes('book') || norm.includes('station') || norm.includes('notebook') || norm.includes('pen')) {
    return 'Books & Stationery';
  }
  if (norm.includes('id') || norm.includes('card') || norm.includes('wallet')) {
    return 'ID Cards';
  }
  if (norm.includes('key')) {
    return 'Keys';
  }
  if (norm.includes('bag') || norm.includes('backpack') || norm.includes('pouch')) {
    return 'Bags';
  }
  if (norm.includes('cloth') || norm.includes('jacket') || norm.includes('hoodie') || norm.includes('shirt')) {
    return 'Clothing';
  }
  if (norm.includes('accessor') || norm.includes('bottle') || norm.includes('umbrella') || norm.includes('watch') || norm.includes('glass')) {
    return 'Accessories';
  }
  return 'Other';
}

export async function extractVisualAnalysisWithGemini(
  ai: GoogleGenAI,
  imgPart: GeminiImagePart,
  context?: { fileName?: string; title?: string; description?: string; category?: string }
): Promise<ExtractedPhotoAnalysisResult> {
  const contextLines = [
    context?.fileName ? `Filename: ${context.fileName}` : '',
    context?.title ? `Reporter Title Hint: ${context.title}` : '',
    context?.category ? `Reporter Category Hint: ${context.category}` : '',
    context?.description ? `Reporter Description Hint: ${context.description}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await callGeminiWithRetry(() =>
    ai.models.generateContent({
      model: GEMINI_VISION_MODEL,
      contents: {
        parts: [
          { inlineData: imgPart.inlineData },
          {
            text: `You are an expert forensic visual-cataloging agent for CampusFind (Tezpur University Lost & Found).
Independently examine this uploaded photograph in high detail so it can later be accurately matched against another photograph of the same item taken under DIFFERENT angles, lighting, distance, or backgrounds.

Carefully extract ALL of the following visual attributes directly from what is visible in the photograph:
1. objectCategory: High-level category (one of: Electronics, Books & Stationery, ID Cards, Keys, Bags, Clothing, Accessories, Other).
2. objectName: Specific object name (e.g., "Scientific Calculator", "Laptop", "Insulated Water Bottle").
3. brand: Manufacturer/brand printed or recognizable on the object (e.g., "Casio", "Dell", "Milton"; use "Unknown" only if completely unidentifiable).
4. model: Exact model/edition string if visible or strongly recognizable from physical design/markings (e.g., "fx-991ES PLUS 2nd Edition"; read printed model text carefully).
5. colorAndAppearance: Exact primary/secondary colors, bezel/trim shades, matte/glossy/metallic finish, overall visual style.
6. shapeAndDimensions: Silhouette, aspect ratio, rounded/chamfered corners, approximate physical size/proportions.
7. buttonsLabelsFeatures: Visible buttons, key layout, screen type, ports, solar panel, hinges, zippers, logos, printed labels, text, serial zones, or interface markings.
8. distinguishingMarks: Scratches, scuffs, dents, cracks, stickers, name labels, engravings, faded print, discoloration, custom keychains/covers/cases, or explicitly state "No obvious scratches, stickers, or surface damage visible" if none can be seen.
9. otherCharacteristics: Any remaining visual details (included sleeve/cover, lighting/glare notes, orientation, wear level).
10. Also generate concise suggestedTitle, suggestedDescription, and clarityLabel for the CampusFind submission form.

${contextLines ? `SECONDARY REPORTER CONTEXT (verify against visual image; never invent unseen details):\n${contextLines}` : ''}`,
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            objectCategory: { type: Type.STRING },
            objectName: { type: Type.STRING },
            brand: { type: Type.STRING },
            model: { type: Type.STRING },
            colorAndAppearance: { type: Type.STRING },
            shapeAndDimensions: { type: Type.STRING },
            buttonsLabelsFeatures: { type: Type.STRING },
            distinguishingMarks: { type: Type.STRING },
            otherCharacteristics: { type: Type.STRING },
            suggestedTitle: { type: Type.STRING },
            categoryLabel: { type: Type.STRING },
            suggestedDescription: { type: Type.STRING },
            clarityLabel: { type: Type.STRING },
          },
          required: [
            'objectCategory',
            'objectName',
            'brand',
            'model',
            'colorAndAppearance',
            'shapeAndDimensions',
            'buttonsLabelsFeatures',
            'distinguishingMarks',
            'otherCharacteristics',
            'suggestedTitle',
            'categoryLabel',
            'suggestedDescription',
            'clarityLabel',
          ],
        },
      },
    })
  );

  const parsed = parseGeminiJson<Record<string, string>>(response.text, {});
  const coercedCat = coerceItemCategory(parsed.objectCategory || context?.category);

  const profile: VisualAnalysisProfile = {
    objectCategory: parsed.objectCategory?.trim() || coercedCat,
    objectName: parsed.objectName?.trim() || context?.title || 'Campus Item',
    brand: parsed.brand?.trim() || 'Unknown',
    model: parsed.model?.trim() || 'Unknown',
    colorAndAppearance:
      parsed.colorAndAppearance?.trim() || 'Color and surface finish extracted from photo.',
    shapeAndDimensions:
      parsed.shapeAndDimensions?.trim() || 'Standard portable item proportions.',
    buttonsLabelsFeatures:
      parsed.buttonsLabelsFeatures?.trim() || 'No distinct printed labels or button array noted.',
    distinguishingMarks:
      parsed.distinguishingMarks?.trim() ||
      'No obvious scratches, stickers, or surface damage visible.',
    otherCharacteristics:
      parsed.otherCharacteristics?.trim() || 'Standard single-item photograph.',
    extractedAt: new Date().toISOString(),
  };

  return {
    profile,
    suggestedTitle:
      parsed.suggestedTitle?.trim() ||
      [profile.brand !== 'Unknown' ? profile.brand : '', profile.model !== 'Unknown' ? profile.model : '', profile.objectName]
        .filter(Boolean)
        .join(' '),
    category: coercedCat,
    categoryLabel: parsed.categoryLabel?.trim() || coercedCat,
    description:
      parsed.suggestedDescription?.trim() ||
      `${profile.colorAndAppearance}. ${profile.buttonsLabelsFeatures}. ${profile.distinguishingMarks}`,
    clarityLabel: parsed.clarityLabel?.trim() || 'Visual traits extracted by Gemini Vision',
  };
}

export function applySafeguardScoring(input: {
  candidateId: string;
  lostItem: CampusItem;
  foundItem: CampusItem;
  raw: RawGeminiPairComparison;
  exactShaMatch: boolean;
  sameBrandAndModelFromProfiles: boolean;
  lostPhotoMissing: boolean;
  foundPhotoMissing: boolean;
}): EvaluatedPairResult {
  const {
    candidateId,
    lostItem,
    foundItem,
    raw,
    exactShaMatch,
    sameBrandAndModelFromProfiles,
    lostPhotoMissing,
    foundPhotoMissing,
  } = input;

  const brandModelScore = Math.min(100, Math.max(0, Math.round(raw.brandModelAndTypeScore)));
  const physicalMarksScore = Math.min(100, Math.max(0, Math.round(raw.physicalMarksScore)));
  const spatiotemporalScore = Math.min(100, Math.max(0, Math.round(raw.spatiotemporalScore)));
  const rawOverall = Math.min(100, Math.max(0, Math.round(raw.rawOverallScore)));

  const effectiveSameBrandAndModel = raw.sameBrandAndModel || sameBrandAndModelFromProfiles;
  const marksCompatibility = raw.marksCompatibility;
  const marksConflictDetected = marksCompatibility === 'conflicting_unique_marks';

  let explanation = (raw.explanation || '').trim();
  let safeguardNote: string | undefined;

  if (raw.isUnrelatedObject) {
    const rejectedScore = Math.min(28, rawOverall);
    const band = classifyConfidenceBand(rejectedScore);
    return {
      candidateId,
      qualified: false,
      overallScore: rejectedScore,
      confidenceBand: band.band,
      confidenceBandLabel: band.label,
      scoreSummary: band.label,
      explanation: explanation || 'Objects are visibly different item types and do not match.',
      diagnostics: [
        {
          id: 'shape',
          title: 'Brand, Model & Visual Feature Alignment',
          icon: 'crop_free',
          score: brandModelScore,
          scoreLabel: `${brandModelScore}% Visual Match`,
          reasoning: raw.brandModelAndTypeReasoning,
        },
        {
          id: 'color',
          title: 'Distinguishing Marks, Scratches & Stickers',
          icon: 'palette',
          score: physicalMarksScore,
          scoreLabel: `${physicalMarksScore}% Marks Match`,
          reasoning: raw.physicalMarksReasoning,
        },
        {
          id: 'spatiotemporal',
          title: 'Spatiotemporal Correlation (Location & Date)',
          icon: 'schedule',
          score: spatiotemporalScore,
          scoreLabel: `${spatiotemporalScore}% Context`,
          reasoning: raw.spatiotemporalReasoning,
        },
      ],
      visualComparison: {
        sameBrandAndModel: false,
        marksCompatibility,
        marksConflictDetected: false,
        marksSummary: raw.marksSummary,
        brandModelAndTypeScore: brandModelScore,
        physicalMarksScore,
        spatiotemporalScore,
        confidenceBandLabel: band.label,
      },
    };
  }

  // Weighted candidate-ranking formula giving high weight to physical marks & brand/model cues
  const weighted = Math.round(
    0.4 * brandModelScore + 0.42 * physicalMarksScore + 0.18 * spatiotemporalScore
  );
  let combinedScore = Math.round(0.65 * weighted + 0.35 * rawOverall);

  const hasContradictingText =
    lostItem.category !== foundItem.category &&
    brandModelScore < 45 &&
    !effectiveSameBrandAndModel;

  if (exactShaMatch && !hasContradictingText && !marksConflictDetected) {
    combinedScore = Math.max(combinedScore, 94);
    safeguardNote =
      'Identical image file detected; finder still verifies physical custody and confidential proof.';
  } else if (marksConflictDetected) {
    // Safeguard: Two items of the same model with conflicting scratches/stickers/damage
    // MUST NEVER be ranked as Strong or Possible same-object match.
    combinedScore = Math.min(combinedScore, 62);
    safeguardNote = effectiveSameBrandAndModel
      ? 'Safeguard Alert: Same brand/model detected, but differing scratches, stickers, or surface wear indicate these may be two different physical objects.'
      : 'Safeguard Alert: Conflicting surface wear or distinguishing marks observed between the two items.';
    if (!explanation.toLowerCase().includes('differing') && !explanation.toLowerCase().includes('conflict')) {
      explanation = `${explanation} ${safeguardNote}`.trim();
    }
  } else if (marksCompatibility === 'matching_unique_marks') {
    const floor = effectiveSameBrandAndModel ? 87 : 76;
    combinedScore = Math.max(combinedScore, floor);
    safeguardNote =
      'Shared distinguishing marks support strong candidate ranking; ownership is never auto-confirmed.';
  } else if (effectiveSameBrandAndModel) {
    // Safeguard against false negatives across different lighting/angles/backgrounds:
    // Matching brand + model with compatible/unclear surface marks should remain a viable candidate (>= 76, or >= 85 when visual cues strongly align).
    const floor = brandModelScore >= 85 && physicalMarksScore >= 75 ? 85 : 76;
    combinedScore = Math.max(combinedScore, floor);
    safeguardNote =
      'Same brand and model identified across different photo conditions. Same model does not prove same physical unit — inspect unique marks during finder review.';
  }

  if (lostPhotoMissing || foundPhotoMissing) {
    const note =
      lostPhotoMissing && foundPhotoMissing
        ? 'Note: Both photographs were unavailable for direct pixel comparison; scored from stored descriptions and visual profiles.'
        : 'Note: One photograph could not be retrieved; comparison used the available photo alongside stored visual profiles.';
    safeguardNote = safeguardNote ? `${safeguardNote} ${note}` : note;
  }

  combinedScore = Math.min(100, Math.max(0, combinedScore));
  const { band, label } = classifyConfidenceBand(combinedScore);
  const qualified = combinedScore >= CANDIDATE_INCLUSION_THRESHOLD;

  const diagnostics: MatchDiagnostic[] = [
    {
      id: 'shape',
      title: 'Brand, Model & Visual Feature Alignment',
      icon: 'crop_free',
      score: brandModelScore,
      scoreLabel: `${brandModelScore}% Alignment`,
      reasoning: raw.brandModelAndTypeReasoning,
    },
    {
      id: 'color',
      title: 'Distinguishing Marks, Scratches & Stickers',
      icon: 'palette',
      score: physicalMarksScore,
      scoreLabel: marksConflictDetected
        ? `${physicalMarksScore}% (Marks Conflict)`
        : `${physicalMarksScore}% Marks Match`,
      reasoning: raw.physicalMarksReasoning,
    },
    {
      id: 'spatiotemporal',
      title: 'Spatiotemporal Correlation (Location & Date)',
      icon: 'schedule',
      score: spatiotemporalScore,
      scoreLabel: `${spatiotemporalScore}% Context`,
      reasoning: raw.spatiotemporalReasoning,
    },
  ];

  return {
    candidateId,
    qualified,
    overallScore: combinedScore,
    confidenceBand: band,
    confidenceBandLabel: label,
    scoreSummary: label,
    explanation:
      explanation ||
      `${label} (${combinedScore}% candidate-ranking score, not an ownership probability).`,
    diagnostics,
    visualComparison: {
      sameBrandAndModel: effectiveSameBrandAndModel,
      marksCompatibility,
      marksConflictDetected,
      marksSummary: raw.marksSummary || raw.physicalMarksReasoning,
      brandModelAndTypeScore: brandModelScore,
      physicalMarksScore,
      spatiotemporalScore,
      confidenceBandLabel: label,
      safeguardNote,
    },
  };
}

function formatVisualProfileForPrompt(
  label: string,
  profile?: VisualAnalysisProfile | null
): string {
  if (!profile) {
    return `${label}: No pre-extracted visual profile stored yet; analyze the attached photograph directly.`;
  }
  return `${label}:
- Object Category / Name: ${profile.objectCategory} / ${profile.objectName}
- Brand / Model: ${profile.brand} / ${profile.model}
- Color & Physical Appearance: ${profile.colorAndAppearance}
- Shape & Approximate Dimensions: ${profile.shapeAndDimensions}
- Visible Buttons, Labels & Features: ${profile.buttonsLabelsFeatures}
- Distinguishing Marks (scratches/dents/stickers): ${profile.distinguishingMarks}
- Other Characteristics: ${profile.otherCharacteristics}`;
}

export async function evaluateItemPairWithGemini(
  ai: GoogleGenAI,
  lostItem: CampusItem,
  lostImg: GeminiImagePart | null,
  foundItem: CampusItem,
  foundImg: GeminiImagePart | null,
  candidateId: string,
  exactShaMatch: boolean
): Promise<EvaluatedPairResult> {
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (lostImg) {
    parts.push({
      text: `IMAGE A — LOST ITEM PHOTOGRAPH (ID: ${lostItem.id}, Title: ${lostItem.title}):`,
    });
    parts.push({ inlineData: lostImg.inlineData });
  } else {
    parts.push({
      text: `IMAGE A — LOST ITEM PHOTOGRAPH (ID: ${lostItem.id}): Photograph unavailable; rely on structured visual profile and description below.`,
    });
  }

  if (foundImg) {
    parts.push({
      text: `IMAGE B — FOUND ITEM PHOTOGRAPH (ID: ${foundItem.id}, Title: ${foundItem.title}):`,
    });
    parts.push({ inlineData: foundImg.inlineData });
  } else {
    parts.push({
      text: `IMAGE B — FOUND ITEM PHOTOGRAPH (ID: ${foundItem.id}): Photograph unavailable; rely on structured visual profile and description below.`,
    });
  }

  const bmCheck = checkBrandAndModelMatch(lostItem.visualAnalysis, foundItem.visualAnalysis);

  parts.push({
    text: `You are the CampusFind AI visual comparison & candidate-ranking agent for Tezpur University.
Your task is to compare LOST ITEM (IMAGE A) against FOUND ITEM (IMAGE B) and produce a CANDIDATE-RANKING SIMILARITY ASSESSMENT (NOT an ownership probability).

CRITICAL MATCHING & VISUAL INVARIANCE RULES:
1. NEVER reject or heavily penalize two items merely because their photographs were taken from different camera angles, distances, lighting conditions, flash/glare, sharpness, or completely different backgrounds (e.g., desk vs bedsheet vs hand).
2. Compare BOTH the actual photographs AND the extracted visual traits:
   - Object category & name
   - Brand & exact model (e.g., Casio fx-991ES PLUS 2nd Edition vs another model)
   - Color, finish, button/key layout, screen frame, printed text/logos, ports, shape & proportions
   - Unique distinguishing marks: scratches, dents, cracks, stickers, name tags, engravings, pen marks, wear.
3. DISTINGUISHING MARKS SAFEGUARD (CRITICAL):
   - Two mass-produced items sharing the same brand & model are NOT automatically the same physical unit!
   - Classify marksCompatibility strictly as one of:
     a) "matching_unique_marks": Exact identical photo hash (${exactShaMatch ? 'YES' : 'NO'}), OR both items exhibit matching unique scratches/stickers/dents/damage/accessories.
     b) "compatible_or_unclear": Same brand/model/color/appearance where different angle, distance, or lighting makes fine micro-scratches hard to verify, with NO contradicting marks observed. (Score brandModelAndTypeScore and rawOverallScore strongly: 75–92 so the finder reviews this candidate!)
     c) "conflicting_unique_marks": Both photos clearly reveal contradictory physical markings on the same/similar model (e.g., one has a sticker/crack/engraving/different keycap color that is clearly absent or replaced on the corresponding surface of the other item). Give lower physicalMarksScore (<= 55) and explain the exact physical discrepancy clearly.
4. Only set isUnrelatedObject: true if the two items are unmistakably different object classes (e.g., scientific calculator vs stainless steel water bottle, or umbrella vs backpack).
5. Score bands for rawOverallScore (candidate-ranking score, NOT ownership probability):
   - 85–100: Strong potential match (same brand/model/type + strong visual alignment + compatible or matching marks)
   - 65–84: Possible match (plausible match across differing angles/lighting or missing fine detail, awaiting finder verification)
   - 40–64: Low-priority candidate (same model with conflicting physical marks, or partial category/appearance overlap)
   - 0–39: Unrelated object / clear mismatch.

LOST ITEM DETAILS & EXTRACTED VISUAL PROFILE:
- Title: ${lostItem.title}
- Category: ${lostItem.category}
- Campus Zone: ${lostItem.location} (${lostItem.subLocation})
- Date Lost: ${lostItem.dateLabel} (${lostItem.dateISO})
- Description: ${lostItem.description}
${formatVisualProfileForPrompt('LOST VISUAL ANALYSIS', lostItem.visualAnalysis)}

FOUND ITEM DETAILS & EXTRACTED VISUAL PROFILE:
- Title: ${foundItem.title}
- Category: ${foundItem.category}
- Campus Zone: ${foundItem.location} (${foundItem.subLocation})
- Date Found: ${foundItem.dateLabel} (${foundItem.dateISO})
- Description: ${foundItem.description}
${formatVisualProfileForPrompt('FOUND VISUAL ANALYSIS', foundItem.visualAnalysis)}

Pre-extracted Brand/Model Profile Check: sameBrand=${bmCheck.sameBrand}, sameModel=${bmCheck.sameModel}. CRYPTOGRAPHIC_IMAGE_HASH_MATCH=${exactShaMatch ? 'YES' : 'NO'}.`,
  });

  const response = await callGeminiWithRetry(() =>
    ai.models.generateContent({
      model: GEMINI_VISION_MODEL,
      contents: { parts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            isUnrelatedObject: { type: Type.BOOLEAN },
            sameBrandAndModel: { type: Type.BOOLEAN },
            marksCompatibility: {
              type: Type.STRING,
              enum: [
                'matching_unique_marks',
                'compatible_or_unclear',
                'conflicting_unique_marks',
              ],
            },
            marksSummary: { type: Type.STRING },
            rawOverallScore: { type: Type.INTEGER },
            brandModelAndTypeScore: { type: Type.INTEGER },
            brandModelAndTypeReasoning: { type: Type.STRING },
            physicalMarksScore: { type: Type.INTEGER },
            physicalMarksReasoning: { type: Type.STRING },
            spatiotemporalScore: { type: Type.INTEGER },
            spatiotemporalReasoning: { type: Type.STRING },
            explanation: { type: Type.STRING },
          },
          required: [
            'isUnrelatedObject',
            'sameBrandAndModel',
            'marksCompatibility',
            'marksSummary',
            'rawOverallScore',
            'brandModelAndTypeScore',
            'brandModelAndTypeReasoning',
            'physicalMarksScore',
            'physicalMarksReasoning',
            'spatiotemporalScore',
            'spatiotemporalReasoning',
            'explanation',
          ],
        },
      },
    })
  );

  const parsed = parseGeminiJson<RawGeminiPairComparison>(response.text, {
    isUnrelatedObject: false,
    sameBrandAndModel: bmCheck.sameBrandAndModel,
    marksCompatibility: 'compatible_or_unclear',
    marksSummary: 'No structured marks comparison returned.',
    rawOverallScore: 0,
    brandModelAndTypeScore: 0,
    brandModelAndTypeReasoning: 'Unable to parse visual model comparison.',
    physicalMarksScore: 0,
    physicalMarksReasoning: 'Unable to parse distinguishing marks comparison.',
    spatiotemporalScore: 0,
    spatiotemporalReasoning: 'Unable to parse location/date context.',
    explanation: 'Visual comparison did not return structured JSON.',
  });

  const normalizedCompat: RawGeminiPairComparison['marksCompatibility'] =
    parsed.marksCompatibility === 'matching_unique_marks' ||
    parsed.marksCompatibility === 'conflicting_unique_marks'
      ? parsed.marksCompatibility
      : 'compatible_or_unclear';

  return applySafeguardScoring({
    candidateId,
    lostItem,
    foundItem,
    raw: {
      ...parsed,
      marksCompatibility: normalizedCompat,
    },
    exactShaMatch,
    sameBrandAndModelFromProfiles: bmCheck.sameBrandAndModel,
    lostPhotoMissing: !lostImg,
    foundPhotoMissing: !foundImg,
  });
}
