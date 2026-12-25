import type { UniversityEntry } from './shared/universities';

export interface VerificationResult {
  verified: boolean;
  isStudentIdCard: boolean;
  studentName: string;
  rawStudentId: string;
  normalizedStudentId: string;
  detectedUniversityName: string;
  matchedUniversity: UniversityEntry | null;
  studentIdMasked: string;
  hasStudentId: boolean;
  department: string;
  program?: string;
  studyPeriod: string;
  graduationYear: number;
  validThroughLabel: string;
  isCurrentStudent: boolean;
  authenticityLevel: 'high' | 'medium' | 'low';
  authenticitySignals: string[];
  failureReason: string;
  privacyNote: string;
  verificationToken?: string;
  scanDurationMs?: number;
}

export interface PublicProfile {
  uid: string;
  nickname: string;
  university: string;
  department: string;
  bio: string;
  interests: string[];
  customInterests: string[];
  showUniversityInGlobal?: boolean;
  showInterestsInGlobal?: boolean;
  showUniversityInVoice?: boolean;
  showDepartmentInVoice?: boolean;
  showInterestsInVoice?: boolean;
  verified: boolean;
  createdAt?: number | string;
  updatedAt?: number | string;
}

export interface SessionInfo {
  studyPeriod: string;
  graduationYear: number;
  verifiedAt: number;
}

export interface FriendRequest {
  id: string;
  fromUid: string;
  toUid: string;
  fromNickname: string;
  fromUniversity: string;
  toNickname: string;
  toUniversity: string;
  sharedInterest: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt?: number;
  updatedAt?: number;
}

export interface FriendEntry {
  uid: string;
  nickname: string;
  university: string;
  department: string;
  roomId: string;
  createdAt?: number;
}

export interface BlockedEntry {
  uid: string;
  nickname: string;
  createdAt?: number;
}

export interface DirectMessage {
  id: string;
  senderUid: string;
  senderNickname: string;
  text: string;
  mediaUrl?: string;
  mediaMime?: string;
  createdAt: number;
}

export interface ForumMessage {
  id: string;
  universitySlug: string;
  senderUid: string;
  senderLabel: string;
  isAnonymousAlias: boolean;
  text: string;
  mediaUrl?: string;
  mediaMime?: string;
  createdAt: number;
  expiresAt: number;
}

export interface ForumSummary {
  slug: string;
  messageCount: number;
  activeCount: number;
  lastActivityAt: number;
}

export interface LivePresence {
  onlineCount: number;
  waitingCount: number;
  globalWaiting: number;
  voiceWaiting?: number;
  interestWaiting: number;
}

export interface VoiceSignal {
  id: string;
  senderUid: string;
  kind: 'offer' | 'answer' | 'ice' | 'mute';
  payload: string;
  createdAt: number;
}

export interface StrangerPartner {
  uid: string;
  nickname: string;
  university: string;
  department: string;
  interests: string[];
  showUniversity: boolean;
  showInterests: boolean;
}

export interface StrangerMessage {
  id: string;
  roomId: string;
  senderUid: string;
  senderNickname: string;
  text: string;
  timestamp: number;
}

export type AppSection = 'global' | 'voice' | 'interest' | 'forums' | 'friends' | 'profile';
export type ViewRoute = 'landing' | 'verify' | 'app';
