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
import type { GameCategory, GameComment, GameRecord } from './types';
import { isSafeCoverUrl, isSafeHttpUrl } from './utils/format';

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

const ADMIN_OWNER_EMAIL = 'datnguyen7223@gmail.com';
const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;
const HTML_CHUNK_SIZE = 240_000; // Safe under 1 MiB UTF-8 doc cap even with 3-byte chars
const MAX_CHUNKS = 90;

const ALLOWED_CATEGORIES = new Set<GameCategory>([
  'Hành động',
  'Giải đố',
  'Arcade',
  'Chiến thuật',
  'Thư giãn',
  'Khác',
]);

export function isCloudAdminUser(user: User | null): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return user.email.toLowerCase() === ADMIN_OWNER_EMAIL;
}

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

function clampNumber(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function sanitizeText(val: string | undefined, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function sanitizeId(raw: string, fallbackPrefix = 'item'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (cleaned && VALID_ID_RE.test(cleaned)) return cleaned.slice(0, 128);
  return `${fallbackPrefix}-${Date.now().toString(36)}`;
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

// --- Persistent Cloud Game Catalog (Survives Git Pushes & Vercel Redeploys) ---

interface CloudGameDoc {
  id: string;
  slug: string;
  title: string;
  version: string;
  summary: string;
  category: string;
  controls: string;
  coverUrl?: string;
  coverTheme: string;
  hasHtml: boolean;
  htmlOriginalName?: string;
  htmlSizeBytes?: number;
  htmlChunkCount: number;
  exeOriginalName?: string;
  exeSizeBytes?: number;
  externalDownloadUrl?: string;
  plays: number;
  downloads: number;
  likes: number;
  featured: boolean;
  deleted: boolean;
  isCatalog: boolean;
  createdAtIso: string;
  updatedAtIso: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

function docToGameRecord(data: CloudGameDoc): GameRecord {
  const category = ALLOWED_CATEGORIES.has(data.category as GameCategory)
    ? (data.category as GameCategory)
    : 'Khác';
  return {
    id: data.id,
    slug: data.slug,
    title: data.title,
    version: data.version || '1.0',
    summary: data.summary || '',
    category,
    controls: data.controls || 'Chuột hoặc bàn phím',
    coverUrl: data.coverUrl && isSafeCoverUrl(data.coverUrl) ? data.coverUrl : null,
    coverTheme: data.coverTheme || 'slate-amber',
    htmlFile: data.hasHtml
      ? {
          fileName: `${data.id}.html`,
          originalName: data.htmlOriginalName || `${data.slug || data.id}.html`,
          sizeBytes: data.htmlSizeBytes || 0,
          uploadedAt: data.updatedAtIso || data.createdAtIso,
        }
      : null,
    exeFile: data.exeOriginalName
      ? {
          fileName: `${data.id}.exe`,
          originalName: data.exeOriginalName,
          sizeBytes: data.exeSizeBytes || 0,
          uploadedAt: data.updatedAtIso || data.createdAtIso,
        }
      : null,
    externalDownloadUrl:
      data.externalDownloadUrl && isSafeHttpUrl(data.externalDownloadUrl)
        ? data.externalDownloadUrl
        : null,
    plays: data.plays || 0,
    downloads: data.downloads || 0,
    likes: data.likes || 0,
    featured: Boolean(data.featured),
    createdAt: data.createdAtIso,
    updatedAt: data.updatedAtIso || data.createdAtIso,
    comments: [],
    htmlChunkCount: data.htmlChunkCount || 0,
    inCloud: true,
  };
}

export async function listCloudGames(): Promise<{
  active: GameRecord[];
  deletedIds: Set<string>;
}> {
  const deletedIds = new Set<string>();
  const active: GameRecord[] = [];
  try {
    const q = query(
      collection(db, 'games'),
      where('isCatalog', '==', true),
      limit(100)
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      const data = d.data() as CloudGameDoc;
      if (!data?.id) continue;
      if (data.deleted) {
        deletedIds.add(data.id);
      } else {
        active.push(docToGameRecord(data));
      }
    }
  } catch (error) {
    console.warn('Could not load cloud catalog:', error);
  }
  return { active, deletedIds };
}

export async function getCloudGameHtml(gameId: string): Promise<string | null> {
  if (!VALID_ID_RE.test(gameId)) return null;
  try {
    const q = query(
      collection(db, 'games', gameId, 'chunks'),
      where('gameId', '==', gameId),
      limit(100)
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const parts = snap.docs
      .map((d) => d.data() as { index: number; data: string })
      .filter((item) => typeof item.data === 'string')
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    if (parts.length === 0) return null;
    return parts.map((p) => p.data).join('');
  } catch (error) {
    console.warn('Could not load cloud HTML chunks:', error);
    return null;
  }
}

export async function compressCoverToDataUrl(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve(null);
      img.onload = () => {
        const maxW = 640;
        const maxH = 480;
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (width <= 0 || height <= 0) {
          resolve(null);
          return;
        }
        const ratio = Math.min(maxW / width, maxH / height, 1);
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const webp = canvas.toDataURL('image/webp', 0.78);
        if (webp.length <= 320_000 && webp.startsWith('data:image/webp;base64,')) {
          resolve(webp);
          return;
        }
        const jpeg = canvas.toDataURL('image/jpeg', 0.72);
        resolve(
          jpeg.length <= 320_000 && jpeg.startsWith('data:image/jpeg;base64,') ? jpeg : null
        );
      };
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.readAsDataURL(file);
  });
}

function splitHtmlIntoChunks(html: string): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < html.length; i += HTML_CHUNK_SIZE) {
    chunks.push(html.slice(i, i + HTML_CHUNK_SIZE));
  }
  return chunks.slice(0, MAX_CHUNKS);
}

export interface SaveCloudGameOptions {
  htmlContent?: string | null;
  removeHtml?: boolean;
  coverDataUrl?: string | null;
}

export async function saveCloudGame(
  game: GameRecord,
  options: SaveCloudGameOptions = {}
): Promise<number> {
  const gameId = sanitizeId(game.id, 'game');
  const slug = sanitizeId(game.slug || gameId, 'game').slice(0, 80);
  const path = `games/${gameId}`;
  const ref = doc(db, 'games', gameId);

  try {
    const existingSnap = await getDoc(ref);
    const existingData = existingSnap.exists() ? (existingSnap.data() as CloudGameDoc) : null;

    let htmlChunkCount = existingData?.htmlChunkCount || 0;
    let chunksToWrite: string[] | null = null;
    if (options.removeHtml) {
      htmlChunkCount = 0;
    } else if (typeof options.htmlContent === 'string' && options.htmlContent.length > 0) {
      if (options.htmlContent.length > HTML_CHUNK_SIZE * MAX_CHUNKS) {
        throw new Error('File HTML quá lớn để lưu lên Firestore.');
      }
      chunksToWrite = splitHtmlIntoChunks(options.htmlContent);
      htmlChunkCount = chunksToWrite.length;
    }

    const nowIso = new Date().toISOString();
    const createdAtIso =
      existingData?.createdAtIso ||
      (game.createdAt && game.createdAt.length >= 10 ? game.createdAt.slice(0, 40) : nowIso);
    const updatedAtIso =
      game.updatedAt && game.updatedAt.length >= 10 ? game.updatedAt.slice(0, 40) : nowIso;

    const category: GameCategory = ALLOWED_CATEGORIES.has(game.category) ? game.category : 'Khác';
    const hasHtml = Boolean(!options.removeHtml && (game.htmlFile || htmlChunkCount > 0));

    const payload: Record<string, unknown> = {
      id: gameId,
      slug,
      title: sanitizeText(game.title, 80) || 'Game',
      version: sanitizeText(game.version, 24) || '1.0',
      summary: sanitizeText(game.summary, 320),
      category,
      controls: sanitizeText(game.controls, 180),
      coverTheme: sanitizeText(game.coverTheme, 40) || 'slate-amber',
      hasHtml,
      htmlChunkCount: hasHtml ? htmlChunkCount : 0,
      plays: clampNumber(Math.max(game.plays || 0, existingData?.plays || 0), 0, 1_000_000_000),
      downloads: clampNumber(
        Math.max(game.downloads || 0, existingData?.downloads || 0),
        0,
        1_000_000_000
      ),
      likes: clampNumber(Math.max(game.likes || 0, existingData?.likes || 0), 0, 1_000_000_000),
      featured: Boolean(game.featured),
      deleted: false,
      isCatalog: true,
      createdAtIso,
      updatedAtIso,
      createdAt: existingData?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const candidateCover = options.coverDataUrl || game.coverUrl || existingData?.coverUrl || null;
    if (candidateCover && isSafeCoverUrl(candidateCover)) {
      payload.coverUrl = candidateCover;
    }

    if (hasHtml) {
      const htmlName = sanitizeText(
        game.htmlFile?.originalName || existingData?.htmlOriginalName || `${slug}.html`,
        100
      );
      if (htmlName) payload.htmlOriginalName = htmlName;
      const htmlBytes =
        typeof options.htmlContent === 'string'
          ? new TextEncoder().encode(options.htmlContent).length
          : game.htmlFile?.sizeBytes || existingData?.htmlSizeBytes || 0;
      payload.htmlSizeBytes = clampNumber(htmlBytes, 0, 60_000_000);
    }

    if (game.exeFile?.originalName) {
      payload.exeOriginalName = sanitizeText(game.exeFile.originalName, 100);
      payload.exeSizeBytes = clampNumber(game.exeFile.sizeBytes || 0, 0, 60_000_000);
    }

    if (game.externalDownloadUrl && isSafeHttpUrl(game.externalDownloadUrl)) {
      payload.externalDownloadUrl = game.externalDownloadUrl.slice(0, 500);
    }

    await setDoc(ref, payload);

    // Sync chunks subcollection
    if (options.removeHtml) {
      const oldChunks = await getDocs(
        query(collection(db, 'games', gameId, 'chunks'), where('gameId', '==', gameId), limit(100))
      );
      await Promise.all(oldChunks.docs.map((d) => deleteDoc(d.ref)));
    } else if (chunksToWrite) {
      for (let i = 0; i < chunksToWrite.length; i += 1) {
        const chunkRef = doc(db, 'games', gameId, 'chunks', `chunk-${i}`);
        const chunkSnap = await getDoc(chunkRef);
        const existingCreated = chunkSnap.exists()
          ? (chunkSnap.data() as { createdAt?: Timestamp }).createdAt
          : undefined;
        await setDoc(chunkRef, {
          gameId,
          index: i,
          data: chunksToWrite[i],
          createdAt: existingCreated ?? serverTimestamp(),
        });
      }
      // Clean up leftover tail chunks if game got smaller
      const oldChunks = await getDocs(
        query(collection(db, 'games', gameId, 'chunks'), where('gameId', '==', gameId), limit(100))
      );
      await Promise.all(
        oldChunks.docs
          .filter((d) => {
            const idx = (d.data() as { index?: number }).index ?? -1;
            return idx >= chunksToWrite!.length;
          })
          .map((d) => deleteDoc(d.ref))
      );
    }

    return hasHtml ? htmlChunkCount : 0;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function softDeleteCloudGame(game: GameRecord): Promise<void> {
  const gameId = sanitizeId(game.id, 'game');
  const slug = sanitizeId(game.slug || gameId, 'game').slice(0, 80);
  const path = `games/${gameId}`;
  const ref = doc(db, 'games', gameId);
  try {
    const existingSnap = await getDoc(ref);
    const existingData = existingSnap.exists() ? (existingSnap.data() as CloudGameDoc) : null;
    const nowIso = new Date().toISOString();
    const category: GameCategory = ALLOWED_CATEGORIES.has(game.category) ? game.category : 'Khác';

    await setDoc(ref, {
      id: gameId,
      slug,
      title: sanitizeText(game.title, 80) || 'Game',
      version: sanitizeText(game.version, 24) || '1.0',
      summary: sanitizeText(game.summary, 320),
      category,
      controls: sanitizeText(game.controls, 180),
      coverTheme: sanitizeText(game.coverTheme, 40) || 'slate-amber',
      hasHtml: false,
      htmlChunkCount: 0,
      plays: clampNumber(game.plays || 0, 0, 1_000_000_000),
      downloads: clampNumber(game.downloads || 0, 0, 1_000_000_000),
      likes: clampNumber(game.likes || 0, 0, 1_000_000_000),
      featured: false,
      deleted: true,
      isCatalog: true,
      createdAtIso: existingData?.createdAtIso || game.createdAt || nowIso,
      updatedAtIso: nowIso,
      createdAt: existingData?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listCloudComments(gameId: string): Promise<GameComment[]> {
  if (!VALID_ID_RE.test(gameId)) return [];
  try {
    const q = query(
      collection(db, 'games', gameId, 'comments'),
      where('gameId', '==', gameId),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data() as {
          id: string;
          author: string;
          content: string;
          createdAtIso: string;
        };
        return {
          id: data.id,
          author: data.author,
          content: data.content,
          createdAt: data.createdAtIso,
        };
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch {
    return [];
  }
}

export async function addCloudComment(
  user: User,
  gameId: string,
  author: string,
  content: string
): Promise<GameComment | null> {
  if (!user.emailVerified || !VALID_ID_RE.test(gameId)) return null;
  const commentId = `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const nowIso = new Date().toISOString();
  const safeAuthor = sanitizeText(author, 40) || 'Người chơi';
  const safeContent = sanitizeText(content, 400);
  if (!safeContent) return null;

  try {
    const gameSnap = await getDoc(doc(db, 'games', gameId));
    if (!gameSnap.exists()) return null;
    await setDoc(doc(db, 'games', gameId, 'comments', commentId), {
      id: commentId,
      gameId,
      userId: user.uid,
      author: safeAuthor,
      content: safeContent,
      createdAtIso: nowIso,
      createdAt: serverTimestamp(),
    });
    return {
      id: commentId,
      author: safeAuthor,
      content: safeContent,
      createdAt: nowIso,
    };
  } catch {
    return null;
  }
}
