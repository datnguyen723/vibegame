export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb >= 10 ? 1 : 2)} MB`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('vi-VN').format(value || 0);
}

export function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeCoverUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  if (url.length > 350_000) return false;
  return /^(https?:\/\/|\/src\/assets\/|\/api\/covers\/|data:image\/(jpeg|jpg|png|webp);base64,).+/.test(
    url
  );
}

export interface CoverThemeOption {
  id: string;
  label: string;
  gradient: string;
  accent: string;
}

export const COVER_THEMES: CoverThemeOption[] = [
  {
    id: 'slate-amber',
    label: 'Xanh đêm cobalt',
    gradient: 'from-[#172554] via-[#1E293B] to-[#0F172A]',
    accent: '#60A5FA',
  },
  {
    id: 'walnut-gold',
    label: 'Hổ phách trầm',
    gradient: 'from-[#451A03] via-[#1E1B18] to-[#0F172A]',
    accent: '#F59E0B',
  },
  {
    id: 'obsidian-brass',
    label: 'Thép xám tối',
    gradient: 'from-[#1E293B] via-[#111827] to-[#090D16]',
    accent: '#CBD5E1',
  },
  {
    id: 'graphite-coral',
    label: 'Đỏ ruby tối',
    gradient: 'from-[#4C0519] via-[#1E1B24] to-[#0F172A]',
    accent: '#FB7185',
  },
  {
    id: 'forest-silver',
    label: 'Ngọc lục tối',
    gradient: 'from-[#064E3B] via-[#112427] to-[#0F172A]',
    accent: '#34D399',
  },
];

export function getCoverTheme(id: string): CoverThemeOption {
  return COVER_THEMES.find((item) => item.id === id) || COVER_THEMES[0];
}
