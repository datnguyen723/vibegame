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

export interface CoverThemeOption {
  id: string;
  label: string;
  gradient: string;
  accent: string;
}

export const COVER_THEMES: CoverThemeOption[] = [
  {
    id: 'slate-amber',
    label: 'Xanh trời dịu',
    gradient: 'from-[#EFF6FF] via-[#E0E7FF] to-[#F1F5F9]',
    accent: '#2563EB',
  },
  {
    id: 'walnut-gold',
    label: 'Vàng kem nhẹ',
    gradient: 'from-[#FEFCE8] via-[#FEF3C7] to-[#F8FAFC]',
    accent: '#B45309',
  },
  {
    id: 'obsidian-brass',
    label: 'Xám sương tối giản',
    gradient: 'from-[#F1F5F9] via-[#E2E8F0] to-[#F8FAFC]',
    accent: '#334155',
  },
  {
    id: 'graphite-coral',
    label: 'Hồng san hô nhạt',
    gradient: 'from-[#FFF1F2] via-[#FFE4E6] to-[#F8FAFC]',
    accent: '#BE123C',
  },
  {
    id: 'forest-silver',
    label: 'Xanh ngọc dịu',
    gradient: 'from-[#ECFDF5] via-[#D1FAE5] to-[#F8FAFC]',
    accent: '#047857',
  },
];

export function getCoverTheme(id: string): CoverThemeOption {
  return COVER_THEMES.find((item) => item.id === id) || COVER_THEMES[0];
}
