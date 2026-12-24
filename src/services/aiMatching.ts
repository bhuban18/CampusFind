import {
  CampusItem,
  MatchConfidenceBand,
  MatchDiagnostic,
  MatchVisualComparison,
  VisualAnalysisProfile,
} from '../types';
import { safeFetchJson } from '../utils/safeFetchJson';

export interface AnalyzedPhotoResult {
  suggestedTitle: string;
  category: string;
  categoryLabel: string;
  description: string;
  clarityLabel: string;
  visualAnalysis?: VisualAnalysisProfile;
  imageSha256?: string;
  mode: 'gemini-ai';
}

export async function analyzeUploadedPhoto(
  imageBase64: string,
  mimeType: string,
  fileName: string
): Promise<AnalyzedPhotoResult> {
  return safeFetchJson<AnalyzedPhotoResult>('/api/ai/analyze-item', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64, mimeType, fileName }),
  });
}

export interface EvaluatedPairResponse {
  overallScore: number;
  confidenceBand: MatchConfidenceBand;
  confidenceBandLabel: string;
  badgeText: string;
  explanation: string;
  diagnostics: MatchDiagnostic[];
  visualComparison?: MatchVisualComparison;
  modelVersion: string;
}

export async function evaluateItemPairStateless(
  lostItem: CampusItem,
  foundItem: CampusItem
): Promise<EvaluatedPairResponse> {
  return safeFetchJson<EvaluatedPairResponse>('/api/ai/evaluate-pair', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lostItem, foundItem }),
  });
}
