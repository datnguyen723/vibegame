import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Download, Heart, LogOut, Play, Search } from 'lucide-react';
import type { AuthStatusResponse, GameCategory, GameComment, GameRecord } from './types';
import { auth, signInWithGoogle, signOutPlayer } from './firebase';
import { formatNumber, formatShortDate } from './utils/format';
import { GameCover } from './components/GameCover';
import { GamePlayerModal } from './components/GamePlayerModal';
import { CreatorStudioModal } from './components/CreatorStudioModal';
import { ProgressModal } from './components/ProgressModal';

const LIKES_STORAGE_KEY = 'vibegame_likes_v1';

type PlatformFilter = 'all' | 'web' | 'pc';

function loadLikedIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(LIKES_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed) : new Set();
  } catch {
    return new Set();
  }
}

export default function App() {
  const [games, setGames] = useState<GameRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'recommended' | GameCategory>('all');
  const [query, setQuery] = useState('');

  const [activeGameId, setActiveGameId] = useState<string | null>(null);
  const [studioOpen, setStudioOpen] = useState(false);
  const [progressOpen, setProgressOpen] = useState(false);

  const [likedIds, setLikedIds] = useState<Set<string>>(() => loadLikedIds());

  // Google player account (Firebase Auth)
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [googleError, setGoogleError] = useState('');

  // Creator admin token held ONLY in React memory
  const [authToken, setAuthToken] = useState('');
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse>({
    configured: false,
    hasUsername: false,
    usesEnvPasscode: false,
    authenticated: false,
  });

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (current) => {
      setUser(current);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const fetchGames = useCallback(async () => {
    try {
      setLoadError('');
      const res = await fetch('/api/games');
      if (!res.ok) throw new Error('failed');
      const data = await res.json();
      setGames(Array.isArray(data?.games) ? data.games : []);
    } catch {
      setLoadError('Không thể tải danh sách game.');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchAuthStatus = useCallback(async (token: string) => {
    try {
      const res = await fetch('/api/auth/status', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) return;
      const data: AuthStatusResponse = await res.json();
      setAuthStatus(data);
      if (token && !data.authenticated) {
        setAuthToken('');
      }
    } catch {
      // Ignore passive status check
    }
  }, []);

  useEffect(() => {
    fetchGames();
    fetchAuthStatus('');
  }, [fetchGames, fetchAuthStatus]);

  useEffect(() => {
    if (loading || games.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const sharedId = params.get('game');
    if (sharedId && games.some((g) => g.id === sharedId)) {
      setActiveGameId(sharedId);
    }
  }, [loading, games]);

  const handleGoogleSignIn = useCallback(async () => {
    setGoogleError('');
    try {
      await signInWithGoogle();
    } catch {
      setGoogleError('Không thể đăng nhập Google lúc này.');
    }
  }, []);

  const handleGoogleSignOut = useCallback(async () => {
    try {
      await signOutPlayer();
      setProgressOpen(false);
    } catch {
      // Ignore sign out error
    }
  }, []);

  const activeGame = useMemo(
    () => games.find((g) => g.id === activeGameId) || null,
    [games, activeGameId]
  );

  const categories = useMemo(() => {
    const present = new Set<GameCategory>();
    games.forEach((g) => present.add(g.category));
    return Array.from(present);
  }, [games]);

  const filteredGames = useMemo(() => {
    const q = query.trim().toLowerCase();
    return games.filter((g) => {
      if (platformFilter === 'web' && !g.htmlFile) return false;
      if (platformFilter === 'pc' && !g.exeFile && !g.externalDownloadUrl) return false;
      if (categoryFilter === 'recommended' && !g.featured) return false;
      if (categoryFilter !== 'all' && categoryFilter !== 'recommended' && g.category !== categoryFilter) return false;
      if (q) {
        const hay = `${g.title} ${g.summary} ${g.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [games, platformFilter, categoryFilter, query]);

  const handlePlayCounted = useCallback((gameId: string, plays: number) => {
    setGames((prev) => prev.map((g) => (g.id === gameId ? { ...g, plays } : g)));
  }, []);

  const handleDownloadTriggered = useCallback((gameId: string) => {
    setGames((prev) =>
      prev.map((g) => (g.id === gameId ? { ...g, downloads: (g.downloads || 0) + 1 } : g))
    );
  }, []);

  const handleToggleLike = useCallback(
    async (gameId: string) => {
      const currentlyLiked = likedIds.has(gameId);
      const nextSet = new Set(likedIds);
      if (currentlyLiked) nextSet.delete(gameId);
      else nextSet.add(gameId);
      setLikedIds(nextSet);
      try {
        window.localStorage.setItem(LIKES_STORAGE_KEY, JSON.stringify(Array.from(nextSet)));
      } catch {
        // Ignore storage error
      }

      try {
        const res = await fetch(`/api/games/${encodeURIComponent(gameId)}/like`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: currentlyLiked ? 'unlike' : 'like' }),
        });
        if (res.ok) {
          const data = await res.json();
          if (typeof data?.likes === 'number') {
            setGames((prev) => prev.map((g) => (g.id === gameId ? { ...g, likes: data.likes } : g)));
          }
        }
      } catch {
        // Ignore failure
      }
    },
    [likedIds]
  );

  const handleCommentAdded = useCallback((gameId: string, comment: GameComment) => {
    setGames((prev) =>
      prev.map((g) => (g.id === gameId ? { ...g, comments: [comment, ...g.comments] } : g))
    );
  }, []);

  const openStudio = () => {
    fetchAuthStatus(authToken);
    setStudioOpen(true);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#111827] flex flex-col">
      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#E5E7EB]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-xl font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0"
          >
            Vibegame by Dat
          </a>

          <nav className="hidden sm:flex items-center gap-7 text-sm font-medium text-[#4B5563]">
            <button
              type="button"
              onClick={() => setPlatformFilter('all')}
              className={`hover:text-[#111827] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                platformFilter === 'all' ? 'text-[#111827]' : ''
              }`}
            >
              Kho game
            </button>
            {user && (
              <button
                type="button"
                onClick={() => setProgressOpen(true)}
                className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Tiến trình
              </button>
            )}
            <button
              type="button"
              onClick={openStudio}
              className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Quản trị
            </button>
          </nav>

          <div className="shrink-0">
            {!authReady ? (
              <div className="w-28 h-9 rounded-lg bg-[#F1F5F9] animate-pulse" />
            ) : user ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setProgressOpen(true)}
                  className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#F3F4F6] transition-colors cursor-pointer"
                  title="Xem tiến trình đã lưu"
                >
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'Tài khoản'}
                      referrerPolicy="no-referrer"
                      className="w-6 h-6 rounded-full object-cover"
                    />
                  ) : (
                    <span className="w-6 h-6 rounded-full bg-[#2563EB] text-white text-xs font-semibold flex items-center justify-center">
                      {(user.displayName || user.email || 'U').slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="hidden md:inline text-xs font-medium text-[#111827] max-w-[120px] truncate">
                    {user.displayName || user.email?.split('@')[0]}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleGoogleSignOut}
                  className="inline-flex items-center justify-center w-8 h-8 text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-lg transition-colors cursor-pointer"
                  aria-label="Đăng xuất"
                  title="Đăng xuất"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleGoogleSignIn}
                className="px-4 py-2 text-xs sm:text-sm font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Đăng nhập Gmail
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {googleError && (
          <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-4">
            <p className="text-xs text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3.5 py-2">
              {googleError}
            </p>
          </div>
        )}

        {/* Compact Header & Filter Row */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 pb-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <h1
              className="font-display font-bold tracking-tight text-[#111827] leading-tight"
              style={{ fontSize: 'clamp(1.65rem, 3vw, 2.25rem)' }}
            >
              Chơi mini game trực tuyến
            </h1>

            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center p-1 bg-[#F1F5F9] rounded-lg">
                {(
                  [
                    { id: 'all', label: 'Tất cả' },
                    { id: 'web', label: 'HTML' },
                    { id: 'pc', label: 'EXE' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPlatformFilter(item.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      platformFilter === item.id
                        ? 'bg-white text-[#111827] shadow-sm'
                        : 'text-[#64748B] hover:text-[#111827]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Tìm game..."
                  className="w-44 sm:w-52 pl-9 pr-3 py-2 text-xs bg-white border border-[#E5E7EB] rounded-lg text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Game List + Category & Recommended Filter Bar */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-16">
          <div className="flex flex-wrap items-center gap-2 mb-6 pb-4 border-b border-[#E5E7EB]">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                categoryFilter === 'all'
                  ? 'bg-[#111827] text-white'
                  : 'bg-white text-[#4B5563] border border-[#E5E7EB] hover:text-[#111827] hover:border-[#CBD5E1]'
              }`}
            >
              Tất cả thể loại
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter('recommended')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                categoryFilter === 'recommended'
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-white text-[#2563EB] border border-[#BFDBFE] hover:bg-[#EFF6FF]'
              }`}
            >
              Đề xuất
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  categoryFilter === cat
                    ? 'bg-[#111827] text-white'
                    : 'bg-white text-[#4B5563] border border-[#E5E7EB] hover:text-[#111827] hover:border-[#CBD5E1]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="bg-white border border-[#E5E7EB] rounded-2xl divide-y divide-[#F1F5F9] overflow-hidden">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="p-3 sm:px-4 sm:py-3 flex items-center gap-3.5 animate-pulse">
                  <div className="w-16 sm:w-20 aspect-[4/3] rounded-lg bg-[#F1F5F9] shrink-0" />
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="h-3 w-36 bg-[#F1F5F9] rounded" />
                    <div className="h-4 w-48 bg-[#F1F5F9] rounded" />
                    <div className="h-3 w-64 max-w-full bg-[#F1F5F9] rounded" />
                  </div>
                  <div className="h-8 w-20 bg-[#F1F5F9] rounded-lg shrink-0" />
                </div>
              ))}
            </div>
          ) : loadError ? (
            <div className="py-14 text-center rounded-2xl border border-[#E5E7EB] bg-white">
              <p className="text-sm text-[#DC2626]">{loadError}</p>
              <button
                type="button"
                onClick={fetchGames}
                className="mt-4 px-4 py-2 text-xs font-semibold bg-[#2563EB] text-white rounded-lg cursor-pointer"
              >
                Thử lại
              </button>
            </div>
          ) : filteredGames.length === 0 ? (
            <div className="py-14 px-6 text-center rounded-2xl border border-[#E5E7EB] bg-white">
              <p className="text-sm font-medium text-[#111827]">Không có game phù hợp.</p>
              <div className="mt-4 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setPlatformFilter('all');
                    setCategoryFilter('all');
                    setQuery('');
                  }}
                  className="px-4 py-2 text-xs font-medium text-[#374151] bg-[#F3F4F6] hover:bg-[#E5E7EB] rounded-lg cursor-pointer"
                >
                  Xem tất cả
                </button>
                <button
                  type="button"
                  onClick={openStudio}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg cursor-pointer"
                >
                  Đăng game
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-white border border-[#E5E7EB] rounded-2xl divide-y divide-[#F1F5F9] overflow-hidden">
              {filteredGames.map((game) => {
                const liked = likedIds.has(game.id);

                return (
                  <article
                    key={game.id}
                    className="group p-3 sm:px-4 sm:py-3 flex items-center gap-3.5 hover:bg-[#F8FAFC] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => setActiveGameId(game.id)}
                      className="relative w-16 sm:w-20 aspect-[4/3] rounded-lg overflow-hidden bg-[#F1F5F9] shrink-0 cursor-pointer"
                      aria-label={`Mở ${game.title}`}
                    >
                      <GameCover
                        src={game.coverUrl}
                        alt={game.title}
                        themeId={game.coverTheme}
                        className="transition-transform duration-200 ease-out group-hover:scale-[1.04]"
                      />
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0 text-[11px] text-[#6B7280]">
                        <span>{game.category}</span>
                        {game.featured && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#2563EB] font-medium">Đề xuất</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">v{game.version || '1.0'}</span>
                        <span aria-hidden="true" className="hidden sm:inline">·</span>
                        <span className="hidden sm:inline tabular-nums">
                          {formatShortDate(game.updatedAt || game.createdAt)}
                        </span>
                      </div>

                      <h2 className="font-display text-sm sm:text-base font-bold text-[#111827] leading-snug truncate mt-0.5">
                        <button
                          type="button"
                          onClick={() => setActiveGameId(game.id)}
                          className="text-left hover:text-[#2563EB] transition-colors cursor-pointer truncate max-w-full"
                        >
                          {game.title}
                        </button>
                      </h2>

                      <p className="text-xs text-[#64748B] truncate mt-0.5">
                        {game.summary}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleLike(game.id)}
                        className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                          liked ? 'text-[#2563EB]' : 'text-[#6B7280] hover:text-[#111827]'
                        }`}
                        aria-label={`Thích ${game.title}`}
                      >
                        <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-current' : ''}`} />
                        <span className="tabular-nums">{formatNumber(game.likes)}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveGameId(game.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {game.htmlFile ? (
                          <>
                            <Play className="w-3 h-3 fill-current" />
                            <span>Chơi</span>
                          </>
                        ) : (
                          <>
                            <Download className="w-3 h-3" />
                            <span>Tải .exe</span>
                          </>
                        )}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <footer className="border-t border-[#E5E7EB] bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4 text-xs text-[#6B7280]">
          <span>Phát triển và quản lý bởi datbodoi</span>
          <div className="flex items-center gap-5">
            {user && (
              <button
                type="button"
                onClick={() => setProgressOpen(true)}
                className="hover:text-[#111827] transition-colors cursor-pointer"
              >
                Tiến trình của tôi
              </button>
            )}
            <button
              type="button"
              onClick={openStudio}
              className="hover:text-[#111827] transition-colors cursor-pointer"
            >
              Quản trị
            </button>
          </div>
        </div>
      </footer>

      {activeGame && (
        <GamePlayerModal
          game={activeGame}
          liked={likedIds.has(activeGame.id)}
          user={user}
          onSignIn={handleGoogleSignIn}
          onClose={() => {
            setActiveGameId(null);
            if (window.location.search.includes('game=')) {
              window.history.replaceState({}, '', window.location.pathname);
            }
          }}
          onPlayCounted={handlePlayCounted}
          onToggleLike={handleToggleLike}
          onCommentAdded={handleCommentAdded}
          onDownloadTriggered={handleDownloadTriggered}
        />
      )}

      {progressOpen && user && (
        <ProgressModal
          user={user}
          onClose={() => setProgressOpen(false)}
          onOpenGame={(gameId) => {
            if (games.some((g) => g.id === gameId)) {
              setActiveGameId(gameId);
            }
          }}
        />
      )}

      {studioOpen && (
        <CreatorStudioModal
          authStatus={authStatus}
          token={authToken}
          games={games}
          onClose={() => setStudioOpen(false)}
          onAuthenticated={(newToken, username) => {
            setAuthToken(newToken);
            setAuthStatus((prev) => ({
              ...prev,
              configured: true,
              hasUsername: true,
              authenticated: true,
              username,
            }));
          }}
          onLogout={() => {
            setAuthToken('');
            setAuthStatus((prev) => ({ ...prev, authenticated: false }));
          }}
          onGamesChanged={fetchGames}
          onPreviewGame={(game) => setActiveGameId(game.id)}
        />
      )}
    </div>
  );
}
