'use client';

import React from 'react';
import { ArrowDown } from 'lucide-react';

interface RoyalCameoHeroProps {
  coverUrl: string;
  coupleName: string;
  studioName: string;
  eventDateFormatted: string;
  headingFont: string;
  bgColor?: string;
  textColor?: string;
  accentColor?: string;
  focalX?: number;
  focalY?: number;
  zoom?: number;
  isMobile?: boolean;
  fullViewport?: boolean;
  footerAction?: React.ReactNode;
}

function getInitials(name: string): [string, string] {
  const parts = (name || '').split(/\s*(?:&|and|\+)\s*/i).filter(Boolean);
  if (parts.length >= 2) {
    return [
      parts[0].trim().charAt(0).toUpperCase(),
      parts[1].trim().charAt(0).toUpperCase(),
    ];
  }
  const words = (name || '').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return [words[0].charAt(0).toUpperCase(), words[1].charAt(0).toUpperCase()];
  }
  const clean = (name || 'PP').trim();
  return [clean.charAt(0).toUpperCase(), (clean.charAt(1) || clean.charAt(0)).toUpperCase()];
}

export default function RoyalCameoHero({
  coverUrl,
  coupleName,
  studioName,
  eventDateFormatted,
  headingFont,
  bgColor = '#DEDBD2',
  textColor = '#2F2C27',
  accentColor = '#8C7A63',
  focalX = 50,
  focalY = 24,
  zoom = 100,
  isMobile = false,
  fullViewport = false,
  footerAction,
}: RoyalCameoHeroProps) {
  const [initA, initB] = getInitials(coupleName);

  const frameBoxClass = fullViewport
    ? 'w-[270px] sm:w-[340px] md:w-[390px] aspect-[3/3.6]'
    : isMobile
      ? 'w-[215px] aspect-[3/3.6]'
      : 'w-[295px] aspect-[3/3.6]';

  return (
    <div
      className={`relative isolate z-0 shrink-0 w-full flex flex-col items-center justify-center overflow-hidden transition-colors duration-500 ${
        fullViewport
          ? 'min-h-[88vh] sm:min-h-[94vh] px-4 py-12 gap-6 sm:gap-8'
          : isMobile
            ? 'min-h-[520px] px-4 py-8 gap-4'
            : 'min-h-[620px] px-8 py-10 gap-5'
      }`}
      style={{ backgroundColor: bgColor, color: textColor }}
    >
      <style>{`
        @keyframes cameoKenBurns {
          0%, 100% { transform: scale(1.04) translate3d(0, 0, 0); }
          50% { transform: scale(1.13) translate3d(0, -1.5%, 0); }
        }
        @keyframes cameoFloat {
          0%, 100% { transform: translate3d(0, 0, 0); }
          50% { transform: translate3d(0, -5px, 0); }
        }
        @keyframes cameoMonogramFade {
          0% { opacity: 0; transform: scale(0.94); }
          100% { opacity: 1; transform: scale(1); }
        }
      `}</style>

      {/* Subtle fine linen texture */}
      <div
        className="absolute inset-0 opacity-12 mix-blend-multiply pointer-events-none"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='1'/%3E%3C/svg%3E\")",
          backgroundSize: '180px 180px',
        }}
      />

      {/* Centered Ornate Baroque Oval Cameo Frame with Floating Animation */}
      <div
        className={`relative z-10 flex items-center justify-center ${frameBoxClass}`}
        style={{ animation: 'cameoFloat 7s ease-in-out infinite' }}
      >
        {/* Inner B&W Oval Couple Photo with Slow Breathing Ken Burns Animation */}
        <div
          className="absolute overflow-hidden rounded-[50%] bg-zinc-900 shadow-[inset_0_0_24px_rgba(0,0,0,0.45)]"
          style={{
            top: '18.5%',
            bottom: '18.5%',
            left: '17.5%',
            right: '17.5%',
          }}
        >
          <img
            src={coverUrl}
            alt={coupleName}
            className="w-full h-full object-cover grayscale contrast-115"
            style={{
              objectPosition: `${focalX}% ${focalY}%`,
              animation: 'cameoKenBurns 14s ease-in-out infinite',
              scale: zoom > 100 ? String(zoom / 100) : undefined,
            }}
          />
          <div className="absolute inset-0 bg-black/18 pointer-events-none" />
        </div>

        {/* Exact Ornate Baroque Cameo Scrollwork Frame Overlay */}
        <img
          src="/images/royal-cameo-frame.png"
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-contain pointer-events-none z-10 drop-shadow-[0_4px_10px_rgba(0,0,0,0.12)]"
        />

        {/* Interlocking White Serif Couple Initials Monogram (Centered inside oval!) */}
        <div
          className="relative z-20 flex items-center justify-center pointer-events-none select-none"
          style={{ animation: 'cameoMonogramFade 1.1s cubic-bezier(0.22,1,0.36,1) both' }}
        >
          <span
            className={`text-white font-light leading-none drop-shadow-[0_2px_12px_rgba(0,0,0,0.45)] ${
              fullViewport ? 'text-6xl sm:text-7xl md:text-8xl' : isMobile ? 'text-5xl' : 'text-6xl'
            }`}
            style={{ fontFamily: headingFont }}
          >
            {initA}
          </span>
          <span
            className={`text-white font-light leading-none -ml-2 sm:-ml-3 translate-y-2 italic drop-shadow-[0_2px_12px_rgba(0,0,0,0.45)] ${
              fullViewport ? 'text-6xl sm:text-7xl md:text-8xl' : isMobile ? 'text-5xl' : 'text-6xl'
            }`}
            style={{ fontFamily: headingFont }}
          >
            {initB}
          </span>
        </div>
      </div>

      {/* Below Oval Frame: Couple Name, Date & Studio Attribution */}
      <div className="relative z-10 text-center space-y-1.5 px-4">
        <h2
          className={`${
            fullViewport ? 'text-2xl sm:text-4xl' : isMobile ? 'text-xl' : 'text-3xl'
          } font-normal uppercase tracking-[0.14em] leading-tight`}
          style={{ fontFamily: headingFont }}
        >
          {coupleName}
        </h2>
        <div className="flex items-center justify-center gap-2 text-[9px] sm:text-[10px] font-mono uppercase tracking-[0.26em] opacity-70">
          <span>{eventDateFormatted}</span>
          <span style={{ color: accentColor }}>•</span>
          <span>{studioName}</span>
        </div>
        <div className="pt-2">
          {footerAction || <ArrowDown className="w-3.5 h-3.5 mx-auto opacity-60 animate-bounce" />}
        </div>
      </div>
    </div>
  );
}
