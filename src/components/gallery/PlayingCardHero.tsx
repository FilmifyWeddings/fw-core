'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Shuffle } from 'lucide-react';

interface PlayingCardHeroProps {
  coverUrl: string;
  deckPhotos?: string[];
  coupleName: string;
  studioName: string;
  eventDateFormatted: string;
  headingFont: string;
  bgColor?: string;
  cardColor?: string;
  accentColor?: string;
  textColor?: string;
  focalX?: number;
  focalY?: number;
  zoom?: number;
  isMobile?: boolean;
  fullViewport?: boolean;
  footerAction?: React.ReactNode;
}

const CARD_PAPER_NOISE =
  "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='c'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='4' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23c)' opacity='1'/%3E%3C/svg%3E\")";

function getInitials(name: string): [string, string] {
  const parts = (name || '').split(/\s*(?:&|and|\+)\s*/i).filter(Boolean);
  if (parts.length >= 2) {
    return [parts[0].trim().charAt(0).toUpperCase(), parts[1].trim().charAt(0).toUpperCase()];
  }
  const clean = (name || 'PP').trim();
  return [clean.charAt(0).toUpperCase(), (clean.charAt(1) || clean.charAt(0)).toUpperCase()];
}

function getScrollParent(el: HTMLElement | null): HTMLElement | Window {
  let node = el?.parentElement || null;
  while (node) {
    const style = window.getComputedStyle(node);
    const oy = style.overflowY;
    if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight) {
      return node;
    }
    node = node.parentElement;
  }
  return window;
}

export default function PlayingCardHero({
  coverUrl,
  deckPhotos = [],
  coupleName,
  studioName,
  eventDateFormatted,
  headingFont,
  bgColor = '#1A2823',
  cardColor = '#E6DDD0',
  accentColor = '#7C1A1F',
  textColor = '#F5EFE2',
  focalX = 50,
  focalY = 22,
  zoom = 100,
  isMobile = false,
  fullViewport = false,
  footerAction,
}: PlayingCardHeroProps) {
  const runwayRef = useRef<HTMLDivElement>(null);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isShuffling, setIsShuffling] = useState(false);

  const [initA, initB] = getInitials(coupleName);

  // Build 4-card deck using the SAME couple photo, alternating B&W / Color
  const cards = useMemo(() => [coverUrl, coverUrl, coverUrl, coverUrl], [coverUrl]);

  useEffect(() => {
    const runway = runwayRef.current;
    if (!runway) return;
    const scroller = getScrollParent(runway);

    const update = () => {
      if (scroller === window) {
        const r = runway.getBoundingClientRect();
        const scrolled = Math.max(0, -r.top);
        const total = Math.max(160, runway.offsetHeight - window.innerHeight);
        setScrollProgress(Math.max(0, Math.min(1, scrolled / total)));
      } else {
        const el = scroller as HTMLElement;
        const scrolled = Math.max(0, el.scrollTop - runway.offsetTop);
        const total = Math.max(160, runway.offsetHeight - el.clientHeight);
        setScrollProgress(Math.max(0, Math.min(1, scrolled / total)));
      }
    };

    update();
    scroller.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  const handleDealNext = () => {
    if (isShuffling) return;
    setIsShuffling(true);
    setTimeout(() => {
      setActiveIndex((prev) => (prev + 1) % cards.length);
      setIsShuffling(false);
    }, 280);
  };

  const suitColor = accentColor && accentColor !== '#FFFFFF' ? accentColor : '#7C1A1F';
  const stageH = fullViewport ? 'h-[92vh] sm:h-[96vh]' : isMobile ? 'h-[580px]' : 'h-[620px]';
  const runwayH = fullViewport ? 'h-[160vh] sm:h-[175vh]' : isMobile ? 'h-[880px]' : 'h-[960px]';

  const cardW = fullViewport
    ? 'w-[258px] sm:w-[310px] md:w-[335px]'
    : isMobile
      ? 'w-[218px]'
      : 'w-[270px]';
  const cardH = fullViewport
    ? 'h-[372px] sm:h-[445px] md:h-[480px]'
    : isMobile
      ? 'h-[316px]'
      : 'h-[390px]';

  // Fan transforms for 4 cards (top card deals away smoothly as you scroll!)
  const restTransforms = [
    { x: 0, y: 0, rot: 0, scale: 1 },
    { x: -16, y: 8, rot: -6.5, scale: 0.96 },
    { x: 18, y: 12, rot: 7, scale: 0.93 },
    { x: -8, y: 18, rot: -3.5, scale: 0.9 },
  ];

  const captions = ['Lucky in love', 'Always & forever', 'Two hearts, one deck', 'Written in the stars'];

  return (
    <div ref={runwayRef} className={`relative isolate z-0 shrink-0 w-full ${runwayH}`}>
      <div
        className={`sticky top-0 w-full ${stageH} flex flex-col items-center justify-center overflow-hidden ${
          fullViewport ? 'px-4 py-10 gap-6' : isMobile ? 'px-4 py-6 gap-4' : 'px-8 py-6 gap-4'
        }`}
        style={{ backgroundColor: bgColor, color: textColor }}
      >
        {/* Subtle textured luxury backdrop (no red stripes — distinct rich matte surface) */}
        <div
          className="absolute inset-0 opacity-24 mix-blend-overlay pointer-events-none"
          style={{ backgroundImage: CARD_PAPER_NOISE, backgroundSize: '180px 180px' }}
        />
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: 'radial-gradient(circle at 50% 42%, rgba(255,255,255,0.08) 0%, transparent 55%, rgba(0,0,0,0.45) 100%)',
          }}
        />

        {/* Interactive Stacked Playing Card Deck */}
        <div
          onClick={handleDealNext}
          title="Click to deal next card"
          className={`relative z-10 cursor-pointer select-none ${cardW} ${cardH}`}
        >
          {cards.map((imgUrl, rawIdx) => {
            // Order relative to activeIndex (0 = front top card)
            const order = (rawIdx - activeIndex + cards.length) % cards.length;
            const base = restTransforms[order] || restTransforms[3];

            // Scroll fan/deal effect: top card slides off to the right like dealing a playing card!
            let tx = base.x;
            let ty = base.y;
            let rot = base.rot;
            let sc = base.scale;
            let opacity = order === 0 ? 1 : Math.max(0.75, 1 - order * 0.08);

            if (order === 0) {
              const dealX = scrollProgress * 155;
              const dealRot = scrollProgress * 18;
              const dealY = scrollProgress * -18;
              tx += dealX + (isShuffling ? 140 : 0);
              ty += dealY + (isShuffling ? -16 : 0);
              rot += dealRot + (isShuffling ? 16 : 0);
              opacity = isShuffling ? 0 : Math.max(0.15, 1 - scrollProgress * 0.85);
            } else if (order === 1) {
              // Second card smoothly rises up into center as top card is dealt!
              tx = base.x * (1 - scrollProgress);
              ty = base.y * (1 - scrollProgress);
              rot = base.rot * (1 - scrollProgress);
              sc = base.scale + (1 - base.scale) * scrollProgress;
              opacity = 0.92 + 0.08 * scrollProgress;
            } else {
              // Back cards gently fan wider on scroll like shuffling cards
              const fan = scrollProgress * 1.4;
              tx += (order % 2 === 0 ? 14 : -14) * fan;
              rot += (order % 2 === 0 ? 4 : -4) * fan;
            }

            const zIndex = cards.length - order;
            const isFront = order === 0;

            return (
              <div
                key={rawIdx}
                className="absolute inset-0 rounded-[12px] overflow-hidden shadow-[0_22px_45px_rgba(0,0,0,0.48),0_4px_12px_rgba(0,0,0,0.28)]"
                style={{
                  backgroundColor: cardColor,
                  zIndex,
                  opacity,
                  transform: `translate3d(${tx}px, ${ty}px, 0) rotate(${rot}deg) scale(${sc})`,
                  transition: isShuffling
                    ? 'transform 280ms cubic-bezier(0.22,1,0.36,1), opacity 240ms ease'
                    : 'transform 140ms ease-out, opacity 140ms ease-out',
                }}
              >
                {/* Vintage aged cotton paper grain + worn edge vignette */}
                <div
                  className="absolute inset-0 opacity-32 mix-blend-multiply pointer-events-none"
                  style={{ backgroundImage: CARD_PAPER_NOISE, backgroundSize: '150px 150px' }}
                />
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    boxShadow: 'inset 0 0 28px rgba(72, 48, 28, 0.24), inset 0 0 2px rgba(72, 48, 28, 0.35)',
                  }}
                />

                {/* Top-Left Corner Rank (First Initial + Larger Bold Heart) */}
                <div
                  className="absolute top-2 left-2.5 flex flex-col items-center leading-none"
                  style={{ color: suitColor, fontFamily: headingFont }}
                >
                  <span className={`${fullViewport ? 'text-2xl sm:text-3xl' : isMobile ? 'text-xl' : 'text-2xl'} font-bold`}>
                    {initA}
                  </span>
                  <span className={`${fullViewport ? 'text-2xl sm:text-3xl' : isMobile ? 'text-lg' : 'text-2xl'} -mt-1`}>
                    ♥
                  </span>
                </div>

                {/* Bottom-Right Corner Rank (Inverted 180° — Second Initial + Larger Bold Heart) */}
                <div
                  className="absolute bottom-2 right-2.5 flex flex-col items-center leading-none rotate-180"
                  style={{ color: suitColor, fontFamily: headingFont }}
                >
                  <span className={`${fullViewport ? 'text-2xl sm:text-3xl' : isMobile ? 'text-xl' : 'text-2xl'} font-bold`}>
                    {initB}
                  </span>
                  <span className={`${fullViewport ? 'text-2xl sm:text-3xl' : isMobile ? 'text-lg' : 'text-2xl'} -mt-1`}>
                    ♥
                  </span>
                </div>

                {/* Center Couple Portrait Frame (Alternating B&W / Color cards!) */}
                <div
                  className="absolute overflow-hidden bg-zinc-900"
                  style={{
                    top: '15%',
                    bottom: '22%',
                    left: '14%',
                    right: '14%',
                  }}
                >
                  <img
                    src={imgUrl}
                    alt={coupleName}
                    className={`w-full h-full object-cover ${rawIdx % 2 === 0 ? 'grayscale contrast-110' : ''}`}
                    style={{
                      objectPosition: `${focalX}% ${focalY}%`,
                      transformOrigin: `${focalX}% ${focalY}%`,
                      transform: isFront ? `scale(${zoom / 100})` : undefined,
                    }}
                  />
                </div>

                {/* Bottom Couple Name & Date (Synced with selected headingFont) */}
                <div className="absolute left-4 right-11 bottom-3.5 text-center space-y-1" style={{ color: suitColor }}>
                  <div
                    className={`${fullViewport ? 'text-xl sm:text-2xl' : isMobile ? 'text-base' : 'text-xl'} font-normal tracking-[0.04em] truncate leading-tight`}
                    style={{ fontFamily: headingFont }}
                  >
                    {coupleName}
                  </div>
                  <div className="text-[6.5px] sm:text-[7.5px] font-mono uppercase tracking-[0.18em] opacity-65 truncate">
                    {eventDateFormatted}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Bottom Scroll Hint (Clean — Shuffle button removed) */}
        <div className="relative z-10 flex flex-col items-center gap-1.5 text-center mt-2">
          <span className="text-[9px] font-mono uppercase tracking-[0.22em] opacity-70">
            {studioName} • Scroll to Open Gallery
          </span>
          {footerAction || <ArrowDown className="w-3.5 h-3.5 opacity-75 animate-bounce" />}
        </div>
      </div>
    </div>
  );
}
