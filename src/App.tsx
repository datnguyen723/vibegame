import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Download,
  Heart,
  LayoutGrid,
  List,
  LogOut,
  Play,
  Search,
  Shuffle,
  X,
} from 'lucide-react';
import type { AuthStatusResponse, GameCategory, GameComment, GameRecord } from './types';
import { auth, listCloudGames, signInWithGoogle, signOutPlayer } from './firebase';
import { formatNumber, formatShortDate } from './utils/format';
import { GameCover } from './components/GameCover';
import { GamePlayerModal } from './components/GamePlayerModal';
import { CreatorStudioModal } from './components/CreatorStudioModal';
import { ProgressModal } from './components/ProgressModal';

const LIKES_STORAGE_KEY = 'vibegame_likes_v1';
const VIEW_MODE_KEY = 'vibegame_view_v1';
const BANNER_IMAGE = '/src/assets/images/hero_indie_arcade_1798250634093.jpg';

type PlatformFilter = 'all' | 'web' | 'pc';
type SortMode = 'newest' | 'plays' | 'likes';
type ViewMode = 'list' | 'grid';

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

function loadViewMode(): ViewMode {
  try {
    const raw = window.localStorage.getItem(VIEW_MODE_KEY);
    return raw === 'grid' ? 'grid' : 'list';
  } catch {
    return 'list';
  }
}

function formatPlatformLabel(game: GameRecord): string {
  const hasWeb = Boolean(game.htmlFile);
  const hasPc = Boolean(game.exeFile || game.externalDownloadUrl);
  if (hasWeb && hasPc) return 'Web · PC';
  if (hasWeb) return 'HTML';
  return 'EXE';
}

export default function App() {
  const [games, setGames] = useState<GameRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'recommended' | GameCategory>('recommended');
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [viewMode, setViewMode] = useState<ViewMode>(() => loadViewMode());
  const [query, setQuery] = useState('');
  const [bannerFailed, setBannerFailed] = useState(false);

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

  const handleSetViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    try {
      window.localStorage.setItem(VIEW_MODE_KEY, mode);
    } catch {
      // Ignore storage error
    }
  };

  const fetchGames = useCallback(async () => {
    try {
      setLoadError('');
      const [serverRes, cloudData] = await Promise.all([
        fetch('/api/games')
          .then(async (res) => (res.ok ? res.json() : null))
          .catch(() => null),
        listCloudGames().catch(() => ({ active: [] as GameRecord[], deletedIds: new Set<string>() })),
      ]);

      const serverGames: GameRecord[] = Array.isArray(serverRes?.games) ? serverRes.games : [];
      if (!serverRes && cloudData.active.length === 0) {
        throw new Error('failed');
      }

      const merged = new Map<string, GameRecord>();
      for (const g of serverGames) {
        if (cloudData.deletedIds.has(g.id)) continue;
        merged.set(g.id, { ...g, inCloud: false });
      }
      for (const cg of cloudData.active) {
        const local = merged.get(cg.id);
        if (!local) {
          merged.set(cg.id, cg);
          continue;
        }
        const cloudNewer = (cg.updatedAt || cg.createdAt || '') >= (local.updatedAt || local.createdAt || '');
        const base = cloudNewer ? cg : local;
        merged.set(cg.id, {
          ...base,
          coverUrl: base.coverUrl || local.coverUrl || cg.coverUrl || null,
          htmlFile: base.htmlFile || null,
          exeFile: base.exeFile || local.exeFile || cg.exeFile || null,
          externalDownloadUrl: base.externalDownloadUrl || null,
          plays: Math.max(local.plays || 0, cg.plays || 0),
          downloads: Math.max(local.downloads || 0, cg.downloads || 0),
          likes: Math.max(local.likes || 0, cg.likes || 0),
          comments: local.comments || [],
          htmlChunkCount: cg.htmlChunkCount || 0,
          inCloud: true,
        });
      }

      const combined = Array.from(merged.values()).sort((a, b) => {
        if (a.featured !== b.featured) return a.featured ? -1 : 1;
        const aTime = a.updatedAt || a.createdAt || '';
        const bTime = b.updatedAt || b.createdAt || '';
        return bTime.localeCompare(aTime);
      });

      setGames(combined);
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

  const categoryCounts = useMemo(() => {
    const map = new Map<GameCategory, number>();
    games.forEach((g) => map.set(g.category, (map.get(g.category) || 0) + 1));
    return map;
  }, [games]);

  const categories = useMemo(() => Array.from(categoryCounts.keys()), [categoryCounts]);

  const stats = useMemo(() => {
    let totalPlays = 0;
    let totalLikes = 0;
    let recommended = 0;
    let webCount = 0;
    let pcCount = 0;
    for (const g of games) {
      totalPlays += g.plays || 0;
      totalLikes += g.likes || 0;
      if (g.featured) recommended += 1;
      if (g.htmlFile) webCount += 1;
      if (g.exeFile || g.externalDownloadUrl) pcCount += 1;
    }
    return { totalPlays, totalLikes, recommended, webCount, pcCount };
  }, [games]);

  const filteredGames = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = games.filter((g) => {
      if (platformFilter === 'web' && !g.htmlFile) return false;
      if (platformFilter === 'pc' && !g.exeFile && !g.externalDownloadUrl) return false;
      if (categoryFilter === 'recommended' && !g.featured) return false;
      if (categoryFilter !== 'all' && categoryFilter !== 'recommended' && g.category !== categoryFilter) {
        return false;
      }
      if (q) {
        const hay = `${g.title} ${g.summary} ${g.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (a.featured !== b.featured) return a.featured ? -1 : 1;
      if (sortMode === 'plays') return (b.plays || 0) - (a.plays || 0);
      if (sortMode === 'likes') return (b.likes || 0) - (a.likes || 0);
      const aTime = a.updatedAt || a.createdAt || '';
      const bTime = b.updatedAt || b.createdAt || '';
      return bTime.localeCompare(aTime);
    });
  }, [games, platformFilter, categoryFilter, query, sortMode]);

  const handlePlayRandom = () => {
    const pool = games.filter((g) => g.htmlFile);
    const source = pool.length > 0 ? pool : games;
    if (source.length === 0) return;
    const pick = source[Math.floor(Math.random() * source.length)];
    setActiveGameId(pick.id);
  };

  const resetFilters = () => {
    setPlatformFilter('all');
    setCategoryFilter('all');
    setQuery('');
    setSortMode('newest');
  };

  const hasActiveFilter =
    platformFilter !== 'all' || categoryFilter !== 'all' || query.trim().length > 0;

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
    <div className="min-h-screen text-[#F1F5F9] flex flex-col">
      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-[#0B0F17]/88 backdrop-blur-md border-b border-white/[0.08]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Office Game by Dat
          </a>

          <nav className="hidden sm:flex items-center gap-7 text-sm font-medium text-[#94A3B8]">
            <button
              type="button"
              onClick={resetFilters}
              className="py-1 text-white hover:text-[#60A5FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Kho game
            </button>
            {user && (
              <button
                type="button"
                onClick={() => setProgressOpen(true)}
                className="py-1 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Tiến trình
              </button>
            )}
            <button
              type="button"
              onClick={openStudio}
              className="py-1 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Quản trị
            </button>
          </nav>

          <div className="shrink-0">
            {!authReady ? (
              <div className="w-28 h-9 rounded-lg bg-[#182234] animate-pulse" />
            ) : user ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setProgressOpen(true)}
                  className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#182234] transition-colors cursor-pointer"
                  title="Xem tiến trình đã lưu"
                >
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'Tài khoản'}
                      referrerPolicy="no-referrer"
                      className="w-6 h-6 rounded-full object-cover ring-1 ring-white/15"
                    />
                  ) : (
                    <span className="w-6 h-6 rounded-full bg-[#2563EB] text-white text-xs font-semibold flex items-center justify-center">
                      {(user.displayName || user.email || 'U').slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="hidden md:inline text-xs font-medium text-[#F1F5F9] max-w-[120px] truncate">
                    {user.displayName || user.email?.split('@')[0]}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleGoogleSignOut}
                  className="inline-flex items-center justify-center w-8 h-8 text-[#94A3B8] hover:text-white hover:bg-[#182234] rounded-lg transition-colors cursor-pointer"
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
                className="px-4 py-2 text-xs sm:text-sm font-semibold bg-[#2563EB] hover:bg-[#3B82F6] text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
            <p className="text-xs text-[#FCA5A5] bg-[#3F1D24]/80 border border-[#7F1D1D] rounded-lg px-3.5 py-2">
              {googleError}
            </p>
          </div>
        )}

        {/* Storefront Banner */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-6">
          <div className="relative rounded-2xl overflow-hidden bg-[#121926] border border-[#222E44] min-h-[186px] sm:min-h-[224px] flex items-center shadow-2xl shadow-black/40">
            {!bannerFailed && (
              <img
                src={BANNER_IMAGE}
                alt="Kho game Office Game by Dat"
                referrerPolicy="no-referrer"
                onError={() => setBannerFailed(true)}
                className="absolute inset-0 w-full h-full object-cover object-center"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-r from-[#0B0F17]/95 via-[#0B0F17]/75 to-[#0B0F17]/25" />

            <div className="relative z-10 w-full px-6 sm:px-10 py-7 flex flex-col sm:flex-row sm:items-end justify-between gap-5">
              <div className="max-w-xl">
                <p className="text-xs font-medium text-[#F59E0B] tracking-wide">
                  Kho mini game trực tuyến
                </p>
                <h1
                  className="font-display font-bold tracking-tight text-white leading-[1.08] mt-1.5"
                  style={{ fontSize: 'clamp(1.75rem, 3.6vw, 2.75rem)', textWrap: 'balance' }}
                >
                  Office Game by Dat
                </h1>
                <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-[#CBD5E1] tabular-nums">
                  <span>{games.length} game</span>
                  <span aria-hidden="true" className="text-white/30">·</span>
                  <span>{formatNumber(stats.totalPlays)} lượt chơi</span>
                  <span aria-hidden="true" className="text-white/30">·</span>
                  <span>{formatNumber(stats.totalLikes)} yêu thích</span>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={handlePlayRandom}
                  disabled={games.length === 0}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold bg-[#2563EB] hover:bg-[#3B82F6] disabled:opacity-50 text-white rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-lg shadow-blue-950/50"
                >
                  <Shuffle className="w-4 h-4" />
                  <span>Chơi ngẫu nhiên</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Storefront Library Shell: Sidebar + Compact List/Grid */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-16">
          <div className="flex flex-col lg:flex-row gap-6 items-start">
            {/* Desktop Store Sidebar */}
            <aside className="hidden lg:block w-56 shrink-0 lg:sticky lg:top-24 space-y-6">
              <div>
                <h2 className="text-xs font-semibold text-[#64748B] px-3 mb-2">
                  Thể loại
                </h2>
                <div className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('recommended')}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm rounded-lg transition-colors cursor-pointer ${
                      categoryFilter === 'recommended'
                        ? 'bg-[#F59E0B] text-[#0B0F17] font-semibold border border-[#F59E0B]'
                        : 'text-[#F59E0B] hover:bg-[#121926] font-medium border border-transparent'
                    }`}
                  >
                    <span className="truncate">Đề xuất</span>
                    <span className={`text-xs tabular-nums ${categoryFilter === 'recommended' ? 'text-[#0B0F17]/75' : 'text-[#F59E0B]/70'}`}>
                      {stats.recommended}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('all')}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm rounded-lg transition-colors cursor-pointer ${
                      categoryFilter === 'all'
                        ? 'bg-[#182235] text-white font-semibold border border-[#2D3F5F]'
                        : 'text-[#94A3B8] hover:bg-[#121926] hover:text-white border border-transparent'
                    }`}
                  >
                    <span className="truncate">Tất cả thể loại</span>
                    <span className={`text-xs tabular-nums ${categoryFilter === 'all' ? 'text-[#CBD5E1]' : 'text-[#64748B]'}`}>
                      {games.length}
                    </span>
                  </button>
                  {categories.map((cat) => {
                    const active = categoryFilter === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategoryFilter(cat)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm rounded-lg transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#182235] text-white font-semibold border border-[#2D3F5F]'
                            : 'text-[#94A3B8] hover:bg-[#121926] hover:text-white border border-transparent'
                        }`}
                      >
                        <span className="truncate">{cat}</span>
                        <span className={`text-xs tabular-nums ${active ? 'text-[#CBD5E1]' : 'text-[#64748B]'}`}>
                          {categoryCounts.get(cat) || 0}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-4 border-t border-[#1E2A3F]">
                <h2 className="text-xs font-semibold text-[#64748B] px-3 mb-2">
                  Định dạng
                </h2>
                <div className="space-y-0.5">
                  {(
                    [
                      { id: 'all', label: 'Tất cả', count: games.length },
                      { id: 'web', label: 'Chơi trên web', count: stats.webCount },
                      { id: 'pc', label: 'Bản PC (.exe)', count: stats.pcCount },
                    ] as const
                  ).map((item) => {
                    const active = platformFilter === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setPlatformFilter(item.id)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm rounded-lg transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#121926] text-white font-medium border border-[#2D3F5F]'
                            : 'text-[#94A3B8] hover:bg-[#121926]/70 hover:text-white border border-transparent'
                        }`}
                      >
                        <span className="truncate">{item.label}</span>
                        <span className="text-xs tabular-nums text-[#64748B]">{item.count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </aside>

            {/* Main Catalog */}
            <div className="flex-1 min-w-0 w-full">
              {/* Mobile Filter Strip */}
              <div className="lg:hidden mb-3 space-y-2.5">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('recommended')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      categoryFilter === 'recommended'
                        ? 'bg-[#F59E0B] text-[#0B0F17]'
                        : 'bg-[#121926] text-[#F59E0B] border border-[#F59E0B]/40'
                    }`}
                  >
                    Đề xuất
                  </button>
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('all')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      categoryFilter === 'all'
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-[#121926] text-[#CBD5E1] border border-[#222E44]'
                    }`}
                  >
                    Tất cả thể loại
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        categoryFilter === cat
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-[#121926] text-[#CBD5E1] border border-[#222E44]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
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
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        platformFilter === item.id
                          ? 'bg-[#243147] text-white border border-[#3B4F70]'
                          : 'bg-[#121926] text-[#94A3B8] border border-[#222E44]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Search, Sort & View Toolbar */}
              <div className="flex flex-wrap items-center gap-2.5 mb-4">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Tìm tên game, thể loại..."
                    className="w-full pl-10 pr-8 py-2.5 text-sm bg-[#121926] border border-[#222E44] rounded-xl text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#3B82F6] transition-colors"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label="Xóa tìm kiếm"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <select
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as SortMode)}
                  aria-label="Sắp xếp"
                  className="px-3 py-2.5 text-xs sm:text-sm bg-[#121926] border border-[#222E44] rounded-xl text-[#CBD5E1] focus:outline-none focus:border-[#3B82F6] cursor-pointer shrink-0"
                >
                  <option value="newest">Mới cập nhật</option>
                  <option value="plays">Chơi nhiều</option>
                  <option value="likes">Yêu thích</option>
                </select>

                <div
                  className="inline-flex items-center p-1 bg-[#121926] border border-[#222E44] rounded-xl shrink-0"
                  role="group"
                  aria-label="Chế độ hiển thị"
                >
                  <button
                    type="button"
                    onClick={() => handleSetViewMode('list')}
                    title="Dạng danh sách"
                    aria-label="Dạng danh sách"
                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                      viewMode === 'list'
                        ? 'bg-[#2563EB] text-white'
                        : 'text-[#64748B] hover:text-white'
                    }`}
                  >
                    <List className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetViewMode('grid')}
                    title="Dạng lưới"
                    aria-label="Dạng lưới"
                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                      viewMode === 'grid'
                        ? 'bg-[#2563EB] text-white'
                        : 'text-[#64748B] hover:text-white'
                    }`}
                  >
                    <LayoutGrid className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Result Bar */}
              <div className="flex items-center justify-between gap-2 mb-3 px-0.5 text-xs text-[#94A3B8]">
                <span className="tabular-nums">
                  {filteredGames.length} game
                  {categoryFilter === 'recommended'
                    ? ' · Đề xuất'
                    : categoryFilter !== 'all'
                      ? ` · ${categoryFilter}`
                      : ''}
                </span>
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="text-[#60A5FA] hover:underline font-medium cursor-pointer"
                  >
                    Xóa lọc
                  </button>
                )}
              </div>

              {loading ? (
                <div className="space-y-2.5">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="p-3 rounded-xl border border-[#222E44] bg-[#121926] flex items-center gap-3.5 animate-pulse"
                    >
                      <div className="w-[76px] sm:w-[104px] aspect-[4/3] rounded-lg bg-[#1C263B] shrink-0" />
                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="h-4 w-44 bg-[#1C263B] rounded" />
                        <div className="h-3 w-64 max-w-full bg-[#172033] rounded" />
                        <div className="h-3 w-36 bg-[#172033] rounded" />
                      </div>
                      <div className="h-8 w-20 bg-[#1C263B] rounded-lg shrink-0" />
                    </div>
                  ))}
                </div>
              ) : loadError ? (
                <div className="py-14 text-center rounded-2xl border border-[#222E44] bg-[#121926]">
                  <p className="text-sm text-[#F87171]">{loadError}</p>
                  <button
                    type="button"
                    onClick={fetchGames}
                    className="mt-4 px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#3B82F6] text-white rounded-lg cursor-pointer"
                  >
                    Thử lại
                  </button>
                </div>
              ) : filteredGames.length === 0 ? (
                <div className="py-14 px-6 text-center rounded-2xl border border-[#222E44] bg-[#121926]">
                  <p className="text-sm font-medium text-[#F1F5F9]">Không có game phù hợp.</p>
                  <div className="mt-4 flex items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="px-4 py-2 text-xs font-medium text-[#CBD5E1] bg-[#182234] hover:bg-[#243147] rounded-lg cursor-pointer"
                    >
                      Xem tất cả
                    </button>
                    <button
                      type="button"
                      onClick={openStudio}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#3B82F6] rounded-lg cursor-pointer"
                    >
                      Đăng game
                    </button>
                  </div>
                </div>
              ) : viewMode === 'list' ? (
                <div className="space-y-2.5">
                  {filteredGames.map((game) => {
                    const liked = likedIds.has(game.id);
                    const hasWeb = Boolean(game.htmlFile);

                    return (
                      <article
                        key={game.id}
                        className="group p-2.5 sm:p-3 rounded-xl bg-[#121926] border border-[#222E44] hover:bg-[#161F30] hover:border-[#3B82F6]/60 hover:shadow-[0_10px_28px_-14px_rgba(37,99,235,0.45)] hover:-translate-y-[1px] transition-all duration-150 flex items-center gap-3 sm:gap-4"
                      >
                        <button
                          type="button"
                          onClick={() => setActiveGameId(game.id)}
                          className="relative w-[76px] sm:w-[104px] aspect-[4/3] rounded-lg overflow-hidden bg-[#0B0F17] shrink-0 cursor-pointer ring-1 ring-white/10"
                          aria-label={`Mở ${game.title}`}
                        >
                          <GameCover
                            src={game.coverUrl}
                            alt={game.title}
                            themeId={game.coverTheme}
                            className="transition-transform duration-200 ease-out group-hover:scale-[1.06]"
                          />
                          <span className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors flex items-center justify-center">
                            <span className="w-8 h-8 rounded-full bg-[#2563EB] text-white flex items-center justify-center opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100 transition-all duration-150 shadow-lg">
                              {hasWeb ? (
                                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                            </span>
                          </span>
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <h2 className="font-display text-sm sm:text-[15px] font-bold text-[#F1F5F9] leading-snug truncate">
                              <button
                                type="button"
                                onClick={() => setActiveGameId(game.id)}
                                className="text-left hover:text-[#60A5FA] transition-colors cursor-pointer truncate max-w-full"
                              >
                                {game.title}
                              </button>
                            </h2>
                            {game.featured && (
                              <span className="hidden sm:inline text-[11px] font-semibold text-[#F59E0B] shrink-0">
                                Đề xuất
                              </span>
                            )}
                          </div>

                          <p className="text-xs text-[#94A3B8] truncate mt-0.5">
                            {game.summary}
                          </p>

                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0 text-[11px] text-[#64748B] mt-1.5">
                            <span className="font-medium text-[#CBD5E1]">{game.category}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatPlatformLabel(game)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">v{game.version || '1.0'}</span>
                            <span aria-hidden="true" className="hidden sm:inline">·</span>
                            <span className="hidden sm:inline tabular-nums">
                              {formatShortDate(game.updatedAt || game.createdAt)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
                          <span className="hidden md:inline-flex items-center gap-1 text-xs text-[#94A3B8] tabular-nums w-16 justify-end">
                            <Play className="w-3 h-3 opacity-60" />
                            <span>{formatNumber(game.plays)}</span>
                          </span>

                          <button
                            type="button"
                            onClick={() => handleToggleLike(game.id)}
                            className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                              liked
                                ? 'text-[#60A5FA] bg-[#172554]/80'
                                : 'text-[#94A3B8] hover:text-white hover:bg-[#1C263B]'
                            }`}
                            aria-label={`Thích ${game.title}`}
                          >
                            <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-current' : ''}`} />
                            <span className="tabular-nums">{formatNumber(game.likes)}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setActiveGameId(game.id)}
                            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              hasWeb
                                ? 'bg-[#2563EB] hover:bg-[#3B82F6]'
                                : 'bg-[#243147] hover:bg-[#334563]'
                            }`}
                          >
                            {hasWeb ? (
                              <>
                                <Play className="w-3 h-3 fill-current" />
                                <span>Chơi</span>
                              </>
                            ) : (
                              <>
                                <Download className="w-3 h-3" />
                                <span>Tải</span>
                              </>
                            )}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                  {filteredGames.map((game) => {
                    const liked = likedIds.has(game.id);
                    const hasWeb = Boolean(game.htmlFile);

                    return (
                      <article
                        key={game.id}
                        className="group rounded-xl bg-[#121926] border border-[#222E44] hover:border-[#3B82F6]/60 hover:shadow-[0_12px_28px_-14px_rgba(37,99,235,0.45)] hover:-translate-y-[2px] transition-all duration-150 overflow-hidden flex flex-col"
                      >
                        <button
                          type="button"
                          onClick={() => setActiveGameId(game.id)}
                          className="relative aspect-[4/3] w-full overflow-hidden bg-[#0B0F17] cursor-pointer"
                          aria-label={`Mở ${game.title}`}
                        >
                          <GameCover
                            src={game.coverUrl}
                            alt={game.title}
                            themeId={game.coverTheme}
                            className="transition-transform duration-200 ease-out group-hover:scale-[1.06]"
                          />
                          <span className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors flex items-center justify-center">
                            <span className="w-10 h-10 rounded-full bg-[#2563EB] text-white flex items-center justify-center opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100 transition-all duration-150 shadow-lg">
                              {hasWeb ? (
                                <Play className="w-4 h-4 fill-current ml-0.5" />
                              ) : (
                                <Download className="w-4 h-4" />
                              )}
                            </span>
                          </span>
                        </button>

                        <div className="p-3.5 flex-1 flex flex-col">
                          <div className="text-[11px] text-[#94A3B8] truncate">
                            {game.category}
                            {game.featured && (
                              <>
                                {' '}· <span className="text-[#F59E0B] font-semibold">Đề xuất</span>
                              </>
                            )}{' '}
                            · <span className="font-mono text-[#64748B]">v{game.version || '1.0'}</span>
                          </div>

                          <h2 className="font-display text-sm font-bold text-[#F1F5F9] leading-snug truncate mt-0.5">
                            <button
                              type="button"
                              onClick={() => setActiveGameId(game.id)}
                              className="text-left hover:text-[#60A5FA] transition-colors cursor-pointer truncate max-w-full"
                            >
                              {game.title}
                            </button>
                          </h2>

                          <p className="text-xs text-[#94A3B8] line-clamp-1 mt-0.5 flex-1">
                            {game.summary}
                          </p>

                          <div className="mt-3 pt-2.5 border-t border-[#1E2A3F] flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => handleToggleLike(game.id)}
                              className={`inline-flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer ${
                                liked ? 'text-[#60A5FA]' : 'text-[#94A3B8] hover:text-white'
                              }`}
                              aria-label={`Thích ${game.title}`}
                            >
                              <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-current' : ''}`} />
                              <span className="tabular-nums">{formatNumber(game.likes)}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setActiveGameId(game.id)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                hasWeb
                                  ? 'bg-[#2563EB] hover:bg-[#3B82F6]'
                                  : 'bg-[#243147] hover:bg-[#334563]'
                              }`}
                            >
                              {hasWeb ? (
                                <>
                                  <Play className="w-3 h-3 fill-current" />
                                  <span>Chơi</span>
                                </>
                              ) : (
                                <>
                                  <Download className="w-3 h-3" />
                                  <span>Tải</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[0.08] bg-[#0B0F17]/90">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4 text-xs text-[#64748B]">
          <span>Phát triển và quản lý bởi datbodoi</span>
          <div className="flex items-center gap-5">
            {user && (
              <button
                type="button"
                onClick={() => setProgressOpen(true)}
                className="hover:text-[#CBD5E1] transition-colors cursor-pointer"
              >
                Tiến trình của tôi
              </button>
            )}
            <button
              type="button"
              onClick={openStudio}
              className="hover:text-[#CBD5E1] transition-colors cursor-pointer"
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
          user={user}
          games={games}
          onSignIn={handleGoogleSignIn}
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
