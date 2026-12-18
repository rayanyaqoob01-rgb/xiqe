import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);

// Optional Firebase App Check initialization when site key is supplied
const appCheckSiteKey = import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY as string | undefined;
if (typeof window !== 'undefined' && appCheckSiteKey && appCheckSiteKey.trim().length > 0) {
  try {
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(appCheckSiteKey.trim()),
      isTokenAutoRefreshEnabled: true,
    });
  } catch (err) {
    console.warn('App Check initialization skipped:', err);
  }
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client is offline.');
    }
    return false;
  }
}

void testConnection();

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
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function getAuthIdToken(): Promise<string> {
  const current = auth.currentUser;
  if (!current) {
    throw new Error('Authentication required.');
  }
  return current.getIdToken();
}

export function formatFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: string }).code || '')
      : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';

  switch (code) {
    case 'auth/unauthorized-domain':
      return `Domain "${host}" is not authorized for Firebase Authentication (project: ${firebaseConfig.projectId}). Add "${host}" in Firebase Console -> Authentication -> Settings -> Authorized domains.`;
    case 'auth/operation-not-allowed':
      return 'This sign-in provider is not enabled yet in Firebase Console -> Authentication -> Sign-in method.';
    case 'auth/popup-blocked':
      return 'Google sign-in popup was blocked by your browser. Redirecting to Google Sign-In...';
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before completing authentication.';
    case 'auth/cancelled-popup-request':
      return 'Sign-in request was cancelled. Please try again.';
    case 'auth/network-request-failed':
      return 'Network error communicating with Firebase Authentication. Please check your connection and try again.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password is too weak. Please use at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a moment and try again.';
    case 'auth/requires-recent-login':
      return 'Please sign out and sign back in to verify your identity before deleting your account.';
    default:
      return error instanceof Error ? error.message : 'Authentication failed. Please try again.';
  }
}

export function formatUserFriendlyError(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message.trim() : String(error || '').trim();
  if (!raw) return fallback;

  // Never leak raw serialized FirestoreErrorInfo JSON, emails, UIDs, or internal permission payloads in UI
  if (raw.startsWith('{') && (raw.includes('"operationType"') || raw.includes('"authInfo"') || raw.includes('"error"'))) {
    try {
      const parsed = JSON.parse(raw) as { error?: string };
      const inner = String(parsed.error || '');
      if (/permission|insufficient|unauthenticated|unauthorized/i.test(inner)) {
        return fallback;
      }
      if (/network|offline|unavailable|timeout/i.test(inner)) {
        return 'Connection issue. Please check your internet and try again.';
      }
    } catch {
      return fallback;
    }
    return fallback;
  }

  if (/missing or insufficient permissions|permission[-_]denied|authInfo|@.*\.com/i.test(raw)) {
    return fallback;
  }
  if (/network[-_]request[-_]failed|client is offline|unavailable/i.test(raw)) {
    return 'Connection issue. Please check your internet and try again.';
  }
  return raw;
}

