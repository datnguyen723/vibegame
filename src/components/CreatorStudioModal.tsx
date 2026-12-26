import { useRef, useState } from 'react';
import {
  FileCode2,
  ImagePlus,
  Lock,
  LogOut,
  Monitor,
  Pencil,
  Play,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AuthStatusResponse, GameCategory, GameRecord } from '../types';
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

interface CreatorStudioModalProps {
  authStatus: AuthStatusResponse;
  token: string;
  games: GameRecord[];
  onClose: () => void;
  onAuthenticated: (token: string, username?: string) => void;
  onLogout: () => void;
  onGamesChanged: () => Promise<void>;
  onPreviewGame: (game: GameRecord) => void;
}

export function CreatorStudioModal({
  authStatus,
  token,
  games,
  onClose,
  onAuthenticated,
  onLogout,
  onGamesChanged,
  onPreviewGame,
}: CreatorStudioModalProps) {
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

  const htmlInputRef = useRef<HTMLInputElement | null>(null);
  const exeInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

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
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data?.error || 'Không thể thiết lập tài khoản.');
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
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data?.error || 'Tài khoản hoặc mật khẩu không chính xác.');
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
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          onLogout();
          setAuthError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
          return;
        }
        setFormError(data?.error || 'Không thể lưu trò chơi.');
        return;
      }

      await onGamesChanged();
      setFormSuccess(editingGame ? 'Đã cập nhật trò chơi.' : 'Đã đăng trò chơi mới lên vibegame!');
      resetForm();
    } catch {
      setFormError('Lỗi kết nối khi tải tệp lên.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (gameId: string) => {
    try {
      const res = await fetch(`/api/games/${encodeURIComponent(gameId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onLogout();
        setAuthError('Phiên đăng nhập đã hết hạn.');
        return;
      }
      if (!res.ok) return;
      setConfirmDeleteId(null);
      if (editingGame?.id === gameId) resetForm();
      await onGamesChanged();
    } catch {
      // Ignore error
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/45 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Quản trị vibegame"
    >
      <div className="min-h-full max-w-3xl mx-auto px-4 sm:px-6 py-8">
        <div className="bg-white border border-[#E5E7EB] rounded-2xl overflow-hidden shadow-xl shadow-slate-900/5">
          {/* Header */}
          <div className="flex items-center justify-between gap-4 px-6 py-5 border-b border-[#E5E7EB]">
            <div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#111827]">
                {!token
                  ? authStatus.configured
                    ? 'Đăng nhập quản trị'
                    : 'Tạo tài khoản quản trị'
                  : 'Đăng & quản lý game'}
              </h2>
              <p className="text-xs text-[#6B7280] mt-0.5">
                {!token
                  ? 'Nhập tài khoản và mật khẩu quản trị.'
                  : authStatus.username
                    ? `Đang đăng nhập: ${authStatus.username}`
                    : 'Tải lên file .html hoặc .exe.'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {token && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#374151] hover:text-[#111827] bg-[#F3F4F6] hover:bg-[#E5E7EB] rounded-lg transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Đăng xuất</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center justify-center w-9 h-9 text-[#374151] bg-[#F3F4F6] hover:bg-[#E5E7EB] rounded-lg transition-colors cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {!token ? (
            <div className="p-6 sm:p-8 max-w-md mx-auto">
              <div className="w-11 h-11 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center mb-4">
                <Lock className="w-5 h-5" />
              </div>

              {!authStatus.configured ? (
                <form onSubmit={handleSetup} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1.5">
                      Tài khoản
                    </label>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      autoComplete="username"
                      maxLength={40}
                      placeholder="Ví dụ: datbodoi"
                      className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#E5E7EB] rounded-lg text-[#111827] focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1.5">
                      Mật khẩu
                    </label>
                    <input
                      type="password"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      autoComplete="new-password"
                      placeholder="Ít nhất 6 ký tự"
                      className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#E5E7EB] rounded-lg text-[#111827] focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1.5">
                      Nhập lại mật khẩu
                    </label>
                    <input
                      type="password"
                      value={confirmPasscode}
                      onChange={(e) => setConfirmPasscode(e.target.value)}
                      autoComplete="new-password"
                      placeholder="Xác nhận mật khẩu"
                      className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#E5E7EB] rounded-lg text-[#111827] focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  {authError && <p className="text-xs text-[#DC2626]">{authError}</p>}
                  <button
                    type="submit"
                    disabled={authLoading}
                    className="w-full py-2.5 px-4 text-sm font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-lg transition-colors cursor-pointer"
                  >
                    {authLoading ? 'Đang thiết lập...' : 'Tạo tài khoản & đăng nhập'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleLogin} className="space-y-4">
                  {!authStatus.hasUsername && (
                    <p className="text-xs text-[#4B5563] leading-relaxed">
                      Nhập tên tài khoản muốn đặt kèm mật khẩu hiện tại để lưu cho các lần sau.
                    </p>
                  )}
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1.5">
                      Tài khoản
                    </label>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      autoComplete="username"
                      maxLength={40}
                      placeholder="Nhập tài khoản"
                      className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#E5E7EB] rounded-lg text-[#111827] focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1.5">
                      Mật khẩu
                    </label>
                    <input
                      type="password"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      autoComplete="current-password"
                      placeholder="Nhập mật khẩu"
                      className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#E5E7EB] rounded-lg text-[#111827] focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  {authError && <p className="text-xs text-[#DC2626]">{authError}</p>}
                  <button
                    type="submit"
                    disabled={authLoading}
                    className="w-full py-2.5 px-4 text-sm font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-lg transition-colors cursor-pointer"
                  >
                    {authLoading ? 'Đang kiểm tra...' : 'Đăng nhập'}
                  </button>
                </form>
              )}
            </div>
          ) : (
            <div>
              {/* Tabs */}
              <div className="px-6 pt-4 border-b border-[#E5E7EB] flex items-center gap-6">
                <button
                  type="button"
                  onClick={() => setTab('form')}
                  className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                    tab === 'form'
                      ? 'border-[#2563EB] text-[#111827]'
                      : 'border-transparent text-[#6B7280] hover:text-[#111827]'
                  }`}
                >
                  {editingGame ? `Sửa: ${editingGame.title}` : 'Đăng game mới'}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('manage')}
                  className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                    tab === 'manage'
                      ? 'border-[#2563EB] text-[#111827]'
                      : 'border-transparent text-[#6B7280] hover:text-[#111827]'
                  }`}
                >
                  Kho game ({games.length})
                </button>
              </div>

              {tab === 'form' ? (
                <form onSubmit={handleSubmitGame} className="p-6 space-y-5">
                  {formSuccess && (
                    <div className="px-4 py-3 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-sm text-[#065F46]">
                      {formSuccess}
                    </div>
                  )}
                  {formError && (
                    <div className="px-4 py-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#991B1B]">
                      {formError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                    <div className="md:col-span-6">
                      <label className="block text-xs font-medium text-[#374151] mb-1.5">
                        Tên trò chơi *
                      </label>
                      <input
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        maxLength={80}
                        placeholder="Ví dụ: Đua Xe Phố"
                        className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#E5E7EB] rounded-lg text-[#111827] focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <label className="block text-xs font-medium text-[#374151] mb-1.5">
                        Phiên bản
                      </label>
                      <input
                        type="text"
                        value={version}
                        onChange={(e) => setVersion(e.target.value)}
                        maxLength={24}
                        placeholder="1.0"
                        className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#F8FAFC] border border-[#E5E7EB] rounded-lg text-[#111827] focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <label className="block text-xs font-medium text-[#374151] mb-1.5">
                        Thể loại
                      </label>
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value as GameCategory)}
                        className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#E5E7EB] rounded-lg text-[#111827] focus:outline-none focus:border-[#2563EB]"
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
                    <label className="block text-xs font-medium text-[#374151] mb-1.5">
                      Mô tả ngắn
                    </label>
                    <textarea
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                      rows={2}
                      maxLength={320}
                      placeholder="Mô tả ngắn cách chơi hoặc điểm thú vị..."
                      className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#E5E7EB] rounded-lg text-[#111827] focus:outline-none focus:border-[#2563EB] resize-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#374151] mb-1.5">
                        Điều khiển
                      </label>
                      <input
                        type="text"
                        value={controls}
                        onChange={(e) => setControls(e.target.value)}
                        maxLength={180}
                        placeholder="WASD hoặc chuột"
                        className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#E5E7EB] rounded-lg text-[#111827] focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#374151] mb-1.5">
                        Link tải ngoài (tùy chọn)
                      </label>
                      <input
                        type="url"
                        value={externalUrl}
                        onChange={(e) => setExternalUrl(e.target.value)}
                        placeholder="https://..."
                        className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#E5E7EB] rounded-lg text-[#111827] focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                  </div>

                  {/* File uploads */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#F1F5F9]">
                    <div className="p-4 rounded-xl bg-[#F8FAFC] border border-dashed border-[#CBD5E1]">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-medium text-[#111827]">
                          <FileCode2 className="w-4 h-4 text-[#2563EB]" />
                          <span>File .html</span>
                        </div>
                        <span className="text-[11px] text-[#6B7280]">≤ 50 MB</span>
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
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white hover:bg-[#F3F4F6] border border-[#D1D5DB] text-[#111827] rounded-lg transition-colors cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>{htmlFile ? 'Đổi file HTML' : 'Chọn file .html'}</span>
                        </button>
                        {htmlFile && (
                          <span className="text-xs text-[#2563EB] truncate max-w-[160px]">
                            {htmlFile.name} ({formatBytes(htmlFile.size)})
                          </span>
                        )}
                        {!htmlFile && editingGame?.htmlFile && !removeHtml && (
                          <div className="flex items-center gap-2 text-xs text-[#4B5563]">
                            <span className="truncate max-w-[130px]">{editingGame.htmlFile.originalName}</span>
                            <button
                              type="button"
                              onClick={() => setRemoveHtml(true)}
                              className="text-[#DC2626] hover:underline cursor-pointer"
                            >
                              Gỡ
                            </button>
                          </div>
                        )}
                        {removeHtml && <span className="text-xs text-[#DC2626]">Sẽ gỡ khi lưu</span>}
                      </div>
                    </div>

                    <div className="p-4 rounded-xl bg-[#F8FAFC] border border-dashed border-[#CBD5E1]">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-medium text-[#111827]">
                          <Monitor className="w-4 h-4 text-[#4B5563]" />
                          <span>File .exe (tải về)</span>
                        </div>
                        <span className="text-[11px] text-[#6B7280]">≤ 50 MB</span>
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
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white hover:bg-[#F3F4F6] border border-[#D1D5DB] text-[#111827] rounded-lg transition-colors cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>{exeFile ? 'Đổi file EXE' : 'Chọn file .exe'}</span>
                        </button>
                        {exeFile && (
                          <span className="text-xs text-[#2563EB] truncate max-w-[160px]">
                            {exeFile.name} ({formatBytes(exeFile.size)})
                          </span>
                        )}
                        {!exeFile && editingGame?.exeFile && !removeExe && (
                          <div className="flex items-center gap-2 text-xs text-[#4B5563]">
                            <span className="truncate max-w-[130px]">{editingGame.exeFile.originalName}</span>
                            <button
                              type="button"
                              onClick={() => setRemoveExe(true)}
                              className="text-[#DC2626] hover:underline cursor-pointer"
                            >
                              Gỡ
                            </button>
                          </div>
                        )}
                        {removeExe && <span className="text-xs text-[#DC2626]">Sẽ gỡ khi lưu</span>}
                      </div>
                    </div>
                  </div>

                  {/* Cover */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#F1F5F9]">
                    <div>
                      <label className="block text-xs font-medium text-[#374151] mb-2">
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
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#F8FAFC] hover:bg-[#F3F4F6] border border-[#E5E7EB] text-[#111827] rounded-lg transition-colors cursor-pointer"
                        >
                          <ImagePlus className="w-3.5 h-3.5" />
                          <span>{coverFile ? 'Đổi ảnh' : 'Chọn ảnh bìa'}</span>
                        </button>
                        <span className="text-xs text-[#6B7280] truncate">
                          {coverFile ? coverFile.name : editingGame?.coverUrl ? 'Giữ ảnh hiện tại' : 'Dùng màu nền'}
                        </span>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#374151] mb-2">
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
                              coverTheme === item.id ? 'border-[#2563EB] scale-105' : 'border-[#E5E7EB]'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Submit */}
                  <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-[#F1F5F9]">
                    <label className="inline-flex items-center gap-2 text-sm text-[#374151] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={featured}
                        onChange={(e) => setFeatured(e.target.checked)}
                        className="w-4 h-4 accent-[#2563EB] rounded"
                      />
                      <span>Thêm vào mục Game đề xuất</span>
                    </label>

                    <div className="flex items-center gap-2.5">
                      {editingGame && (
                        <button
                          type="button"
                          onClick={resetForm}
                          className="px-4 py-2 text-sm font-medium text-[#374151] hover:text-[#111827] bg-[#F3F4F6] rounded-lg transition-colors cursor-pointer"
                        >
                          Hủy
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-lg transition-colors cursor-pointer"
                      >
                        <Upload className="w-4 h-4" />
                        <span>{saving ? 'Đang tải...' : editingGame ? 'Lưu thay đổi' : 'Đăng game'}</span>
                      </button>
                    </div>
                  </div>
                </form>
              ) : (
                <div className="p-6 divide-y divide-[#F1F5F9]">
                  {games.length === 0 ? (
                    <p className="text-sm text-[#6B7280] text-center py-8">Chưa có game nào.</p>
                  ) : (
                    games.map((g) => (
                      <div key={g.id} className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center gap-4">
                        <div className="w-20 aspect-[4/3] rounded-lg overflow-hidden shrink-0 border border-[#E5E7EB]">
                          <GameCover src={g.coverUrl} alt={g.title} themeId={g.coverTheme} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs text-[#6B7280] tabular-nums">
                            {g.category} · <span className="font-mono">v{g.version || '1.0'}</span> · Cập nhật {formatShortDate(g.updatedAt || g.createdAt)}
                            {g.featured && (
                              <>
                                {' '}· <span className="text-[#2563EB] font-medium">Đề xuất</span>
                              </>
                            )}
                          </div>
                          <h4 className="font-display text-sm font-semibold text-[#111827] truncate mt-0.5">
                            {g.title}
                          </h4>
                          <div className="text-xs text-[#6B7280] tabular-nums">
                            {formatNumber(g.plays)} lượt chơi · {formatNumber(g.likes)} thích
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onPreviewGame(g);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#374151] bg-[#F3F4F6] hover:bg-[#E5E7EB] rounded-lg transition-colors cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>Mở</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => startEdit(g)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#374151] bg-[#F3F4F6] hover:bg-[#E5E7EB] rounded-lg transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Sửa</span>
                          </button>
                          {confirmDeleteId === g.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDelete(g.id)}
                                className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer"
                              >
                                Xóa
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2.5 py-1.5 text-xs text-[#374151] bg-[#F3F4F6] rounded-lg cursor-pointer"
                              >
                                Hủy
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(g.id)}
                              className="inline-flex items-center justify-center w-8 h-8 text-[#6B7280] hover:text-[#DC2626] bg-[#F3F4F6] hover:bg-[#FEF2F2] rounded-lg transition-colors cursor-pointer"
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
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
