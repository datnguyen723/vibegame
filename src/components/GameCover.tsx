import { useState } from 'react';
import { Gamepad2 } from 'lucide-react';
import { getCoverTheme } from '../utils/format';

interface GameCoverProps {
  src: string | null;
  alt: string;
  themeId: string;
  className?: string;
}

export function GameCover({ src, alt, themeId, className = '' }: GameCoverProps) {
  const [failed, setFailed] = useState(false);
  const theme = getCoverTheme(themeId);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`w-full h-full object-cover ${className}`}
      />
    );
  }

  return (
    <div
      className={`w-full h-full bg-gradient-to-br ${theme.gradient} flex flex-col items-center justify-center p-6 text-center select-none ${className}`}
    >
      <div
        className="w-12 h-12 rounded-xl border border-black/5 bg-white/85 flex items-center justify-center mb-3"
        style={{ color: theme.accent }}
      >
        <Gamepad2 className="w-6 h-6" strokeWidth={1.75} />
      </div>
      <span className="font-display text-sm font-semibold text-[#111827]/85 line-clamp-2 max-w-[180px]">
        {alt}
      </span>
    </div>
  );
}
