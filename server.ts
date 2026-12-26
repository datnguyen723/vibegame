import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { SEED_GAMES } from './server/seedGames.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, 'data');
const UPLOAD_HTML_DIR = path.resolve(DATA_DIR, 'uploads', 'html');
const UPLOAD_EXE_DIR = path.resolve(DATA_DIR, 'uploads', 'exe');
const UPLOAD_COVER_DIR = path.resolve(DATA_DIR, 'uploads', 'covers');
const GAMES_FILE = path.resolve(DATA_DIR, 'games.json');
const ADMIN_FILE = path.resolve(DATA_DIR, 'admin.json');

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours

const ALLOWED_CATEGORIES = new Set([
  'Hành động',
  'Giải đố',
  'Arcade',
  'Chiến thuật',
  'Thư giãn',
  'Khác',
]);

const COVER_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

interface StoredComment {
  id: string;
  author: string;
  content: string;
  createdAt: string;
}

interface StoredFileMeta {
  fileName: string;
  originalName: string;
  sizeBytes: number;
  uploadedAt: string;
}

interface StoredGame {
  id: string;
  slug: string;
  title: string;
  version: string;
  summary: string;
  category: string;
  controls: string;
  coverUrl: string | null;
  coverTheme: string;
  htmlFile: StoredFileMeta | null;
  exeFile: StoredFileMeta | null;
  externalDownloadUrl: string | null;
  plays: number;
  downloads: number;
  likes: number;
  featured: boolean;
  createdAt: string;
  updatedAt: string;
  comments: StoredComment[];
}

interface AdminCredential {
  username?: string;
  salt: string;
  hash: string;
  createdAt: string;
}

function ensureDirectories() {
  fs.mkdirSync(UPLOAD_HTML_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_EXE_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_COVER_DIR, { recursive: true });
}

function safeResolve(baseDir: string, fileName: string): string | null {
  if (!fileName || typeof fileName !== 'string') return null;
  const cleaned = path.basename(fileName);
  if (cleaned !== fileName || cleaned.includes('..') || cleaned.includes('\0')) return null;
  const resolved = path.resolve(baseDir, cleaned);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

function atomicWriteJson(filePath: string, data: unknown) {
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function slugify(input: string): string {
  const normalized = input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return normalized || `game-${crypto.randomBytes(3).toString('hex')}`;
}

function sanitizeOriginalName(raw: string, fallbackExt: string): string {
  const base = path.basename(raw || `game${fallbackExt}`);
  const cleaned = base
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80);
  if (!cleaned.toLowerCase().endsWith(fallbackExt)) {
    return `${cleaned}${fallbackExt}`;
  }
  return cleaned;
}

function isValidExternalUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function normalizeVersion(raw: unknown, fallback = '1.0'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/^v/i, '').slice(0, 24);
  return cleaned || fallback;
}

function readGames(): StoredGame[] {
  if (!fs.existsSync(GAMES_FILE)) return [];
  try {
    const raw = fs.readFileSync(GAMES_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((g) => ({
      ...g,
      version: normalizeVersion(g?.version, '1.0'),
      updatedAt: typeof g?.updatedAt === 'string' && g.updatedAt ? g.updatedAt : (g?.createdAt || new Date().toISOString()),
    }));
  } catch {
    return [];
  }
}

function saveGames(games: StoredGame[]) {
  atomicWriteJson(GAMES_FILE, games);
}

function initializeSeedData() {
  ensureDirectories();
  if (fs.existsSync(GAMES_FILE)) return;

  const now = new Date().toISOString();
  const seeded: StoredGame[] = SEED_GAMES.map((item) => {
    const target = safeResolve(UPLOAD_HTML_DIR, item.htmlFileName);
    let sizeBytes = 0;
    if (target) {
      fs.writeFileSync(target, item.htmlContent, 'utf8');
      sizeBytes = Buffer.byteLength(item.htmlContent, 'utf8');
    }
    return {
      id: item.id,
      slug: item.slug,
      title: item.title,
      version: item.version || '1.0',
      summary: item.summary,
      category: item.category,
      controls: item.controls,
      coverUrl: item.coverUrl,
      coverTheme: item.coverTheme,
      htmlFile: {
        fileName: item.htmlFileName,
        originalName: item.htmlFileName,
        sizeBytes,
        uploadedAt: now,
      },
      exeFile: null,
      externalDownloadUrl: null,
      plays: item.plays,
      downloads: 0,
      likes: item.likes,
      featured: item.featured,
      createdAt: now,
      updatedAt: now,
      comments: [],
    };
  });
  saveGames(seeded);
}

function readAdminCredential(): AdminCredential | null {
  if (!fs.existsSync(ADMIN_FILE)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(ADMIN_FILE, 'utf8'));
    if (parsed && typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function hashPasscode(passcode: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPasscode(passcode: string, stored: AdminCredential): boolean {
  const candidate = crypto.scryptSync(passcode, stored.salt, 64);
  const expected = Buffer.from(stored.hash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function verifyConstantText(input: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function getEnvPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function getEnvUsername(): string {
  return (process.env.ADMIN_USERNAME || '').trim();
}

function normalizeUsername(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim();
}

function isValidUsername(username: string): boolean {
  return username.length >= 3 && username.length <= 40 && /^[a-zA-Z0-9_.\-@]+$/.test(username);
}

function createSessionToken(username: string): string {
  const payload = JSON.stringify({
    role: 'creator',
    username,
    exp: Date.now() + SESSION_TTL_MS,
    nonce: crypto.randomBytes(8).toString('hex'),
  });
  const encoded = Buffer.from(payload).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): boolean {
  return Boolean(getSessionUsername(token));
}

function getSessionUsername(token: string): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (parsed?.role === 'creator' && typeof parsed.exp === 'number' && parsed.exp > Date.now()) {
      return typeof parsed.username === 'string' && parsed.username ? parsed.username : 'admin';
    }
    return null;
  } catch {
    return null;
  }
}

function extractBearer(req: express.Request): string {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return '';
  return header.slice(7).trim();
}

function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  const token = extractBearer(req);
  if (!verifySessionToken(token)) {
    res.status(401).json({ error: 'Vui lòng đăng nhập tài khoản quản trị để thực hiện thao tác này.' });
    return;
  }
  next();
}

function removeUploadedFile(baseDir: string, fileName?: string | null) {
  if (!fileName) return;
  const target = safeResolve(baseDir, fileName);
  if (target && fs.existsSync(target)) {
    try {
      fs.unlinkSync(target);
    } catch {
      // Ignore cleanup error
    }
  }
}

function removeCoverIfLocal(coverUrl: string | null) {
  if (!coverUrl || !coverUrl.startsWith('/api/covers/')) return;
  const name = coverUrl.slice('/api/covers/'.length);
  removeUploadedFile(UPLOAD_COVER_DIR, name);
}

// Configure multer in memory for strict validation before saving to disk
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB upper bound per file
    files: 3,
  },
});

// Simple in-memory rate limit for login/setup attempts
const authAttempts = new Map<string, { count: number; resetAt: number }>();
function checkAuthRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = authAttempts.get(ip);
  if (!entry || entry.resetAt < now) {
    authAttempts.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 12) return false;
  entry.count += 1;
  return true;
}

initializeSeedData();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// Global security baseline headers (no X-Frame-Options so AI Studio preview iframe works cleanly)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// --- Auth Endpoints ---
app.get('/api/auth/status', (req, res) => {
  const envPass = getEnvPasscode();
  const envUser = getEnvUsername();
  const stored = readAdminCredential();
  const token = extractBearer(req);
  const sessionUser = getSessionUsername(token);
  res.json({
    configured: Boolean(envPass || stored),
    hasUsername: Boolean(envUser || stored?.username),
    usesEnvPasscode: Boolean(envPass),
    authenticated: Boolean(sessionUser),
    username: sessionUser || undefined,
  });
});

app.post('/api/auth/setup', (req, res) => {
  const ip = req.ip || 'unknown';
  if (!checkAuthRateLimit(ip)) {
    res.status(429).json({ error: 'Thao tác quá nhanh. Vui lòng thử lại sau 1 phút.' });
    return;
  }
  if (getEnvPasscode() || readAdminCredential()) {
    res.status(409).json({ error: 'Tài khoản quản trị đã được thiết lập trước đó.' });
    return;
  }
  const username = normalizeUsername(req.body?.username);
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
  if (!isValidUsername(username)) {
    res.status(400).json({ error: 'Tài khoản cần từ 3 đến 40 ký tự (chữ, số, ., _, -, @).' });
    return;
  }
  if (passcode.length < 6 || passcode.length > 128) {
    res.status(400).json({ error: 'Mật khẩu cần từ 6 đến 128 ký tự.' });
    return;
  }
  const { salt, hash } = hashPasscode(passcode);
  atomicWriteJson(ADMIN_FILE, {
    username,
    salt,
    hash,
    createdAt: new Date().toISOString(),
  });
  const token = createSessionToken(username);
  res.status(201).json({ token, username });
});

app.post('/api/auth/login', (req, res) => {
  const ip = req.ip || 'unknown';
  if (!checkAuthRateLimit(ip)) {
    res.status(429).json({ error: 'Bạn đã thử quá nhiều lần. Vui lòng đợi 1 phút.' });
    return;
  }
  const username = normalizeUsername(req.body?.username);
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
  if (!username || !passcode) {
    res.status(400).json({ error: 'Vui lòng nhập đầy đủ tài khoản và mật khẩu.' });
    return;
  }
  const envPass = getEnvPasscode();
  const envUser = getEnvUsername();
  if (envPass) {
    const passOk = verifyConstantText(passcode, envPass);
    const userOk = envUser ? verifyConstantText(username.toLowerCase(), envUser.toLowerCase()) : true;
    if (!passOk || !userOk) {
      res.status(401).json({ error: 'Tài khoản hoặc mật khẩu không chính xác.' });
      return;
    }
    res.json({ token: createSessionToken(username), username });
    return;
  }
  const stored = readAdminCredential();
  if (!stored) {
    res.status(409).json({ error: 'Chưa thiết lập tài khoản quản trị lần đầu.' });
    return;
  }
  const passOk = verifyPasscode(passcode, stored);
  if (stored.username) {
    const userOk = verifyConstantText(username.toLowerCase(), stored.username.toLowerCase());
    if (!passOk || !userOk) {
      res.status(401).json({ error: 'Tài khoản hoặc mật khẩu không chính xác.' });
      return;
    }
    res.json({ token: createSessionToken(stored.username), username: stored.username });
    return;
  }
  // One-time upgrade for existing password-only admin.json
  if (!passOk) {
    res.status(401).json({ error: 'Mật khẩu không chính xác.' });
    return;
  }
  if (!isValidUsername(username)) {
    res.status(400).json({ error: 'Tài khoản cần từ 3 đến 40 ký tự (chữ, số, ., _, -, @).' });
    return;
  }
  atomicWriteJson(ADMIN_FILE, {
    ...stored,
    username,
  });
  res.json({ token: createSessionToken(username), username });
});

// --- Public Game Catalog & Play Routes ---
app.get('/api/games', (_req, res) => {
  const games = readGames().sort((a, b) => {
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    return b.createdAt.localeCompare(a.createdAt);
  });
  res.json({ games });
});

app.get('/api/games/:id', (req, res) => {
  const games = readGames();
  const game = games.find((g) => g.id === req.params.id);
  if (!game) {
    res.status(404).json({ error: 'Không tìm thấy trò chơi.' });
    return;
  }
  res.json({ game });
});

// Isolated HTML game frame endpoint
app.get('/api/games/:id/play-frame', (req, res) => {
  const games = readGames();
  const game = games.find((g) => g.id === req.params.id);
  if (!game || !game.htmlFile) {
    res.status(404).type('text/plain').send('Không tìm thấy bản game HTML.');
    return;
  }
  const filePath = safeResolve(UPLOAD_HTML_DIR, game.htmlFile.fileName);
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).type('text/plain').send('Tệp game không còn tồn tại trên máy chủ.');
    return;
  }
  // Enforce sandbox CSP so user-uploaded HTML cannot access host origin storage or APIs
  res.setHeader(
    'Content-Security-Policy',
    'sandbox allow-scripts allow-pointer-lock allow-forms;'
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.sendFile(filePath);
});

app.get('/api/games/:id/download/html', (req, res) => {
  const games = readGames();
  const game = games.find((g) => g.id === req.params.id);
  if (!game || !game.htmlFile) {
    res.status(404).json({ error: 'Không có tệp HTML để tải.' });
    return;
  }
  const filePath = safeResolve(UPLOAD_HTML_DIR, game.htmlFile.fileName);
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Tệp HTML không tồn tại.' });
    return;
  }
  game.downloads += 1;
  saveGames(games);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.download(filePath, sanitizeOriginalName(game.htmlFile.originalName, '.html'));
});

app.get('/api/games/:id/download/exe', (req, res) => {
  const games = readGames();
  const game = games.find((g) => g.id === req.params.id);
  if (!game || !game.exeFile) {
    res.status(404).json({ error: 'Không có tệp EXE để tải.' });
    return;
  }
  const filePath = safeResolve(UPLOAD_EXE_DIR, game.exeFile.fileName);
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Tệp EXE không tồn tại.' });
    return;
  }
  game.downloads += 1;
  saveGames(games);
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.download(filePath, sanitizeOriginalName(game.exeFile.originalName, '.exe'));
});

app.get('/api/covers/:fileName', (req, res) => {
  const filePath = safeResolve(UPLOAD_COVER_DIR, req.params.fileName);
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).end();
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(filePath);
});

app.post('/api/games/:id/play', (req, res) => {
  const games = readGames();
  const game = games.find((g) => g.id === req.params.id);
  if (!game) {
    res.status(404).json({ error: 'Không tìm thấy trò chơi.' });
    return;
  }
  game.plays += 1;
  saveGames(games);
  res.json({ plays: game.plays });
});

app.post('/api/games/:id/like', (req, res) => {
  const games = readGames();
  const game = games.find((g) => g.id === req.params.id);
  if (!game) {
    res.status(404).json({ error: 'Không tìm thấy trò chơi.' });
    return;
  }
  const delta = req.body?.action === 'unlike' ? -1 : 1;
  game.likes = Math.max(0, game.likes + delta);
  saveGames(games);
  res.json({ likes: game.likes });
});

app.post('/api/games/:id/comments', (req, res) => {
  const games = readGames();
  const game = games.find((g) => g.id === req.params.id);
  if (!game) {
    res.status(404).json({ error: 'Không tìm thấy trò chơi.' });
    return;
  }
  const author = typeof req.body?.author === 'string' ? req.body.author.trim().slice(0, 40) : '';
  const content = typeof req.body?.content === 'string' ? req.body.content.trim().slice(0, 400) : '';
  if (!author || !content) {
    res.status(400).json({ error: 'Vui lòng nhập tên và nội dung bình luận.' });
    return;
  }
  const comment: StoredComment = {
    id: crypto.randomBytes(6).toString('hex'),
    author,
    content,
    createdAt: new Date().toISOString(),
  };
  game.comments.unshift(comment);
  if (game.comments.length > 50) {
    game.comments = game.comments.slice(0, 50);
  }
  saveGames(games);
  res.status(201).json({ comment });
});

// --- Protected Creator Routes ---
const uploadFields = upload.fields([
  { name: 'htmlFile', maxCount: 1 },
  { name: 'exeFile', maxCount: 1 },
  { name: 'coverFile', maxCount: 1 },
]);

function handleUploadFiles(
  files: Record<string, Express.Multer.File[]> | undefined,
  id: string
): {
  htmlFile?: StoredFileMeta;
  exeFile?: StoredFileMeta;
  coverUrl?: string;
  error?: string;
} {
  const result: {
    htmlFile?: StoredFileMeta;
    exeFile?: StoredFileMeta;
    coverUrl?: string;
    error?: string;
  } = {};

  if (!files) return result;
  const now = new Date().toISOString();

  const html = files.htmlFile?.[0];
  if (html) {
    const ext = path.extname(html.originalname || '').toLowerCase();
    if (ext !== '.html' && ext !== '.htm') {
      return { error: 'Tệp chơi trên trình duyệt phải có định dạng .html hoặc .htm.' };
    }
    if (html.size > 50 * 1024 * 1024) {
      return { error: 'Tệp HTML vượt quá giới hạn 50 MB.' };
    }
    const storedName = `${id}-${crypto.randomBytes(4).toString('hex')}.html`;
    const dest = safeResolve(UPLOAD_HTML_DIR, storedName);
    if (!dest) return { error: 'Tên tệp HTML không hợp lệ.' };
    fs.writeFileSync(dest, html.buffer);
    result.htmlFile = {
      fileName: storedName,
      originalName: sanitizeOriginalName(html.originalname, '.html'),
      sizeBytes: html.size,
      uploadedAt: now,
    };
  }

  const exe = files.exeFile?.[0];
  if (exe) {
    const ext = path.extname(exe.originalname || '').toLowerCase();
    if (ext !== '.exe') {
      return { error: 'Tệp cài đặt PC phải có định dạng .exe.' };
    }
    if (exe.size > 50 * 1024 * 1024) {
      return { error: 'Tệp EXE vượt quá giới hạn 50 MB. Với tệp lớn hơn, hãy dán link tải ngoài.' };
    }
    const storedName = `${id}-${crypto.randomBytes(4).toString('hex')}.exe`;
    const dest = safeResolve(UPLOAD_EXE_DIR, storedName);
    if (!dest) return { error: 'Tên tệp EXE không hợp lệ.' };
    fs.writeFileSync(dest, exe.buffer);
    result.exeFile = {
      fileName: storedName,
      originalName: sanitizeOriginalName(exe.originalname, '.exe'),
      sizeBytes: exe.size,
      uploadedAt: now,
    };
  }

  const cover = files.coverFile?.[0];
  if (cover) {
    const ext = path.extname(cover.originalname || '').toLowerCase();
    if (!COVER_EXTENSIONS.has(ext)) {
      return { error: 'Ảnh bìa chỉ hỗ trợ định dạng JPG, PNG hoặc WebP.' };
    }
    if (cover.size > 5 * 1024 * 1024) {
      return { error: 'Ảnh bìa vượt quá giới hạn 5 MB.' };
    }
    const storedName = `${id}-${crypto.randomBytes(4).toString('hex')}${ext}`;
    const dest = safeResolve(UPLOAD_COVER_DIR, storedName);
    if (!dest) return { error: 'Tên tệp ảnh bìa không hợp lệ.' };
    fs.writeFileSync(dest, cover.buffer);
    result.coverUrl = `/api/covers/${storedName}`;
  }

  return result;
}

app.post('/api/games', requireAdmin, (req, res) => {
  uploadFields(req, res, (err) => {
    if (err) {
      res.status(400).json({ error: err.message || 'Không thể tải tệp lên.' });
      return;
    }
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 80) : '';
    const version = normalizeVersion(req.body?.version, '1.0');
    const summary = typeof req.body?.summary === 'string' ? req.body.summary.trim().slice(0, 320) : '';
    const controls = typeof req.body?.controls === 'string' ? req.body.controls.trim().slice(0, 180) : '';
    const categoryRaw = typeof req.body?.category === 'string' ? req.body.category.trim() : 'Arcade';
    const category = ALLOWED_CATEGORIES.has(categoryRaw) ? categoryRaw : 'Khác';
    const coverTheme = typeof req.body?.coverTheme === 'string' ? req.body.coverTheme.trim().slice(0, 40) : 'slate-amber';
    const featured = req.body?.featured === 'true' || req.body?.featured === true;
    const externalUrlRaw = typeof req.body?.externalDownloadUrl === 'string' ? req.body.externalDownloadUrl.trim() : '';

    if (!title) {
      res.status(400).json({ error: 'Vui lòng nhập tên trò chơi.' });
      return;
    }
    if (externalUrlRaw && !isValidExternalUrl(externalUrlRaw)) {
      res.status(400).json({ error: 'Link tải ngoài phải bắt đầu bằng http:// hoặc https://.' });
      return;
    }

    const slug = slugify(title);
    const id = `${slug}-${crypto.randomBytes(3).toString('hex')}`;
    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const processed = handleUploadFiles(files, id);
    if (processed.error) {
      res.status(400).json({ error: processed.error });
      return;
    }

    if (!processed.htmlFile && !processed.exeFile && !externalUrlRaw) {
      res.status(400).json({ error: 'Hãy tải lên ít nhất một tệp .html, .exe hoặc nhập link tải ngoài.' });
      return;
    }

    const games = readGames();

    const now = new Date().toISOString();
    const newGame: StoredGame = {
      id,
      slug,
      title,
      version,
      summary: summary || 'Trò chơi mini tự phát triển.',
      category,
      controls: controls || 'Chuột hoặc bàn phím',
      coverUrl: processed.coverUrl || null,
      coverTheme,
      htmlFile: processed.htmlFile || null,
      exeFile: processed.exeFile || null,
      externalDownloadUrl: externalUrlRaw || null,
      plays: 0,
      downloads: 0,
      likes: 0,
      featured,
      createdAt: now,
      updatedAt: now,
      comments: [],
    };
    games.unshift(newGame);
    saveGames(games);
    res.status(201).json({ game: newGame });
  });
});

app.put('/api/games/:id', requireAdmin, (req, res) => {
  uploadFields(req, res, (err) => {
    if (err) {
      res.status(400).json({ error: err.message || 'Không thể tải tệp lên.' });
      return;
    }
    const games = readGames();
    const game = games.find((g) => g.id === req.params.id);
    if (!game) {
      res.status(404).json({ error: 'Không tìm thấy trò chơi.' });
      return;
    }

    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 80) : game.title;
    const version = normalizeVersion(req.body?.version, game.version || '1.0');
    const summary = typeof req.body?.summary === 'string' ? req.body.summary.trim().slice(0, 320) : game.summary;
    const controls = typeof req.body?.controls === 'string' ? req.body.controls.trim().slice(0, 180) : game.controls;
    const categoryRaw = typeof req.body?.category === 'string' ? req.body.category.trim() : game.category;
    const category = ALLOWED_CATEGORIES.has(categoryRaw) ? categoryRaw : game.category;
    const coverTheme = typeof req.body?.coverTheme === 'string' ? req.body.coverTheme.trim().slice(0, 40) : game.coverTheme;
    const featured = req.body?.featured === 'true' || req.body?.featured === true;
    const removeHtml = req.body?.removeHtml === 'true';
    const removeExe = req.body?.removeExe === 'true';
    const externalUrlRaw = typeof req.body?.externalDownloadUrl === 'string' ? req.body.externalDownloadUrl.trim() : (game.externalDownloadUrl || '');

    if (!title) {
      res.status(400).json({ error: 'Tên trò chơi không được để trống.' });
      return;
    }
    if (externalUrlRaw && !isValidExternalUrl(externalUrlRaw)) {
      res.status(400).json({ error: 'Link tải ngoài phải bắt đầu bằng http:// hoặc https://.' });
      return;
    }

    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const processed = handleUploadFiles(files, game.id);
    if (processed.error) {
      res.status(400).json({ error: processed.error });
      return;
    }

    if (removeHtml && !processed.htmlFile) {
      removeUploadedFile(UPLOAD_HTML_DIR, game.htmlFile?.fileName);
      game.htmlFile = null;
    } else if (processed.htmlFile) {
      removeUploadedFile(UPLOAD_HTML_DIR, game.htmlFile?.fileName);
      game.htmlFile = processed.htmlFile;
    }

    if (removeExe && !processed.exeFile) {
      removeUploadedFile(UPLOAD_EXE_DIR, game.exeFile?.fileName);
      game.exeFile = null;
    } else if (processed.exeFile) {
      removeUploadedFile(UPLOAD_EXE_DIR, game.exeFile?.fileName);
      game.exeFile = processed.exeFile;
    }

    if (processed.coverUrl) {
      removeCoverIfLocal(game.coverUrl);
      game.coverUrl = processed.coverUrl;
    }

    if (!game.htmlFile && !game.exeFile && !externalUrlRaw) {
      res.status(400).json({ error: 'Mỗi game cần giữ ít nhất một tệp .html, .exe hoặc link tải ngoài.' });
      return;
    }

    game.title = title;
    game.version = version;
    game.summary = summary;
    game.controls = controls;
    game.category = category;
    game.coverTheme = coverTheme;
    game.featured = featured;
    game.externalDownloadUrl = externalUrlRaw || null;
    game.updatedAt = new Date().toISOString();

    saveGames(games);
    res.json({ game });
  });
});

app.delete('/api/games/:id', requireAdmin, (req, res) => {
  const games = readGames();
  const idx = games.findIndex((g) => g.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Không tìm thấy trò chơi.' });
    return;
  }
  const [removed] = games.splice(idx, 1);
  removeUploadedFile(UPLOAD_HTML_DIR, removed.htmlFile?.fileName);
  removeUploadedFile(UPLOAD_EXE_DIR, removed.exeFile?.fileName);
  removeCoverIfLocal(removed.coverUrl);
  saveGames(games);
  res.json({ deleted: true, id: removed.id });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Trạm Game server đang chạy tại http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Không thể khởi động máy chủ:', err);
  process.exit(1);
});
