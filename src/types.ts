export type PageRoute =
  | 'home'
  | 'lost-items'
  | 'found-items'
  | 'how-it-works'
  | 'ai-matches'
  | 'dashboard'
  | 'report-lost'
  | 'report-found'
  | 'item-details'
  | 'admin';

export type DashboardTab =
  | 'overview'
  | 'my-reports'
  | 'ai-matches'
  | 'notifications'
  | 'contact-requests'
  | 'returned-items'
  | 'preferences';

export type ItemCategory =
  | 'Electronics'
  | 'Books & Stationery'
  | 'ID Cards'
  | 'Keys'
  | 'Bags'
  | 'Clothing'
  | 'Accessories'
  | 'Other';

export const ITEM_CATEGORIES: ItemCategory[] = [
  'Electronics',
  'Books & Stationery',
  'ID Cards',
  'Keys',
  'Bags',
  'Clothing',
  'Accessories',
  'Other',
];

export type ItemType = 'lost' | 'found';

export type ItemStatus = 'Active' | 'Potential Match' | 'Contacted' | 'Returned';

export type UserRole = 'student' | 'staff' | 'admin';

export interface UserAccount {
  id: string;
  name: string;
  initials: string;
  rollNo: string;
  department: string;
  hostel: string;
  email: string;
  emailVerified: boolean;
  pendingEmail?: string;
  role: UserRole;
  stewardPoints: number;
  isDemoAccount: boolean;
}

export interface CampusItem {
  id: string;
  refCode: string;
  type: ItemType;
  title: string;
  category: ItemCategory;
  location: string;
  subLocation: string;
  dateISO: string;
  dateLabel: string;
  reportedDate: string;
  description: string;
  imageUrl: string;
  status: ItemStatus;
  reporterId: string;
  reporterName: string;
  reporterMeta: string;
  confidentialProof?: string;
  handoverPref?: 'security_desk' | 'library_counter' | 'direct_supervised';
  matchId?: string;
  matchScore?: number;
  isDemoSample?: boolean;
  views?: number;
}

export interface MatchDiagnostic {
  id: string;
  title: string;
  icon: string;
  score: number;
  scoreLabel: string;
  reasoning: string;
}

export type MatchStatus = 'pending' | 'accepted' | 'rejected' | 'contacted' | 'returned';

export interface PotentialMatchPair {
  id: string;
  sessionId: string;
  lostItemId: string;
  foundItemId: string;
  finderUserId: string;
  ownerUserId: string;
  overallScore: number;
  scoreSummary: string;
  explanation: string;
  headline: string;
  subtitleLocation: string;
  modelVersion: string;
  aiMode: 'gemini-ai' | 'demo-metadata';
  diagnostics: MatchDiagnostic[];
  status: MatchStatus;
  createdAt: string;
}

export interface MatchNotification {
  id: string;
  recipientUserId: string;
  matchId: string;
  lostItemId: string;
  foundItemId: string;
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
}

export interface ContactRequest {
  id: string;
  matchId: string;
  lostItemId: string;
  foundItemId: string;
  finderUserId: string;
  finderName: string;
  ownerUserId: string;
  ownerName: string;
  meetingLocation: string;
  status: 'Sent' | 'Acknowledged' | 'Returned';
  createdAt: string;
  messages: {
    id: string;
    senderId: string;
    senderName: string;
    text: string;
    time: string;
  }[];
}

export interface PersistedAppState {
  items: CampusItem[];
  matches: PotentialMatchPair[];
  notifications: MatchNotification[];
  contactRequests: ContactRequest[];
  users: UserAccount[];
  currentUserId: string;
}
