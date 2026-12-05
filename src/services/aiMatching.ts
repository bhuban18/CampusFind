import {
  CampusItem,
  MatchNotification,
  PersistedAppState,
  PotentialMatchPair,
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
  mode: 'gemini-ai';
}

export async function analyzeUploadedPhoto(
  imageBase64: string,
  mimeType: string,
  fileName: string,
  sessionToken: string
): Promise<AnalyzedPhotoResult> {
  return safeFetchJson<AnalyzedPhotoResult>('/api/analyze-item', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sessionToken}`,
    },
    body: JSON.stringify({ imageBase64, mimeType, fileName }),
  });
}

export interface SubmitReportPayload {
  type: 'lost' | 'found';
  title: string;
  category: string;
  location: string;
  subLocation: string;
  dateISO: string;
  dateLabel: string;
  reportedDate: string;
  description: string;
  imageUrl: string;
  confidentialProof?: string;
  handoverPref?: 'security_desk' | 'library_counter' | 'direct_supervised';
}

export interface SubmitReportResult {
  ok: boolean;
  item: CampusItem;
  matches: PotentialMatchPair[];
  notifications: MatchNotification[];
  matchingStatus: 'matched' | 'no_match' | 'no_candidates' | 'error';
  matchingError?: string;
  state: PersistedAppState;
}

export async function submitReportAndRunMatching(
  payload: SubmitReportPayload,
  sessionToken: string
): Promise<SubmitReportResult> {
  return safeFetchJson<SubmitReportResult>('/api/reports', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sessionToken}`,
    },
    body: JSON.stringify(payload),
  });
}
