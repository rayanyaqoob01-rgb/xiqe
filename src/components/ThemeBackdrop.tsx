import React from 'react';
import { DEFAULT_THEMES } from '../lib/catalogDefaults';
import type { RoomTheme } from '../types/xeqi';

interface ThemeBackdropProps {
  themeId: string;
  themes?: RoomTheme[];
  className?: string;
}

export const ThemeBackdrop: React.FC<ThemeBackdropProps> = ({ themeId, themes, className = '' }) => {
  const pool = themes && themes.length > 0 ? themes : DEFAULT_THEMES;
  const theme = pool.find((t) => t.id === themeId) || DEFAULT_THEMES[0];
  const [c1, c2, c3] = theme.previewColors;

  return (
    <div
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
      style={{
        background: `linear-gradient(145deg, ${c1 || '#1A0B2E'} 0%, ${c2 || '#4C1D95'} 55%, ${c3 || '#EC4899'} 100%)`,
      }}
    >
      {/* GPU-composited ambient orbs (no layout thrashing, never blocks audio/video) */}
      <div
        className="animate-xeqi-aurora absolute -top-20 -left-16 w-80 h-80 rounded-full blur-3xl opacity-55"
        style={{ backgroundColor: c3 || '#EC4899' }}
      />
      <div
        className="animate-xeqi-aurora absolute -bottom-24 -right-16 w-96 h-96 rounded-full blur-3xl opacity-45"
        style={{ backgroundColor: c2 || '#3B82F6', animationDelay: '-4s' }}
      />
      {theme.animationStyle === 'stars' && (
        <div
          className="absolute inset-0 opacity-30"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 30%, #fff 1px, transparent 1px), radial-gradient(circle at 75% 20%, #fff 1.5px, transparent 1.5px), radial-gradient(circle at 45% 70%, #fff 1px, transparent 1px), radial-gradient(circle at 85% 65%, #fff 1.5px, transparent 1.5px)',
            backgroundSize: '220px 220px',
          }}
        />
      )}
      <div className="absolute inset-0 bg-black/35" />
    </div>
  );
};
