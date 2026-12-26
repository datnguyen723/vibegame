import { useRef, useState } from 'react';
import {
  Cloud,
  CloudUpload,
  Download,
  FileCode2,
  ImagePlus,
  Lock,
  LogOut,
  Monitor,
  Pencil,
  Play,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AuthStatusResponse, GameBackupPayload, GameCategory, GameRecord } from '../types';
import {
  compressCoverToDataUrl,
  getCloudGameHtml,
  isCloudAdminUser,
  saveCloudGame,
  softDeleteCloudGame,
} from '../firebase';
import { COVER_THEMES, formatBytes, formatNumber, formatShortDate } from '../utils/format';
import { GameCover } from './GameCover';

const CATEGORIES: GameCategory[] = [
  'Hành động',
  'Giải đố',
  'Arcade',
  'Chiến thuật',
  'Thư giãn',
  'Khác',
];

async function safeJson(res: Response) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

interface CreatorStudioModalProps {
  authStatus: AuthStatusResponse;
  token: string;
  user: User | null;
  games: GameRecord[];
  onSignIn: () => Promise<void>;
  onClose: () => void;
  onAuthenticated: (token: string, username?: string) => void;
  onLogout: () => void;
  onGamesChanged: () => Promise<void>;
  onPreviewGame: (game: GameRecord) => void;
}

export function CreatorStudioModal({
  authStatus,
  token,
  user,
  games,
  onSignIn,
  onClose,
  onAuthenticated,
  onLogout,
  onGamesChanged,
  onPreviewGame,
}: CreatorStudioModalProps) {
  const canCloudSync = isCloudAdminUser(user);
  const [username, setUsername] = useState('');
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  const [tab, setTab] = useState<'form' | 'manage'>('form');
  const [editingGame, setEditingGame] = useState<GameRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [version, setVersion] = useState('1.0');
  const [summary, setSummary] = useState('');
  const [category, setCategory] = useState<GameCategory>('Arcade');
  const [controls, setControls] = useState('Chuột hoặc phím mũi tên');
  const [coverTheme, setCoverTheme] = useState('slate-amber');
  const [externalUrl, setExternalUrl] = useState('');
  const [featured, setFeatured] = useState(false);
  const [htmlFile, setHtmlFile] = useState<File | null>(null);
  const [exeFile, setExeFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [removeHtml, setRemoveHtml] = useState(false);
  const [removeExe, setRemoveExe] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudNotice, setCloudNotice] = useState('');
  const [cloudError, setCloudError] = useState('');

  const htmlInputRef = useRef<HTMLInputElement | null>(null);
  const exeInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const resetForm = () => {
    setEditingGame(null);
    setTitle('');
    setVersion('1.0');
    setSummary('');
    setCategory('Arcade');
    setControls('Chuột hoặc phím mũi tên');
    setCoverTheme('slate-amber');
    setExternalUrl('');
    setFeatured(false);
    setHtmlFile(null);
    setExeFile(null);
    setCoverFile(null);
    setRemoveHtml(false);
    setRemoveExe(false);
    setFormError('');
    if (htmlInputRef.current) htmlInputRef.current.value = '';
    if (exeInputRef.current) exeInputRef.current.value = '';
    if (coverInputRef.current) coverInputRef.current.value = '';
  };

  const startEdit = (game: GameRecord) => {
    setEditingGame(game);
    setTitle(game.title);
    setVersion(game.version || '1.0');
    setSummary(game.summary);
    setCategory(game.category);
    setControls(game.controls);
    setCoverTheme(game.coverTheme || 'slate-amber');
    setExternalUrl(game.externalDownloadUrl || '');
    setFeatured(game.featured);
    setHtmlFile(null);
    setExeFile(null);
    setCoverFile(null);
    setRemoveHtml(false);
    setRemoveExe(false);
    setFormError('');
    setFormSuccess('');
    setTab('form');
  };

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = username.trim();
    if (cleanUser.length < 3 || !/^[a-zA-Z0-9_.\-@]+$/.test(cleanUser)) {
      setAuthError('Tài khoản cần 3–40 ký tự (chữ, số, ., _, -, @).');
      return;
    }
    if (passcode.trim().length < 6) {
      setAuthError('Mật khẩu cần tối thiểu 6 ký tự.');
      return;
    }
    if (passcode.trim() !== confirmPasscode.trim()) {
      setAuthError('Hai mật khẩu nhập lại chưa khớp.');
      return;
    }
    setAuthLoading(true);
    setAuthError('');
    try {
      const res = await fetch('/api/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanUser, passcode: passcode.trim() }),
      });
      const data = await safeJson(res);
      if (!res.ok) {
        setAuthError(data?.error || 'Không thể thiết lập tài khoản.');
        return;
      }
      if (!data?.token) {
        setAuthError('Phản hồi máy chủ không hợp lệ.');
        return;
      }
      onAuthenticated(data.token, data.username || cleanUser);
      setUsername('');
      setPasscode('');
      setConfirmPasscode('');
    } catch {
      setAuthError('Lỗi kết nối tới máy chủ.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = username.trim();
    if (!cleanUser || !passcode.trim()) {
      setAuthError('Vui lòng nhập đầy đủ tài khoản và mật khẩu.');
      return;
    }
    setAuthLoading(true);
    setAuthError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanUser, passcode: passcode.trim() }),
      });
      const data = await safeJson(res);
      if (!res.ok) {
        setAuthError(data?.error || 'Tài khoản hoặc mật khẩu không chính xác.');
        return;
      }
      if (!data?.token) {
        setAuthError('Phản hồi máy chủ không hợp lệ.');
        return;
      }
      onAuthenticated(data.token, data.username || cleanUser);
      setUsername('');
      setPasscode('');
    } catch {
      setAuthError('Lỗi kết nối tới máy chủ.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSubmitGame = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setFormSuccess('');

    if (!title.trim()) {
      setFormError('Vui lòng nhập tên trò chơi.');
      return;
    }

    const willHaveHtml = Boolean(htmlFile || (editingGame?.htmlFile && !removeHtml));
    const willHaveExe = Boolean(exeFile || (editingGame?.exeFile && !removeExe));
    const willHaveExternal = Boolean(externalUrl.trim());
    if (!willHaveHtml && !willHaveExe && !willHaveExternal) {
      setFormError('Hãy chọn ít nhất một tệp .html, tệp .exe hoặc dán link tải ngoài.');
      return;
    }

    const formData = new FormData();
    formData.append('title', title.trim());
    formData.append('version', version.trim() || '1.0');
    formData.append('summary', summary.trim());
    formData.append('category', category);
    formData.append('controls', controls.trim());
    formData.append('coverTheme', coverTheme);
    formData.append('featured', String(featured));
    formData.append('externalDownloadUrl', externalUrl.trim());
    if (removeHtml) formData.append('removeHtml', 'true');
    if (removeExe) formData.append('removeExe', 'true');
    if (htmlFile) formData.append('htmlFile', htmlFile);
    if (exeFile) formData.append('exeFile', exeFile);
    if (coverFile) formData.append('coverFile', coverFile);

    setSaving(true);
    try {
      const endpoint = editingGame
        ? `/api/games/${encodeURIComponent(editingGame.id)}`
        : '/api/games';
      const method = editingGame ? 'PUT' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      }).catch(() => null);

      let savedGame: GameRecord | null = null;
      if (res && res.ok) {
        const data = await safeJson(res);
        savedGame = data?.game || null;
      } else if (res && res.status === 401) {
        onLogout();
        setAuthError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
        return;
      } else if (!canCloudSync) {
        if (res?.status === 413) {
          setFormError('Tệp tải lên vượt quá giới hạn dung lượng của máy chủ (Vercel giới hạn 4.5 MB/request).');
          return;
        }
        const data = res ? await safeJson(res) : null;
        setFormError(data?.error || 'Không thể lưu trò chơi.');
        return;
      }

      let syncedToCloud = false;
      if (canCloudSync) {
        let htmlContent = htmlFile ? await htmlFile.text() : null;
        const coverDataUrl = coverFile ? await compressCoverToDataUrl(coverFile) : null;
        const nowIso = new Date().toISOString();
        const fallbackSlug = title
          .trim()
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/đ/g, 'd')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 48) || `game-${Date.now().toString(36)}`;
        const cloudRecord: GameRecord = savedGame || {
          id: editingGame?.id || `${fallbackSlug}-${Math.random().toString(36).slice(2, 8)}`,
          slug: editingGame?.slug || fallbackSlug,
          title: title.trim(),
          version: version.trim() || '1.0',
          summary: summary.trim() || 'Trò chơi mini tự phát triển.',
          category,
          controls: controls.trim() || 'Chuột hoặc bàn phím',
          coverUrl: coverDataUrl || editingGame?.coverUrl || null,
          coverTheme,
          htmlFile: htmlFile
            ? {
                fileName: `${fallbackSlug}.html`,
                originalName: htmlFile.name,
                sizeBytes: htmlFile.size,
                uploadedAt: nowIso,
              }
            : removeHtml
              ? null
              : editingGame?.htmlFile || null,
          exeFile: editingGame?.exeFile && !removeExe ? editingGame.exeFile : null,
          externalDownloadUrl: externalUrl.trim() || null,
          plays: editingGame?.plays || 0,
          downloads: editingGame?.downloads || 0,
          likes: editingGame?.likes || 0,
          featured,
          createdAt: editingGame?.createdAt || nowIso,
          updatedAt: nowIso,
          comments: editingGame?.comments || [],
        };

        // If editing an un-synced game that already has an HTML build, auto-migrate its HTML to Cloud
        if (
          !htmlContent &&
          !removeHtml &&
          cloudRecord.htmlFile &&
          (!editingGame?.htmlChunkCount || editingGame.htmlChunkCount === 0)
        ) {
          const frameRes = await fetch(
            `/api/games/${encodeURIComponent(cloudRecord.id)}/play-frame`
          ).catch(() => null);
          if (frameRes && frameRes.ok) {
            htmlContent = await frameRes.text();
          }
        }

        await saveCloudGame(cloudRecord, {
          htmlContent,
          removeHtml,
          coverDataUrl,
        });
        syncedToCloud = true;
      }

      await onGamesChanged();
      setFormSuccess(
        syncedToCloud
          ? editingGame
            ? 'Đã cập nhật & lưu lên Cloud.'
            : 'Đã đăng game & lưu lên Cloud.'
          : editingGame
            ? 'Đã cập nhật trò chơi.'
            : 'Đã đăng trò chơi mới!'
      );
      resetForm();
    } catch {
      setFormError('Lỗi khi lưu trò chơi. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (gameId: string) => {
    try {
      const target = games.find((g) => g.id === gameId);
      const res = await fetch(`/api/games/${encodeURIComponent(gameId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => null);

      if (res && res.status === 401) {
        onLogout();
        setAuthError('Phiên đăng nhập đã hết hạn.');
        return;
      }

      if (canCloudSync && target) {
        await softDeleteCloudGame(target);
      } else if (!res || !res.ok) {
        return;
      }

      setConfirmDeleteId(null);
      if (editingGame?.id === gameId) resetForm();
      await onGamesChanged();
    } catch {
      setCloudError('Không thể xóa game lúc này.');
    }
  };

  const handleSyncAllToCloud = async () => {
    if (!canCloudSync) return;
    setCloudBusy(true);
    setCloudError('');
    setCloudNotice('');
    try {
      const res = await fetch('/api/admin/export', {
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => null);
      const exported = res && res.ok ? ((await safeJson(res)) as GameBackupPayload | null) : null;
      const htmlMap: Record<string, string> = exported?.htmlFiles || {};
      let synced = 0;

      for (const game of games) {
        let htmlContent: string | null = htmlMap[game.id] || null;
        if (!htmlContent && game.htmlFile && (!game.htmlChunkCount || game.htmlChunkCount === 0)) {
          const frameRes = await fetch(
            `/api/games/${encodeURIComponent(game.id)}/play-frame`
          ).catch(() => null);
          if (frameRes && frameRes.ok) {
            htmlContent = await frameRes.text();
          }
        }
        if (!htmlContent && game.htmlChunkCount && game.htmlChunkCount > 0) {
          htmlContent = await getCloudGameHtml(game.id);
        }
        await saveCloudGame(game, { htmlContent });
        synced += 1;
      }
      await onGamesChanged();
      setCloudNotice(`Đã đồng bộ ${synced} game lên Cloud.`);
    } catch {
      setCloudError('Không thể đồng bộ lên Cloud lúc này.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleToggleFeatured = async (game: GameRecord) => {
    setCloudBusy(true);
    setCloudError('');
    setCloudNotice('');
    const nextFeatured = !game.featured;
    try {
      const formData = new FormData();
      formData.append('title', game.title);
      formData.append('version', game.version || '1.0');
      formData.append('summary', game.summary);
      formData.append('category', game.category);
      formData.append('controls', game.controls);
      formData.append('coverTheme', game.coverTheme || 'slate-amber');
      formData.append('featured', String(nextFeatured));
      formData.append('externalDownloadUrl', game.externalDownloadUrl || '');

      const res = await fetch(`/api/games/${encodeURIComponent(game.id)}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      }).catch(() => null);

      if (res && res.status === 401) {
        onLogout();
        setAuthError('Phiên đăng nhập đã hết hạn.');
        return;
      }

      if (canCloudSync) {
        let htmlContent: string | null = null;
        if (game.htmlFile && (!game.htmlChunkCount || game.htmlChunkCount === 0)) {
          const frameRes = await fetch(
            `/api/games/${encodeURIComponent(game.id)}/play-frame`
          ).catch(() => null);
          if (frameRes && frameRes.ok) {
            htmlContent = await frameRes.text();
          }
        }
        await saveCloudGame(
          {
            ...game,
            featured: nextFeatured,
            updatedAt: new Date().toISOString(),
          },
          { htmlContent }
        );
      } else if (!res || !res.ok) {
        setCloudError('Không thể cập nhật trạng thái đề xuất.');
        return;
      }

      await onGamesChanged();
      setCloudNotice(
        nextFeatured
          ? `Đã đưa "${game.title}" lên đầu mục Đề xuất.`
          : `Đã bỏ "${game.title}" khỏi Đề xuất.`
      );
    } catch {
      setCloudError('Không thể cập nhật trạng thái đề xuất.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleExportBackup = async () => {
    setCloudBusy(true);
    setCloudError('');
    setCloudNotice('');
    try {
      const res = await fetch('/api/admin/export', {
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => null);
      const exported = res && res.ok ? ((await safeJson(res)) as GameBackupPayload | null) : null;
      const htmlFiles: Record<string, string> = { ...(exported?.htmlFiles || {}) };

      for (const game of games) {
        if (!htmlFiles[game.id] && game.htmlChunkCount && game.htmlChunkCount > 0) {
          const cloudHtml = await getCloudGameHtml(game.id);
          if (cloudHtml) htmlFiles[game.id] = cloudHtml;
        }
      }

      const payload: GameBackupPayload = {
        version: 1,
        exportedAt: new Date().toISOString(),
        games,
        htmlFiles,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `office-game-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setCloudNotice(`Đã xuất bản sao lưu ${games.length} game.`);
    } catch {
      setCloudError('Không thể xuất bản sao lưu.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (importInputRef.current) importInputRef.current.value = '';
    if (!file) return;
    if (!canCloudSync) {
      setCloudError('Hãy đăng nhập Gmail quản trị để khôi phục dữ liệu lên Cloud.');
      return;
    }
    setCloudBusy(true);
    setCloudError('');
    setCloudNotice('');
    try {
      const parsed = JSON.parse(await file.text()) as Partial<GameBackupPayload>;
      if (!Array.isArray(parsed?.games)) {
        setCloudError('Tệp sao lưu không đúng định dạng.');
        return;
      }
      const htmlFiles = parsed.htmlFiles && typeof parsed.htmlFiles === 'object' ? parsed.htmlFiles : {};
      let restored = 0;
      for (const g of parsed.games) {
        if (!g || typeof g.id !== 'string' || typeof g.title !== 'string') continue;
        const htmlContent = typeof htmlFiles[g.id] === 'string' ? htmlFiles[g.id] : null;
        await saveCloudGame(g, { htmlContent });
        restored += 1;
      }
      await onGamesChanged();
      setCloudNotice(`Đã khôi phục ${restored} game lên Cloud.`);
    } catch {
      setCloudError('Không thể đọc hoặc khôi phục tệp sao lưu.');
    } finally {
      setCloudBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Quản trị Office Game by Dat"
    >
      <div className="min-h-full max-w-3xl mx-auto px-4 sm:px-6 py-8">
        <div className="bg-[#121926] border border-[#222E44] rounded-2xl overflow-hidden shadow-2xl shadow-black/60">
          {/* Header */}
          <div className="flex items-center justify-between gap-4 px-6 py-5 border-b border-[#222E44]">
            <div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#F1F5F9]">
                {!token
                  ? authStatus.configured
                    ? 'Đăng nhập quản trị'
                    : 'Tạo tài khoản quản trị'
                  : 'Đăng & quản lý game'}
              </h2>
              {token && (
                <p className="text-xs text-[#94A3B8] mt-0.5">
                  {authStatus.username
                    ? `Đang đăng nhập: ${authStatus.username}`
                    : 'Tải lên file .html hoặc .exe.'}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {token && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#CBD5E1] hover:text-white bg-[#182234] hover:bg-[#243147] rounded-lg transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Đăng xuất</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center justify-center w-9 h-9 text-[#CBD5E1] bg-[#182234] hover:bg-[#243147] rounded-lg transition-colors cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {!token ? (
            <div className="p-6 sm:p-8 max-w-md mx-auto">
              <div className="w-11 h-11 rounded-xl bg-[#172554] text-[#60A5FA] border border-[#2563EB]/30 flex items-center justify-center mb-4">
                <Lock className="w-5 h-5" />
              </div>

              {!authStatus.configured ? (
                <form onSubmit={handleSetup} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                      Tài khoản
                    </label>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      autoComplete="username"
                      maxLength={40}
                      className="w-full px-3.5 py-2.5 text-sm bg-[#0E1420] border border-[#243147] rounded-lg text-[#F1F5F9] focus:outline-none focus:border-[#3B82F6]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                      Mật khẩu
                    </label>
                    <input
                      type="password"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      autoComplete="new-password"
                      className="w-full px-3.5 py-2.5 text-sm bg-[#0E1420] border border-[#243147] rounded-lg text-[#F1F5F9] focus:outline-none focus:border-[#3B82F6]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                      Nhập lại mật khẩu
                    </label>
                    <input
                      type="password"
                      value={confirmPasscode}
                      onChange={(e) => setConfirmPasscode(e.target.value)}
                      autoComplete="new-password"
                      className="w-full px-3.5 py-2.5 text-sm bg-[#0E1420] border border-[#243147] rounded-lg text-[#F1F5F9] focus:outline-none focus:border-[#3B82F6]"
                    />
                  </div>
                  {authError && <p className="text-xs text-[#F87171]">{authError}</p>}
                  <button
                    type="submit"
                    disabled={authLoading}
                    className="w-full py-2.5 px-4 text-sm font-semibold bg-[#2563EB] hover:bg-[#3B82F6] disabled:opacity-60 text-white rounded-lg transition-colors cursor-pointer"
                  >
                    {authLoading ? 'Đang thiết lập...' : 'Tạo tài khoản & đăng nhập'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                      Tài khoản
                    </label>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      autoComplete="username"
                      maxLength={40}
                      className="w-full px-3.5 py-2.5 text-sm bg-[#0E1420] border border-[#243147] rounded-lg text-[#F1F5F9] focus:outline-none focus:border-[#3B82F6]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                      Mật khẩu
                    </label>
                    <input
                      type="password"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      autoComplete="current-password"
                      className="w-full px-3.5 py-2.5 text-sm bg-[#0E1420] border border-[#243147] rounded-lg text-[#F1F5F9] focus:outline-none focus:border-[#3B82F6]"
                    />
                  </div>
                  {authError && <p className="text-xs text-[#F87171]">{authError}</p>}
                  <button
                    type="submit"
                    disabled={authLoading}
                    className="w-full py-2.5 px-4 text-sm font-semibold bg-[#2563EB] hover:bg-[#3B82F6] disabled:opacity-60 text-white rounded-lg transition-colors cursor-pointer"
                  >
                    {authLoading ? 'Đang kiểm tra...' : 'Đăng nhập'}
                  </button>
                </form>
              )}
            </div>
          ) : (
            <div>
              {/* Tabs */}
              <div className="px-6 pt-4 border-b border-[#222E44] flex items-center gap-6">
                <button
                  type="button"
                  onClick={() => setTab('form')}
                  className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                    tab === 'form'
                      ? 'border-[#3B82F6] text-white'
                      : 'border-transparent text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {editingGame ? `Sửa: ${editingGame.title}` : 'Đăng game mới'}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('manage')}
                  className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                    tab === 'manage'
                      ? 'border-[#3B82F6] text-white'
                      : 'border-transparent text-[#94A3B8] hover:text-white'
                  }`}
                >
                  Kho game ({games.length})
                </button>
              </div>

              {tab === 'form' ? (
                <form onSubmit={handleSubmitGame} className="p-6 space-y-5">
                  {formSuccess && (
                    <div className="px-4 py-3 rounded-lg bg-[#064E3B]/50 border border-[#059669]/50 text-sm text-[#6EE7B7]">
                      {formSuccess}
                    </div>
                  )}
                  {formError && (
                    <div className="px-4 py-3 rounded-lg bg-[#3F1D24]/70 border border-[#991B1B]/60 text-sm text-[#FCA5A5]">
                      {formError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                    <div className="md:col-span-6">
                      <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                        Tên trò chơi *
                      </label>
                      <input
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        maxLength={80}
                        placeholder="Ví dụ: Đua Xe Phố"
                        className="w-full px-3.5 py-2.5 text-sm bg-[#0E1420] border border-[#243147] rounded-lg text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#3B82F6]"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                        Phiên bản
                      </label>
                      <input
                        type="text"
                        value={version}
                        onChange={(e) => setVersion(e.target.value)}
                        maxLength={24}
                        placeholder="1.0"
                        className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#0E1420] border border-[#243147] rounded-lg text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#3B82F6]"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                        Thể loại
                      </label>
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value as GameCategory)}
                        className="w-full px-3.5 py-2.5 text-sm bg-[#0E1420] border border-[#243147] rounded-lg text-[#F1F5F9] focus:outline-none focus:border-[#3B82F6]"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                      Mô tả ngắn
                    </label>
                    <textarea
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                      rows={2}
                      maxLength={320}
                      placeholder="Mô tả ngắn cách chơi hoặc điểm thú vị..."
                      className="w-full px-3.5 py-2.5 text-sm bg-[#0E1420] border border-[#243147] rounded-lg text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#3B82F6] resize-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                        Điều khiển
                      </label>
                      <input
                        type="text"
                        value={controls}
                        onChange={(e) => setControls(e.target.value)}
                        maxLength={180}
                        placeholder="WASD hoặc chuột"
                        className="w-full px-3.5 py-2.5 text-sm bg-[#0E1420] border border-[#243147] rounded-lg text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#3B82F6]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                        Link tải ngoài (tùy chọn)
                      </label>
                      <input
                        type="url"
                        value={externalUrl}
                        onChange={(e) => setExternalUrl(e.target.value)}
                        placeholder="https://..."
                        className="w-full px-3.5 py-2.5 text-sm bg-[#0E1420] border border-[#243147] rounded-lg text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#3B82F6]"
                      />
                    </div>
                  </div>

                  {/* File uploads */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#1E2A3F]">
                    <div className="p-4 rounded-xl bg-[#0E1420] border border-dashed border-[#2D3F5F]">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-medium text-[#F1F5F9]">
                          <FileCode2 className="w-4 h-4 text-[#60A5FA]" />
                          <span>File .html</span>
                        </div>
                        <span className="text-[11px] text-[#64748B]">≤ 50 MB</span>
                      </div>
                      <input
                        ref={htmlInputRef}
                        type="file"
                        accept=".html,.htm,text/html"
                        onChange={(e) => {
                          setHtmlFile(e.target.files?.[0] || null);
                          setRemoveHtml(false);
                        }}
                        className="hidden"
                      />
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => htmlInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#182234] hover:bg-[#243147] border border-[#2D3F5F] text-[#F1F5F9] rounded-lg transition-colors cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>{htmlFile ? 'Đổi file HTML' : 'Chọn file .html'}</span>
                        </button>
                        {htmlFile && (
                          <span className="text-xs text-[#60A5FA] truncate max-w-[160px]">
                            {htmlFile.name} ({formatBytes(htmlFile.size)})
                          </span>
                        )}
                        {!htmlFile && editingGame?.htmlFile && !removeHtml && (
                          <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
                            <span className="truncate max-w-[130px]">{editingGame.htmlFile.originalName}</span>
                            <button
                              type="button"
                              onClick={() => setRemoveHtml(true)}
                              className="text-[#F87171] hover:underline cursor-pointer"
                            >
                              Gỡ
                            </button>
                          </div>
                        )}
                        {removeHtml && <span className="text-xs text-[#F87171]">Sẽ gỡ khi lưu</span>}
                      </div>
                    </div>

                    <div className="p-4 rounded-xl bg-[#0E1420] border border-dashed border-[#2D3F5F]">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-medium text-[#F1F5F9]">
                          <Monitor className="w-4 h-4 text-[#94A3B8]" />
                          <span>File .exe (tải về)</span>
                        </div>
                        <span className="text-[11px] text-[#64748B]">≤ 50 MB</span>
                      </div>
                      <input
                        ref={exeInputRef}
                        type="file"
                        accept=".exe"
                        onChange={(e) => {
                          setExeFile(e.target.files?.[0] || null);
                          setRemoveExe(false);
                        }}
                        className="hidden"
                      />
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => exeInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#182234] hover:bg-[#243147] border border-[#2D3F5F] text-[#F1F5F9] rounded-lg transition-colors cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>{exeFile ? 'Đổi file EXE' : 'Chọn file .exe'}</span>
                        </button>
                        {exeFile && (
                          <span className="text-xs text-[#60A5FA] truncate max-w-[160px]">
                            {exeFile.name} ({formatBytes(exeFile.size)})
                          </span>
                        )}
                        {!exeFile && editingGame?.exeFile && !removeExe && (
                          <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
                            <span className="truncate max-w-[130px]">{editingGame.exeFile.originalName}</span>
                            <button
                              type="button"
                              onClick={() => setRemoveExe(true)}
                              className="text-[#F87171] hover:underline cursor-pointer"
                            >
                              Gỡ
                            </button>
                          </div>
                        )}
                        {removeExe && <span className="text-xs text-[#F87171]">Sẽ gỡ khi lưu</span>}
                      </div>
                    </div>
                  </div>

                  {/* Cover */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#1E2A3F]">
                    <div>
                      <label className="block text-xs font-medium text-[#CBD5E1] mb-2">
                        Ảnh bìa tùy chọn
                      </label>
                      <input
                        ref={coverInputRef}
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,image/*"
                        onChange={(e) => setCoverFile(e.target.files?.[0] || null)}
                        className="hidden"
                      />
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => coverInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#182234] hover:bg-[#243147] border border-[#2D3F5F] text-[#F1F5F9] rounded-lg transition-colors cursor-pointer"
                        >
                          <ImagePlus className="w-3.5 h-3.5" />
                          <span>{coverFile ? 'Đổi ảnh' : 'Chọn ảnh bìa'}</span>
                        </button>
                        <span className="text-xs text-[#94A3B8] truncate">
                          {coverFile ? coverFile.name : editingGame?.coverUrl ? 'Giữ ảnh hiện tại' : 'Dùng màu nền'}
                        </span>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#CBD5E1] mb-2">
                        Màu nền mặc định
                      </label>
                      <div className="flex items-center gap-2">
                        {COVER_THEMES.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setCoverTheme(item.id)}
                            title={item.label}
                            className={`w-8 h-8 rounded-lg bg-gradient-to-br ${item.gradient} border-2 transition-transform cursor-pointer ${
                              coverTheme === item.id ? 'border-[#3B82F6] scale-105' : 'border-[#2D3F5F]'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Submit */}
                  <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-[#1E2A3F]">
                    <label className="inline-flex items-center gap-2 text-sm text-[#CBD5E1] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={featured}
                        onChange={(e) => setFeatured(e.target.checked)}
                        className="w-4 h-4 accent-[#F59E0B] rounded"
                      />
                      <span>Đánh dấu game đề xuất</span>
                    </label>

                    <div className="flex items-center gap-2.5">
                      {editingGame && (
                        <button
                          type="button"
                          onClick={resetForm}
                          className="px-4 py-2 text-sm font-medium text-[#CBD5E1] hover:text-white bg-[#182234] hover:bg-[#243147] rounded-lg transition-colors cursor-pointer"
                        >
                          Hủy
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#2563EB] hover:bg-[#3B82F6] disabled:opacity-60 text-white rounded-lg transition-colors cursor-pointer"
                      >
                        <Upload className="w-4 h-4" />
                        <span>{saving ? 'Đang tải...' : editingGame ? 'Lưu thay đổi' : 'Đăng game'}</span>
                      </button>
                    </div>
                  </div>
                </form>
              ) : (
                <div className="p-6 space-y-4">
                  {/* Cloud Persistence & Backup Bar */}
                  <div className="p-3.5 rounded-xl bg-[#0E1420] border border-[#222E44] flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F1F5F9]">
                        <Cloud className="w-3.5 h-3.5 text-[#60A5FA]" />
                        <span>Lưu trữ Cloud (không mất khi push Git)</span>
                      </div>
                      <p className="text-[11px] text-[#94A3B8] mt-0.5 tabular-nums">
                        {games.filter((g) => g.inCloud).length}/{games.length} game đã lưu trên Cloud
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <input
                        ref={importInputRef}
                        type="file"
                        accept=".json,application/json"
                        onChange={handleImportBackup}
                        className="hidden"
                      />
                      {canCloudSync ? (
                        <button
                          type="button"
                          disabled={cloudBusy}
                          onClick={handleSyncAllToCloud}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#3B82F6] disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <CloudUpload className="w-3.5 h-3.5" />
                          <span>{cloudBusy ? 'Đang xử lý...' : 'Đồng bộ Cloud'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={onSignIn}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#3B82F6] text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <CloudUpload className="w-3.5 h-3.5" />
                          <span>Kết nối Gmail chủ kho</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={cloudBusy}
                        onClick={handleExportBackup}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#CBD5E1] bg-[#182234] hover:bg-[#243147] border border-[#2D3F5F] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Sao lưu</span>
                      </button>
                      <button
                        type="button"
                        disabled={cloudBusy}
                        onClick={() => importInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#CBD5E1] bg-[#182234] hover:bg-[#243147] border border-[#2D3F5F] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Khôi phục</span>
                      </button>
                    </div>
                  </div>

                  {cloudNotice && (
                    <div className="px-3.5 py-2 rounded-lg bg-[#064E3B]/50 border border-[#059669]/50 text-xs text-[#6EE7B7]">
                      {cloudNotice}
                    </div>
                  )}
                  {cloudError && (
                    <div className="px-3.5 py-2 rounded-lg bg-[#3F1D24]/70 border border-[#991B1B]/60 text-xs text-[#FCA5A5]">
                      {cloudError}
                    </div>
                  )}

                  <div className="divide-y divide-[#1E2A3F]">
                  {games.length === 0 ? (
                    <p className="text-sm text-[#94A3B8] text-center py-8">Chưa có game nào.</p>
                  ) : (
                    games.map((g) => (
                      <div key={g.id} className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center gap-4">
                        <div className="w-20 aspect-[4/3] rounded-lg overflow-hidden shrink-0 border border-[#243147]">
                          <GameCover src={g.coverUrl} alt={g.title} themeId={g.coverTheme} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs text-[#94A3B8] tabular-nums">
                            {g.category} · <span className="font-mono">v{g.version || '1.0'}</span> · Cập nhật {formatShortDate(g.updatedAt || g.createdAt)}
                            {g.featured && (
                              <>
                                {' '}· <span className="text-[#F59E0B] font-medium">Đề xuất</span>
                              </>
                            )}
                            {g.inCloud && (
                              <>
                                {' '}· <span className="text-[#60A5FA]">Cloud</span>
                              </>
                            )}
                          </div>
                          <h4 className="font-display text-sm font-semibold text-[#F1F5F9] truncate mt-0.5">
                            {g.title}
                          </h4>
                          <div className="text-xs text-[#64748B] tabular-nums">
                            {formatNumber(g.plays)} lượt chơi · {formatNumber(g.likes)} thích
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={cloudBusy}
                            onClick={() => handleToggleFeatured(g)}
                            title={g.featured ? 'Bỏ đề xuất' : 'Đưa lên đề xuất'}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                              g.featured
                                ? 'text-[#0B0F17] bg-[#F59E0B] hover:bg-[#FBBF24]'
                                : 'text-[#F59E0B] bg-[#182234] hover:bg-[#243147]'
                            }`}
                          >
                            <Star className={`w-3.5 h-3.5 ${g.featured ? 'fill-current' : ''}`} />
                            <span className="hidden sm:inline">{g.featured ? 'Đã đề xuất' : 'Đề xuất'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onPreviewGame(g);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#CBD5E1] bg-[#182234] hover:bg-[#243147] rounded-lg transition-colors cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>Mở</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => startEdit(g)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#CBD5E1] bg-[#182234] hover:bg-[#243147] rounded-lg transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Sửa</span>
                          </button>
                          {confirmDeleteId === g.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDelete(g.id)}
                                className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#EF4444] rounded-lg cursor-pointer"
                              >
                                Xóa
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2.5 py-1.5 text-xs text-[#CBD5E1] bg-[#182234] rounded-lg cursor-pointer"
                              >
                                Hủy
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(g.id)}
                              className="inline-flex items-center justify-center w-8 h-8 text-[#94A3B8] hover:text-[#F87171] bg-[#182234] hover:bg-[#3F1D24] rounded-lg transition-colors cursor-pointer"
                              aria-label={`Xóa ${g.title}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
