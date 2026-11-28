import { CampusItem, MatchDiagnostic, PotentialMatchPair } from '../types';

export interface AnalyzedPhotoResult {
  suggestedTitle: string;
  category: string;
  categoryLabel: string;
  description: string;
  clarityLabel: string;
  mode: 'gemini-ai';
}

export async function analyzeUploadedPhoto(
  imageBase64: string,
  mimeType: string,
  fileName: string
): Promise<AnalyzedPhotoResult> {
  const res = await fetch('/api/analyze-item', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64, mimeType, fileName }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Unable to analyze photograph.');
  }
  return data as AnalyzedPhotoResult;
}

interface RawMatchCandidate {
  candidateId: string;
  overallScore: number;
  explanation: string;
  shapeScore: number;
  shapeReasoning: string;
  spatiotemporalScore: number;
  spatiotemporalReasoning: string;
  textureScore: number;
  textureReasoning: string;
}

export async function findPotentialMatchesForReport(
  newItem: CampusItem,
  allItems: CampusItem[]
): Promise<{
  mode: 'gemini-ai' | 'demo-metadata';
  notice?: string;
  pairs: PotentialMatchPair[];
}> {
  const oppositeType = newItem.type === 'lost' ? 'found' : 'lost';
  const candidates = allItems.filter(
    (item) => item.type === oppositeType && item.status !== 'Returned' && item.id !== newItem.id
  );

  if (candidates.length === 0) {
    return { mode: 'demo-metadata', pairs: [] };
  }

  let mode: 'gemini-ai' | 'demo-metadata' = 'demo-metadata';
  let notice: string | undefined;
  let rawMatches: RawMatchCandidate[] = [];

  try {
    const res = await fetch('/api/match-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newItem, candidates }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Matching request failed.');
    }
    mode = data.mode === 'gemini-ai' ? 'gemini-ai' : 'demo-metadata';
    notice = data.notice;
    rawMatches = Array.isArray(data.matches) ? data.matches : [];
  } catch (err: unknown) {
    mode = 'demo-metadata';
    notice =
      err instanceof Error
        ? `Demo metadata matching used (${err.message})`
        : 'Demo metadata matching used.';
    rawMatches = candidates
      .filter((c) => c.category === newItem.category)
      .slice(0, 2)
      .map((c) => ({
        candidateId: c.id,
        overallScore: 72,
        explanation: `Demo metadata match: both reports are in ${c.category}.`,
        shapeScore: 75,
        shapeReasoning: `Shared item category: ${c.category}.`,
        spatiotemporalScore: c.location === newItem.location ? 88 : 60,
        spatiotemporalReasoning: `Compared campus locations (${c.location} vs ${newItem.location}).`,
        textureScore: 68,
        textureReasoning: 'Matched using metadata fallback.',
      }));
  }

  const pairs: PotentialMatchPair[] = rawMatches
    .map((m, idx): PotentialMatchPair | null => {
      const candidate = candidates.find((c) => c.id === m.candidateId);
      if (!candidate) return null;

      const lostItem = newItem.type === 'lost' ? newItem : candidate;
      const foundItem = newItem.type === 'found' ? newItem : candidate;

      const diagnostics: MatchDiagnostic[] = [
        {
          id: 'shape',
          title: 'Visual Shape & Feature Alignment',
          icon: 'crop_free',
          score: m.shapeScore,
          scoreLabel: `${m.shapeScore}% Confidence`,
          reasoning: m.shapeReasoning,
        },
        {
          id: 'spatiotemporal',
          title: 'Spatiotemporal Correlation (Location & Date)',
          icon: 'schedule',
          score: m.spatiotemporalScore,
          scoreLabel: `${m.spatiotemporalScore}% Correlation`,
          reasoning: m.spatiotemporalReasoning,
        },
        {
          id: 'color',
          title: 'Color & Descriptive Trait Match',
          icon: 'palette',
          score: m.textureScore,
          scoreLabel: `${m.textureScore}% Alignment`,
          reasoning: m.textureReasoning,
        },
      ];

      return {
        id: `TU-${Math.floor(8850 + Math.random() * 140)}-${idx + 1}`,
        sessionId: `TU-NET-2026-${Math.floor(1000 + Math.random() * 8999)}`,
        lostItemId: lostItem.id,
        foundItemId: foundItem.id,
        finderUserId: foundItem.reporterId,
        ownerUserId: lostItem.reporterId,
        overallScore: m.overallScore,
        scoreSummary:
          mode === 'gemini-ai'
            ? 'Gemini Vision & Context Similarity'
            : 'Demo Metadata Similarity (Fallback)',
        explanation: m.explanation,
        headline: `Review Potential Match for ${lostItem.title}`,
        subtitleLocation: `Lost at ${lostItem.location} • Found logged by ${foundItem.reporterName}`,
        modelVersion:
          mode === 'gemini-ai' ? 'Gemini 4 Hydrogen VisionNet' : 'Demo Metadata Matcher',
        aiMode: mode,
        diagnostics,
        status: 'pending',
        createdAt: 'Just now',
      };
    })
    .filter((p): p is PotentialMatchPair => p !== null);

  return { mode, notice, pairs };
}
