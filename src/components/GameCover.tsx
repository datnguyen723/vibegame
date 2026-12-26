import { useEffect, useState } from 'react';
import { Gamepad2 } from 'lucide-react';
import { getCoverTheme, isSafeCoverUrl } from '../utils/format';

interface GameCoverProps {
  src: string | null;
  alt: string;
  themeId: string;
  className?: string;
}

export function GameCover({ src, alt, themeId, className = '' }: GameCoverProps) {
  const [failed, setFailed] = useState(false);
  const theme = getCoverTheme(themeId);
  const safeSrc = isSafeCoverUrl(src) ? src : null;

  useEffect(() => {
    setFailed(false);
  }, [safeSrc]);

  if (safeSrc && !failed) {
    return (
      <img
        src={safeSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`w-full h-full object-cover ${className}`}
      />
    );
  }

  return (
    <div
      className={`relative w-full h-full bg-gradient-to-br ${theme.gradient} flex flex-col items-center justify-center p-2 text-center select-none overflow-hidden ${className}`}
    >
      <div
        className="absolute inset-0 opacity-20"
        style={{
          backgroundImage: `radial-gradient(${theme.accent} 1px, transparent 1px)`,
          backgroundSize: '12px 12px',
        }}
      />
      <div
        className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-xl border border-white/15 bg-black/35 backdrop-blur-sm flex items-center justify-center"
        style={{ color: theme.accent }}
      >
        <Gamepad2 className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.85} />
      </div>
      <span className="sr-only">{alt}</span>
    </div>
  );
}
