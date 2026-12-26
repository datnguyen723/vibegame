import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Heart,
  Maximize2,
  Minimize2,
  Monitor,
  RotateCcw,
  Save,
  Send,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { GameComment, GameRecord } from '../types';
import {
  getGameProgress,
  saveGameProgress,
  type UserProgressRecord,
} from '../firebase';
import { formatBytes, formatNumber, formatShortDate, isSafeHttpUrl } from '../utils/format';
import { GameCover } from './GameCover';

interface GamePlayerModalProps {
  game: GameRecord;
  liked: boolean;
  user: User | null;
  onSignIn: () => Promise<void>;
  onClose: () => void;
  onPlayCounted: (gameId: string, plays: number) => void;
  onToggleLike: (gameId: string) => void;
  onCommentAdded: (gameId: string, comment: GameComment) => void;
  onDownloadTriggered: (gameId: string) => void;
}

export function GamePlayerModal({
  game,
  liked,
  user,
  onSignIn,
  onClose,
  onPlayCounted,
  onToggleLike,
  onCommentAdded,
  onDownloadTriggered,
}: GamePlayerModalProps) {
  const [frameKey, setFrameKey] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [author, setAuthor] = useState(user?.displayName || '');
  const [commentText, setCommentText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [commentError, setCommentError] = useState('');

  // Cloud progress state for signed-in Gmail account
  const [progress, setProgress] = useState<UserProgressRecord | null>(null);
  const [scoreInput, setScoreInput] = useState('0');
  const [levelInput, setLevelInput] = useState('1');
  const [noteInput, setNoteInput] = useState('');
  const [savingProgress, setSavingProgress] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');

  const stageRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const countedRef = useRef<string | null>(null);
  const cloudPlayLoggedRef = useRef<string | null>(null);
  const progressRef = useRef<UserProgressRecord | null>(null);
  progressRef.current = progress;

  useEffect(() => {
    if (user?.displayName && !author) {
      setAuthor(user.displayName);
    }
  }, [user?.displayName, author]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  useEffect(() => {
    if (!game.htmlFile) return;
    if (countedRef.current === game.id) return;
    countedRef.current = game.id;

    fetch(`/api/games/${encodeURIComponent(game.id)}/play`, { method: 'POST' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.plays === 'number') {
          onPlayCounted(game.id, data.plays);
        }
      })
      .catch(() => {
        // Ignore passive counter failure
      });
  }, [game.id, game.htmlFile, onPlayCounted]);

  // Load saved progress from Firestore when signed in
  useEffect(() => {
    if (!user) {
      setProgress(null);
      return;
    }
    let active = true;
    getGameProgress(user.uid, game.id)
      .then((data) => {
        if (!active) return;
        if (data) {
          setProgress(data);
          setScoreInput(String(data.highScore ?? 0));
          setLevelInput(String(data.level ?? 1));
          setNoteInput(data.note || '');
        }
        if (cloudPlayLoggedRef.current !== `${user.uid}:${game.id}`) {
          cloudPlayLoggedRef.current = `${user.uid}:${game.id}`;
          saveGameProgress(user, game.id, game.title, { incrementPlay: true })
            .then((updated) => {
              if (active && updated) {
                setProgress(updated);
                setScoreInput(String(updated.highScore ?? 0));
                setLevelInput(String(updated.level ?? 1));
              }
            })
            .catch(() => {
              // Ignore silent log error
            });
        }
      })
      .catch(() => {
        // Ignore read error
      });

    return () => {
      active = false;
    };
  }, [user, game.id, game.title]);

  // Secure postMessage bridge for HTML games to auto-save & load progress
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'vibegame:load') {
        const cur = progressRef.current;
        iframeRef.current.contentWindow?.postMessage(
          {
            type: 'vibegame:state',
            highScore: cur?.highScore ?? 0,
            level: cur?.level ?? 1,
            checkpoint: cur?.checkpoint ?? '',
            signedIn: Boolean(user),
          },
          '*'
        );
        return;
      }

      if (data.type === 'vibegame:save' && user) {
        const score = typeof data.score === 'number' ? data.score : undefined;
        const level = typeof data.level === 'number' ? data.level : undefined;
        const checkpoint = typeof data.checkpoint === 'string' ? data.checkpoint : undefined;
        saveGameProgress(user, game.id, game.title, { score, level, checkpoint })
          .then((updated) => {
            if (updated) {
              setProgress(updated);
              setScoreInput(String(updated.highScore ?? 0));
              setLevelInput(String(updated.level ?? 1));
              setSavedNotice('Đã lưu');
              setTimeout(() => setSavedNotice(''), 2000);
            }
          })
          .catch(() => {
            // Ignore transient sync error
          });
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [user, game.id, game.title]);

  const handleManualSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingProgress(true);
    setSavedNotice('');
    try {
      const parsedScore = Math.max(0, Number(scoreInput) || 0);
      const parsedLevel = Math.max(0, Number(levelInput) || 0);
      const updated = await saveGameProgress(user, game.id, game.title, {
        score: parsedScore,
        level: parsedLevel,
        note: noteInput.trim().slice(0, 200),
        replaceScore: true,
      });
      if (updated) {
        setProgress(updated);
        setSavedNotice('Đã lưu tiến trình');
        setTimeout(() => setSavedNotice(''), 2200);
      }
    } catch {
      setSavedNotice('Lưu thất bại');
    } finally {
      setSavingProgress(false);
    }
  };

  const handleFullscreen = async () => {
    if (!stageRef.current) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (stageRef.current.requestFullscreen) {
        await stageRef.current.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen restriction
    }
  };

  const handleCopyShare = async () => {
    const url = `${window.location.origin}${window.location.pathname}?game=${encodeURIComponent(game.id)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedAuthor = author.trim();
    const trimmedContent = commentText.trim();
    if (!trimmedAuthor || !trimmedContent) {
      setCommentError('Vui lòng nhập tên và bình luận.');
      return;
    }
    setSubmitting(true);
    setCommentError('');
    try {
      const res = await fetch(`/api/games/${encodeURIComponent(game.id)}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ author: trimmedAuthor, content: trimmedContent }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCommentError(data?.error || 'Không thể gửi bình luận.');
        return;
      }
      if (data?.comment) {
        onCommentAdded(game.id, data.comment);
        setCommentText('');
      }
    } catch {
      setCommentError('Lỗi kết nối.');
    } finally {
      setSubmitting(false);
    }
  };

  const safeExternalUrl = isSafeHttpUrl(game.externalDownloadUrl) ? game.externalDownloadUrl : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/45 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={game.title}
    >
      <div className="min-h-full max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
        <div className="bg-white border border-[#E5E7EB] rounded-2xl overflow-hidden shadow-xl shadow-slate-900/5">
          {/* Header */}
          <div className="flex items-center justify-between gap-4 px-5 sm:px-6 py-4 border-b border-[#E5E7EB]">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#6B7280]">
                <span>{game.category}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">v{game.version || '1.0'}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Cập nhật {formatShortDate(game.updatedAt || game.createdAt)}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{formatNumber(game.plays)} lượt chơi</span>
              </div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#111827] truncate mt-0.5">
                {game.title}
              </h2>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {game.htmlFile && (
                <>
                  <button
                    type="button"
                    onClick={() => setFrameKey((k) => k + 1)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#374151] bg-[#F3F4F6] hover:bg-[#E5E7EB] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    title="Tải lại game"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Tải lại</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleFullscreen}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#374151] bg-[#F3F4F6] hover:bg-[#E5E7EB] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    title="Toàn màn hình"
                  >
                    {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                    <span className="hidden sm:inline">{isFullscreen ? 'Thu gọn' : 'Toàn màn hình'}</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center justify-center w-9 h-9 text-[#374151] bg-[#F3F4F6] hover:bg-[#E5E7EB] rounded-lg transition-colors shrink-0 cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Game Stage */}
          <div ref={stageRef} className="w-full bg-[#0F172A]">
            {game.htmlFile ? (
              <div className="relative w-full aspect-[16/10] sm:aspect-[16/9] min-h-[360px] max-h-[70vh] bg-[#0B0D10]">
                <iframe
                  ref={iframeRef}
                  key={frameKey}
                  src={`/api/games/${encodeURIComponent(game.id)}/play-frame`}
                  title={game.title}
                  sandbox="allow-scripts allow-pointer-lock allow-forms"
                  allow="autoplay; fullscreen"
                  className="w-full h-full border-0 block bg-[#0B0D10]"
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-12 items-stretch bg-[#F8FAFC] border-b border-[#E5E7EB]">
                <div className="md:col-span-5 aspect-[4/3] md:aspect-auto md:min-h-[260px] overflow-hidden">
                  <GameCover src={game.coverUrl} alt={game.title} themeId={game.coverTheme} />
                </div>
                <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-center">
                  <h3 className="font-display text-xl font-bold text-[#111827]">
                    Bản tải về (.exe)
                  </h3>
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    {game.exeFile && (
                      <a
                        href={`/api/games/${encodeURIComponent(game.id)}/download/exe`}
                        onClick={() => onDownloadTriggered(game.id)}
                        className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap"
                      >
                        <Download className="w-4 h-4" />
                        <span>Tải .exe ({formatBytes(game.exeFile.sizeBytes)})</span>
                      </a>
                    )}
                    {safeExternalUrl && (
                      <a
                        href={safeExternalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#111827] bg-white hover:bg-[#F3F4F6] border border-[#D1D5DB] rounded-lg transition-colors whitespace-nowrap"
                      >
                        <ExternalLink className="w-4 h-4" />
                        <span>Link tải ngoài</span>
                      </a>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Gmail Progress Sync Bar */}
          <div className="px-5 sm:px-6 py-3.5 bg-[#F8FAFC] border-b border-[#E5E7EB]">
            {user ? (
              <form
                onSubmit={handleManualSave}
                className="flex flex-wrap items-center gap-2.5 text-xs"
              >
                <span className="font-medium text-[#374151] shrink-0">Tiến trình:</span>
                <label className="inline-flex items-center gap-1.5 text-[#6B7280]">
                  <span>Điểm</span>
                  <input
                    type="number"
                    min={0}
                    max={1000000000}
                    value={scoreInput}
                    onChange={(e) => setScoreInput(e.target.value)}
                    className="w-20 px-2 py-1 text-xs bg-white border border-[#E5E7EB] rounded-md text-[#111827] tabular-nums focus:outline-none focus:border-[#2563EB]"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 text-[#6B7280]">
                  <span>Màn</span>
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    value={levelInput}
                    onChange={(e) => setLevelInput(e.target.value)}
                    className="w-16 px-2 py-1 text-xs bg-white border border-[#E5E7EB] rounded-md text-[#111827] tabular-nums focus:outline-none focus:border-[#2563EB]"
                  />
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Ghi chú..."
                  className="flex-1 min-w-[120px] px-2.5 py-1 text-xs bg-white border border-[#E5E7EB] rounded-md text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#2563EB]"
                />
                <button
                  type="submit"
                  disabled={savingProgress}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white rounded-md cursor-pointer whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingProgress ? 'Đang lưu...' : 'Lưu'}</span>
                </button>
                {savedNotice && (
                  <span className="text-xs text-[#2563EB] font-medium">{savedNotice}</span>
                )}
              </form>
            ) : (
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="text-[#4B5563]">
                  Đăng nhập Gmail để lưu điểm cao và tiến trình game.
                </span>
                <button
                  type="button"
                  onClick={onSignIn}
                  className="px-3 py-1.5 text-xs font-semibold bg-white hover:bg-[#F3F4F6] text-[#111827] border border-[#D1D5DB] rounded-md whitespace-nowrap cursor-pointer"
                >
                  Đăng nhập Google
                </button>
              </div>
            )}
          </div>

          {/* Info & Comments */}
          <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7 space-y-5">
              <div>
                <p className="text-sm text-[#374151] leading-relaxed">{game.summary}</p>
                <div className="mt-4 pt-4 border-t border-[#F1F5F9] grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  <div>
                    <span className="block text-xs text-[#6B7280] mb-0.5">Điều khiển</span>
                    <span className="text-[#111827]">{game.controls}</span>
                  </div>
                  <div>
                    <span className="block text-xs text-[#6B7280] mb-0.5">Phiên bản & cập nhật</span>
                    <span className="text-[#111827] tabular-nums">
                      <span className="font-mono">v{game.version || '1.0'}</span> · {formatShortDate(game.updatedAt || game.createdAt)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onToggleLike(game.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    liked
                      ? 'bg-[#EFF6FF] text-[#2563EB] border-[#BFDBFE]'
                      : 'bg-white text-[#374151] border-[#E5E7EB] hover:bg-[#F9FAFB]'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-current' : ''}`} />
                  <span>{liked ? 'Đã thích' : 'Thích'}</span>
                  <span className="tabular-nums opacity-80">{formatNumber(game.likes)}</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyShare}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#374151] bg-white hover:bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#2563EB]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Đã sao chép' : 'Chia sẻ'}</span>
                </button>

                {game.htmlFile && (
                  <a
                    href={`/api/games/${encodeURIComponent(game.id)}/download/html`}
                    onClick={() => onDownloadTriggered(game.id)}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#374151] bg-white hover:bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Tải .html ({formatBytes(game.htmlFile.sizeBytes)})</span>
                  </a>
                )}

                {game.htmlFile && game.exeFile && (
                  <a
                    href={`/api/games/${encodeURIComponent(game.id)}/download/exe`}
                    onClick={() => onDownloadTriggered(game.id)}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    <span>Tải .exe ({formatBytes(game.exeFile.sizeBytes)})</span>
                  </a>
                )}

                {game.htmlFile && safeExternalUrl && (
                  <a
                    href={safeExternalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#374151] bg-white hover:bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg transition-colors whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Link ngoài</span>
                  </a>
                )}
              </div>
            </div>

            {/* Comments */}
            <div className="lg:col-span-5 border-t lg:border-t-0 lg:border-l border-[#F1F5F9] pt-5 lg:pt-0 lg:pl-6">
              <h3 className="text-sm font-semibold text-[#111827] mb-3">
                Bình luận ({game.comments.length})
              </h3>
              <form onSubmit={handleSubmitComment} className="space-y-2">
                <input
                  type="text"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  maxLength={40}
                  placeholder="Tên của bạn"
                  className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-[#E5E7EB] rounded-lg text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#2563EB]"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    maxLength={400}
                    placeholder="Viết cảm nhận..."
                    className="flex-1 min-w-0 px-3 py-2 text-sm bg-[#F8FAFC] border border-[#E5E7EB] rounded-lg text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#2563EB]"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center justify-center px-3.5 py-2 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white rounded-lg transition-colors shrink-0 cursor-pointer"
                    aria-label="Gửi bình luận"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
                {commentError && <p className="text-xs text-[#DC2626]">{commentError}</p>}
              </form>

              <div className="mt-4 space-y-3 max-h-[200px] overflow-y-auto pr-1">
                {game.comments.length === 0 ? (
                  <p className="text-xs text-[#6B7280] py-2">Chưa có bình luận nào.</p>
                ) : (
                  game.comments.map((c) => (
                    <div key={c.id} className="pb-2.5 border-b border-[#F1F5F9] last:border-b-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-[#111827]">{c.author}</span>
                        <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                        <span className="text-[#6B7280] tabular-nums">{formatShortDate(c.createdAt)}</span>
                      </div>
                      <p className="text-sm text-[#374151] mt-0.5 leading-relaxed break-words">{c.content}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
