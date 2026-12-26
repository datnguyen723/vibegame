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
  addCloudComment,
  getCloudGameHtml,
  getGameProgress,
  listCloudComments,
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
  const [cloudHtml, setCloudHtml] = useState<string | null>(null);
  const [loadingCloudHtml, setLoadingCloudHtml] = useState(false);
  const [cloudComments, setCloudComments] = useState<GameComment[]>([]);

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
  const isFullscreenRef = useRef(false);
  isFullscreenRef.current = isFullscreen;

  useEffect(() => {
    if (user?.displayName && !author) {
      setAuthor(user.displayName);
    }
  }, [user?.displayName, author]);

  useEffect(() => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (doc.fullscreenElement || doc.webkitFullscreenElement) return;
        if (isFullscreenRef.current) {
          setIsFullscreen(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleFsChange = () => {
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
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

  // Load cloud HTML build if available in Firestore (survives Git pushes & Vercel cold starts)
  useEffect(() => {
    setCloudHtml(null);
    if (!game.htmlChunkCount || game.htmlChunkCount <= 0) {
      setLoadingCloudHtml(false);
      return;
    }
    let active = true;
    setLoadingCloudHtml(true);
    getCloudGameHtml(game.id)
      .then((html) => {
        if (!active) return;
        setCloudHtml(html);
      })
      .finally(() => {
        if (active) setLoadingCloudHtml(false);
      });
    return () => {
      active = false;
    };
  }, [game.id, game.htmlChunkCount]);

  // Load persistent comments from Firestore and merge with server comments
  useEffect(() => {
    let active = true;
    setCloudComments([]);
    listCloudComments(game.id)
      .then((rows) => {
        if (active) setCloudComments(rows);
      })
      .catch(() => {
        // Ignore read failure
      });
    return () => {
      active = false;
    };
  }, [game.id]);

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
    const el = stageRef.current as (HTMLDivElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    }) | null;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const nativeFsEl = doc.fullscreenElement || doc.webkitFullscreenElement;

    if (isFullscreen) {
      if (nativeFsEl) {
        try {
          if (doc.exitFullscreen) await doc.exitFullscreen();
          else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
        } catch {
          // Fall through to reset CSS fullscreen state
        }
      }
      setIsFullscreen(false);
      return;
    }

    if (!el) {
      setIsFullscreen(true);
      return;
    }

    try {
      if (el.requestFullscreen) {
        await el.requestFullscreen();
        setIsFullscreen(true);
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
        setIsFullscreen(true);
      } else {
        setIsFullscreen(true);
      }
    } catch {
      // Fallback to full-viewport CSS fullscreen when native API is blocked
      setIsFullscreen(true);
    }
  };

  const handleReload = () => {
    setFrameKey((k) => k + 1);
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
      let savedComment: GameComment | null = null;
      if (user && user.emailVerified && game.inCloud) {
        savedComment = await addCloudComment(user, game.id, trimmedAuthor, trimmedContent);
      }

      const res = await fetch(`/api/games/${encodeURIComponent(game.id)}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ author: trimmedAuthor, content: trimmedContent }),
      }).catch(() => null);

      if (res && res.ok) {
        const data = await res.json();
        if (data?.comment) {
          onCommentAdded(game.id, data.comment);
          if (savedComment) {
            setCloudComments((prev) => [savedComment!, ...prev]);
          }
          setCommentText('');
          return;
        }
      }

      if (savedComment) {
        setCloudComments((prev) => [savedComment!, ...prev]);
        setCommentText('');
        return;
      }

      if (res && !res.ok) {
        const data = await res.json().catch(() => null);
        setCommentError(data?.error || 'Không thể gửi bình luận.');
        return;
      }
      setCommentError('Không thể gửi bình luận.');
    } catch {
      setCommentError('Lỗi kết nối.');
    } finally {
      setSubmitting(false);
    }
  };

  const mergedComments = (() => {
    const map = new Map<string, GameComment>();
    for (const c of game.comments) map.set(c.id, c);
    for (const c of cloudComments) {
      const dup = Array.from(map.values()).some(
        (existing) =>
          existing.author === c.author &&
          existing.content === c.content &&
          Math.abs(new Date(existing.createdAt).getTime() - new Date(c.createdAt).getTime()) < 15_000
      );
      if (!dup) map.set(c.id, c);
    }
    return Array.from(map.values()).sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );
  })();

  const handleDownloadHtml = () => {
    onDownloadTriggered(game.id);
    if (!cloudHtml) return;
    const blob = new Blob([cloudHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = game.htmlFile?.originalName || `${game.slug || game.id}.html`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const safeExternalUrl = isSafeHttpUrl(game.externalDownloadUrl) ? game.externalDownloadUrl : null;

  return (
    <div
      className={`fixed inset-0 z-50 bg-black/75 backdrop-blur-sm ${
        isFullscreen && game.htmlFile ? 'overflow-hidden' : 'overflow-y-auto'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label={game.title}
    >
      <div className="min-h-full max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
        <div className="bg-[#121926] border border-[#222E44] rounded-2xl overflow-hidden shadow-2xl shadow-black/60">
          {/* Header */}
          <div className="flex items-center justify-between gap-4 px-5 sm:px-6 py-4 border-b border-[#222E44]">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#94A3B8]">
                <span>{game.category}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[#CBD5E1]">v{game.version || '1.0'}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Cập nhật {formatShortDate(game.updatedAt || game.createdAt)}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{formatNumber(game.plays)} lượt chơi</span>
              </div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#F1F5F9] truncate mt-0.5">
                {game.title}
              </h2>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {game.htmlFile && (
                <>
                  <button
                    type="button"
                    onClick={handleReload}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#CBD5E1] bg-[#182234] hover:bg-[#243147] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    title="Tải lại game"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Tải lại</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleFullscreen}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#CBD5E1] bg-[#182234] hover:bg-[#243147] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
                className="inline-flex items-center justify-center w-9 h-9 text-[#CBD5E1] bg-[#182234] hover:bg-[#243147] rounded-lg transition-colors shrink-0 cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Game Stage */}
          <div
            ref={stageRef}
            className={
              isFullscreen && game.htmlFile
                ? 'fixed inset-0 z-[60] w-screen h-[100dvh] flex flex-col bg-[#0B0D10]'
                : 'w-full bg-[#0B0D10]'
            }
          >
            {game.htmlFile ? (
              <>
                {isFullscreen && (
                  <div className="h-11 px-3 sm:px-4 flex items-center justify-between gap-3 bg-[#0B0F17] border-b border-white/10 shrink-0">
                    <span className="text-xs sm:text-sm font-semibold text-white truncate">
                      {game.title}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleReload}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white/90 bg-white/10 hover:bg-white/20 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        title="Tải lại game"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Tải lại</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleFullscreen}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white/90 bg-white/10 hover:bg-white/20 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        title="Thu gọn"
                      >
                        <Minimize2 className="w-3.5 h-3.5" />
                        <span>Thu gọn</span>
                      </button>
                    </div>
                  </div>
                )}
                <div
                  className={
                    isFullscreen
                      ? 'relative w-full flex-1 min-h-0 bg-[#0B0D10]'
                      : 'relative w-full h-[62dvh] sm:h-auto sm:aspect-[16/9] min-h-[360px] max-h-[72dvh] bg-[#0B0D10]'
                  }
                >
                  {loadingCloudHtml && !cloudHtml ? (
                    <div className="w-full h-full flex items-center justify-center bg-[#0B0D10] text-xs text-[#94A3B8]">
                      Đang tải game...
                    </div>
                  ) : cloudHtml ? (
                    <iframe
                      ref={iframeRef}
                      key={`cloud-${frameKey}`}
                      srcDoc={cloudHtml}
                      title={game.title}
                      sandbox="allow-scripts allow-pointer-lock allow-forms"
                      allow="autoplay; fullscreen"
                      className="w-full h-full border-0 block bg-[#0B0D10]"
                    />
                  ) : (
                    <iframe
                      ref={iframeRef}
                      key={frameKey}
                      src={`/api/games/${encodeURIComponent(game.id)}/play-frame${frameKey > 0 ? `?r=${frameKey}` : ''}`}
                      title={game.title}
                      sandbox="allow-scripts allow-pointer-lock allow-forms"
                      allow="autoplay; fullscreen"
                      className="w-full h-full border-0 block bg-[#0B0D10]"
                    />
                  )}
                </div>
              </>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-12 items-stretch bg-[#0E1420] border-b border-[#222E44]">
                <div className="md:col-span-5 aspect-[4/3] md:aspect-auto md:min-h-[260px] overflow-hidden">
                  <GameCover src={game.coverUrl} alt={game.title} themeId={game.coverTheme} />
                </div>
                <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-center">
                  <h3 className="font-display text-xl font-bold text-[#F1F5F9]">
                    Bản tải về (.exe)
                  </h3>
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    {game.exeFile && (
                      <a
                        href={`/api/games/${encodeURIComponent(game.id)}/download/exe`}
                        onClick={() => onDownloadTriggered(game.id)}
                        className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#3B82F6] rounded-lg transition-colors whitespace-nowrap"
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
                        className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#F1F5F9] bg-[#182234] hover:bg-[#243147] border border-[#2D3F5F] rounded-lg transition-colors whitespace-nowrap"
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
          <div className="px-5 sm:px-6 py-3.5 bg-[#0E1420] border-b border-[#222E44]">
            {user ? (
              <form
                onSubmit={handleManualSave}
                className="flex flex-wrap items-center gap-2.5 text-xs"
              >
                <span className="font-medium text-[#CBD5E1] shrink-0">Tiến trình:</span>
                <label className="inline-flex items-center gap-1.5 text-[#94A3B8]">
                  <span>Điểm</span>
                  <input
                    type="number"
                    min={0}
                    max={1000000000}
                    value={scoreInput}
                    onChange={(e) => setScoreInput(e.target.value)}
                    className="w-20 px-2 py-1 text-xs bg-[#121926] border border-[#243147] rounded-md text-[#F1F5F9] tabular-nums focus:outline-none focus:border-[#3B82F6]"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 text-[#94A3B8]">
                  <span>Màn</span>
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    value={levelInput}
                    onChange={(e) => setLevelInput(e.target.value)}
                    className="w-16 px-2 py-1 text-xs bg-[#121926] border border-[#243147] rounded-md text-[#F1F5F9] tabular-nums focus:outline-none focus:border-[#3B82F6]"
                  />
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Ghi chú..."
                  className="flex-1 min-w-[120px] px-2.5 py-1 text-xs bg-[#121926] border border-[#243147] rounded-md text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#3B82F6]"
                />
                <button
                  type="submit"
                  disabled={savingProgress}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#3B82F6] disabled:opacity-50 text-white rounded-md cursor-pointer whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingProgress ? 'Đang lưu...' : 'Lưu'}</span>
                </button>
                {savedNotice && (
                  <span className="text-xs text-[#60A5FA] font-medium">{savedNotice}</span>
                )}
              </form>
            ) : (
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="text-[#94A3B8]">
                  Đăng nhập Gmail để lưu điểm cao và tiến trình game.
                </span>
                <button
                  type="button"
                  onClick={onSignIn}
                  className="px-3 py-1.5 text-xs font-semibold bg-[#182234] hover:bg-[#243147] text-[#F1F5F9] border border-[#2D3F5F] rounded-md whitespace-nowrap cursor-pointer"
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
                <p className="text-sm text-[#CBD5E1] leading-relaxed">{game.summary}</p>
                <div className="mt-4 pt-4 border-t border-[#1E2A3F] grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  <div>
                    <span className="block text-xs text-[#64748B] mb-0.5">Điều khiển</span>
                    <span className="text-[#F1F5F9]">{game.controls}</span>
                  </div>
                  <div>
                    <span className="block text-xs text-[#64748B] mb-0.5">Phiên bản & cập nhật</span>
                    <span className="text-[#F1F5F9] tabular-nums">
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
                      ? 'bg-[#172554] text-[#60A5FA] border-[#2563EB]/60'
                      : 'bg-[#182234] text-[#CBD5E1] border-[#243147] hover:bg-[#243147]'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-current' : ''}`} />
                  <span>{liked ? 'Đã thích' : 'Thích'}</span>
                  <span className="tabular-nums opacity-80">{formatNumber(game.likes)}</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyShare}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#CBD5E1] bg-[#182234] hover:bg-[#243147] border border-[#243147] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#60A5FA]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Đã sao chép' : 'Chia sẻ'}</span>
                </button>

                {game.htmlFile && (
                  cloudHtml ? (
                    <button
                      type="button"
                      onClick={handleDownloadHtml}
                      className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#CBD5E1] bg-[#182234] hover:bg-[#243147] border border-[#243147] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Tải .html ({formatBytes(game.htmlFile.sizeBytes)})</span>
                    </button>
                  ) : (
                    <a
                      href={`/api/games/${encodeURIComponent(game.id)}/download/html`}
                      onClick={() => onDownloadTriggered(game.id)}
                      className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#CBD5E1] bg-[#182234] hover:bg-[#243147] border border-[#243147] rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Tải .html ({formatBytes(game.htmlFile.sizeBytes)})</span>
                    </a>
                  )
                )}

                {game.htmlFile && game.exeFile && (
                  <a
                    href={`/api/games/${encodeURIComponent(game.id)}/download/exe`}
                    onClick={() => onDownloadTriggered(game.id)}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#3B82F6] rounded-lg transition-colors whitespace-nowrap"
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
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#CBD5E1] bg-[#182234] hover:bg-[#243147] border border-[#243147] rounded-lg transition-colors whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Link ngoài</span>
                  </a>
                )}
              </div>
            </div>

            {/* Comments */}
            <div className="lg:col-span-5 border-t lg:border-t-0 lg:border-l border-[#1E2A3F] pt-5 lg:pt-0 lg:pl-6">
              <h3 className="text-sm font-semibold text-[#F1F5F9] mb-3">
                Bình luận ({mergedComments.length})
              </h3>
              <form onSubmit={handleSubmitComment} className="space-y-2">
                <input
                  type="text"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  maxLength={40}
                  placeholder="Tên của bạn"
                  className="w-full px-3 py-2 text-sm bg-[#0E1420] border border-[#222E44] rounded-lg text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#3B82F6]"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    maxLength={400}
                    placeholder="Viết cảm nhận..."
                    className="flex-1 min-w-0 px-3 py-2 text-sm bg-[#0E1420] border border-[#222E44] rounded-lg text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#3B82F6]"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center justify-center px-3.5 py-2 bg-[#2563EB] hover:bg-[#3B82F6] disabled:opacity-50 text-white rounded-lg transition-colors shrink-0 cursor-pointer"
                    aria-label="Gửi bình luận"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
                {commentError && <p className="text-xs text-[#F87171]">{commentError}</p>}
              </form>

              <div className="mt-4 space-y-3 max-h-[200px] overflow-y-auto pr-1">
                {mergedComments.length === 0 ? (
                  <p className="text-xs text-[#64748B] py-2">Chưa có bình luận nào.</p>
                ) : (
                  mergedComments.map((c) => (
                    <div key={c.id} className="pb-2.5 border-b border-[#1E2A3F] last:border-b-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-[#F1F5F9]">{c.author}</span>
                        <span aria-hidden="true" className="text-[#334563]">·</span>
                        <span className="text-[#64748B] tabular-nums">{formatShortDate(c.createdAt)}</span>
                      </div>
                      <p className="text-sm text-[#CBD5E1] mt-0.5 leading-relaxed break-words">{c.content}</p>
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
