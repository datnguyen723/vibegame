import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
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

// Startup connection check (read-only)
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export interface UserProgressRecord {
  userId: string;
  gameId: string;
  gameTitle: string;
  highScore: number;
  level: number;
  playCount: number;
  checkpoint?: string;
  note?: string;
  lastPlayedAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;

function clampNumber(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function sanitizeText(val: string | undefined, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  await ensureUserProfile(result.user);
  return result.user;
}

export async function signOutPlayer(): Promise<void> {
  await signOut(auth);
}

export async function ensureUserProfile(user: User): Promise<void> {
  const uid = user.uid;
  if (!VALID_ID_RE.test(uid)) return;
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  const displayName = sanitizeText(user.displayName || user.email?.split('@')[0] || 'Người chơi', 80);
  const email = sanitizeText(user.email || undefined, 120);
  const photoURL = sanitizeText(user.photoURL || undefined, 500);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const payload: Record<string, unknown> = {
        uid,
        displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (email) payload.email = email;
      if (photoURL) payload.photoURL = photoURL;
      await setDoc(ref, payload);
    } else {
      const payload: Record<string, unknown> = {
        displayName,
        updatedAt: serverTimestamp(),
      };
      if (email) payload.email = email;
      if (photoURL) payload.photoURL = photoURL;
      await updateDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getGameProgress(
  uid: string,
  gameId: string
): Promise<UserProgressRecord | null> {
  if (!VALID_ID_RE.test(uid) || !VALID_ID_RE.test(gameId)) return null;
  const path = `users/${uid}/progress/${gameId}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'progress', gameId));
    if (!snap.exists()) return null;
    return snap.data() as UserProgressRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listUserProgress(uid: string): Promise<UserProgressRecord[]> {
  if (!VALID_ID_RE.test(uid)) return [];
  const path = `users/${uid}/progress`;
  try {
    const q = query(
      collection(db, 'users', uid, 'progress'),
      where('userId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => d.data() as UserProgressRecord);
    rows.sort((a, b) => {
      const ta = a.lastPlayedAt?.toMillis?.() ?? 0;
      const tb = b.lastPlayedAt?.toMillis?.() ?? 0;
      return tb - ta;
    });
    return rows;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface SaveProgressInput {
  score?: number;
  level?: number;
  incrementPlay?: boolean;
  checkpoint?: string;
  note?: string;
  replaceScore?: boolean;
}

export async function saveGameProgress(
  user: User,
  gameId: string,
  gameTitle: string,
  input: SaveProgressInput
): Promise<UserProgressRecord | null> {
  const uid = user.uid;
  if (!VALID_ID_RE.test(uid) || !VALID_ID_RE.test(gameId)) return null;

  const safeTitle = sanitizeText(gameTitle, 100) || 'Game';
  const path = `users/${uid}/progress/${gameId}`;
  const ref = doc(db, 'users', uid, 'progress', gameId);

  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await ensureUserProfile(user);
      const nextScore = clampNumber(input.score ?? 0, 0, 1_000_000_000);
      const nextLevel = clampNumber(input.level ?? 1, 0, 10_000);
      const payload: Record<string, unknown> = {
        userId: uid,
        gameId,
        gameTitle: safeTitle,
        highScore: nextScore,
        level: nextLevel,
        playCount: input.incrementPlay ? 1 : 0,
        lastPlayedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (input.checkpoint !== undefined) {
        payload.checkpoint = sanitizeText(input.checkpoint, 4000);
      }
      if (input.note !== undefined) {
        payload.note = sanitizeText(input.note, 200);
      }
      await setDoc(ref, payload);
      return {
        userId: uid,
        gameId,
        gameTitle: safeTitle,
        highScore: nextScore,
        level: nextLevel,
        playCount: input.incrementPlay ? 1 : 0,
        checkpoint: typeof payload.checkpoint === 'string' ? payload.checkpoint : undefined,
        note: typeof payload.note === 'string' ? payload.note : undefined,
      };
    }

    const prev = existingSnap.data() as UserProgressRecord;
    const candidateScore = input.score !== undefined ? clampNumber(input.score, 0, 1_000_000_000) : prev.highScore;
    const nextScore = input.replaceScore ? candidateScore : Math.max(prev.highScore || 0, candidateScore);
    const candidateLevel = input.level !== undefined ? clampNumber(input.level, 0, 10_000) : prev.level;
    const nextLevel = input.replaceScore ? candidateLevel : Math.max(prev.level || 0, candidateLevel);
    const nextPlayCount = clampNumber((prev.playCount || 0) + (input.incrementPlay ? 1 : 0), 0, 1_000_000);

    const updates: Record<string, unknown> = {
      gameTitle: safeTitle,
      highScore: nextScore,
      level: nextLevel,
      playCount: nextPlayCount,
      lastPlayedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (input.checkpoint !== undefined) {
      updates.checkpoint = sanitizeText(input.checkpoint, 4000);
    }
    if (input.note !== undefined) {
      updates.note = sanitizeText(input.note, 200);
    }

    await updateDoc(ref, updates);
    return {
      ...prev,
      gameTitle: safeTitle,
      highScore: nextScore,
      level: nextLevel,
      playCount: nextPlayCount,
      checkpoint: input.checkpoint !== undefined ? sanitizeText(input.checkpoint, 4000) : prev.checkpoint,
      note: input.note !== undefined ? sanitizeText(input.note, 200) : prev.note,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteGameProgress(uid: string, gameId: string): Promise<void> {
  if (!VALID_ID_RE.test(uid) || !VALID_ID_RE.test(gameId)) return;
  const path = `users/${uid}/progress/${gameId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'progress', gameId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
