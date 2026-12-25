import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { initializeFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = initializeFirestore(
  app,
  {
    experimentalForceLongPolling: true,
    ignoreUndefinedProperties: true,
  },
  firebaseConfig.firestoreDatabaseId
);
export const auth = getAuth(app);

// Global in-memory circuit breaker for Firestore daily quota exhaustion.
// Keeps the app calm and data safe without crash loops; a fresh page load after reset resumes immediately.
const QUOTA_PAUSE_COOLDOWN_MS = 30 * 60_000;
let quotaPausedUntil = 0;
const quotaListeners = new Set<(paused: boolean) => void>();

export function isFirestoreQuotaError(error: unknown): boolean {
  if (!error) return false;
  const e = error as { code?: unknown; status?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code.toLowerCase() : '';
  if (code === 'resource-exhausted' || code === 'quota-exceeded') return true;
  if (e.status === 429) return true;
  const msg =
    typeof e.message === 'string'
      ? e.message
      : error instanceof Error
        ? error.message
        : String(error);
  return /quota exceeded|resource[-_ ]exhausted|free daily/i.test(msg);
}

export function isFirestoreQuotaPaused(): boolean {
  if (quotaPausedUntil === 0) return false;
  if (Date.now() >= quotaPausedUntil) {
    quotaPausedUntil = 0;
    quotaListeners.forEach((cb) => cb(false));
    return false;
  }
  return true;
}

export function tripFirestoreQuotaPause(): void {
  const alreadyPaused = isFirestoreQuotaPaused();
  quotaPausedUntil = Date.now() + QUOTA_PAUSE_COOLDOWN_MS;
  if (!alreadyPaused) {
    quotaListeners.forEach((cb) => cb(true));
  }
}

export function resetFirestoreQuotaPause(): void {
  const wasPaused = quotaPausedUntil > 0;
  quotaPausedUntil = 0;
  if (wasPaused) {
    quotaListeners.forEach((cb) => cb(false));
  }
}

export function subscribeQuotaPause(listener: (paused: boolean) => void): () => void {
  quotaListeners.add(listener);
  listener(isFirestoreQuotaPaused());
  return () => {
    quotaListeners.delete(listener);
  };
}

export const QUOTA_PAUSED_USER_MESSAGE =
  'Daily cloud limit reached. Live sync is paused temporarily and will automatically resume after the daily reset (midnight Pacific). Your saved profile and local chats are completely safe.';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (isFirestoreQuotaError(error)) {
    tripFirestoreQuotaPause();
  }
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      tripFirestoreQuotaPause();
      return;
    }
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Firebase client appears offline. Check firebase-applet-config.json.');
    }
  }
}
