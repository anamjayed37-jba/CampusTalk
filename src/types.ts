import type { UniversityEntry } from './shared/universities';

export interface VerificationResult {
  verified: boolean;
  isStudentIdCard: boolean;
  detectedUniversityName: string;
  matchedUniversity: UniversityEntry | null;
  studentIdMasked: string;
  hasStudentId: boolean;
  department: string;
  graduationYear: number;
  validThroughLabel: string;
  isCurrentStudent: boolean;
  authenticityLevel: 'high' | 'medium' | 'low';
  authenticitySignals: string[];
  failureReason: string;
  privacyNote: string;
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
  verified: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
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
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FriendEntry {
  uid: string;
  nickname: string;
  university: string;
  department: string;
  roomId: string;
  createdAt?: unknown;
}

export interface BlockedEntry {
  uid: string;
  nickname: string;
  createdAt?: unknown;
}

export interface DirectMessage {
  id: string;
  senderUid: string;
  senderNickname: string;
  text: string;
  createdAt?: unknown;
}

export interface CampusMessage {
  id: string;
  roomId: string;
  senderUid: string;
  senderNickname: string;
  university: string;
  topic: string;
  text: string;
  createdAt?: unknown;
}

export interface LivePresence {
  onlineCount: number;
  waitingCount: number;
  globalWaiting: number;
  interestWaiting: number;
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

export type AppSection = 'global' | 'interest' | 'friends' | 'profile';
export type ViewRoute = 'landing' | 'verify' | 'login' | 'app';
