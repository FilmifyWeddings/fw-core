'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import StampFrame from '@/components/gallery/StampFrame';

interface CinemaRevealHeroProps {
  coverUrl: string;
  coupleName: string;
  studioName: string;
  eventDateFormatted: string;
  headingFont: string;
  bgColor?: string;
  textColor?: string;
  accentColor?: string;
  stampColor?: string;
  focalX?: number;
  focalY?: number;
  zoom?: number;
  isMobile?: boolean;
  fullViewport?: boolean;
  footerAction?: React.ReactNode;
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

export default function CinemaRevealHero({
  coverUrl,
  coupleName,
  studioName,
  eventDateFormatted,
  headingFont,
  bgColor = '#FFFFFF',
  textColor = '#E0E7FF',
  accentColor = '#FFFFFF',
  stampColor = '#FFFFFF',
  focalX = 50,
  focalY = 22,
  zoom = 100,
  isMobile = false,
  fullViewport = false,
  footerAction,
}: CinemaRevealHeroProps) {
  const runwayRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0); // 0 -> 1 across all 3 scroll stages

  useEffect(() => {
    const runway = runwayRef.current;
    if (!runway) return;
    const scroller = getScrollParent(runway);

    const update = () => {
      if (scroller === window) {
        const r = runway.getBoundingClientRect();
        const scrolled = Math.max(0, -r.top);
        const total = Math.max(200, runway.offsetHeight - window.innerHeight);
        setProgress(Math.max(0, Math.min(1, scrolled / total)));
      } else {
        // Unscaled offsetTop / scrollTop so CSS transform: scale() in Desktop simulator works perfectly
        const el = scroller as HTMLElement;
        const scrolled = Math.max(0, el.scrollTop - runway.offsetTop);
        const total = Math.max(200, runway.offsetHeight - el.clientHeight);
        setProgress(Math.max(0, Math.min(1, scrolled / total)));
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

  // ── STAGE 1 (0 -> 0.58): Small centered color portrait smoothly zooms full-bleed into dramatic B&W
  const zoomP = Math.max(0, Math.min(1, progress / 0.58));
  const easedZoom = zoomP < 0.5 ? 4 * zoomP * zoomP * zoomP : 1 - Math.pow(-2 * zoomP + 2, 3) / 2;

  // ── STAGE 2 (0.56 -> 1.0): Full B&W dims slightly + center color StampFrame + bottom Date/Studio
  const revealP = Math.max(0, Math.min(1, (progress - 0.56) / 0.34));
  const easedReveal = 1 - Math.pow(1 - revealP, 3);

  const stageH = fullViewport ? 'h-[92vh] sm:h-[96vh]' : isMobile ? 'h-[580px]' : 'h-[620px]';
  const runwayH = fullViewport ? 'h-[210vh] sm:h-[225vh]' : isMobile ? 'h-[1180px]' : 'h-[1300px]';

  // Interpolate centered box dimensions cleanly from small portrait -> 100% full-bleed screen
  const smallW = fullViewport ? 22 : isMobile ? 44 : 20;
  const smallH = fullViewport ? 34 : isMobile ? 34 : 44;
  const curW = smallW + (100 - smallW) * easedZoom;
  const curH = smallH + (100 - smallH) * easedZoom;

  const backdropGrayscale = easedZoom;

  return (
    <div ref={runwayRef} className={`relative isolate z-0 shrink-0 w-full ${runwayH}`}>
      <div
        className={`sticky top-0 w-full ${stageH} flex items-center justify-center overflow-hidden`}
        style={{ backgroundColor: bgColor }}
      >
        {/* STAGE 1 & 2: Small Centered Box -> Slides 3x (Color/B&W/Color) -> Zooms to Full-Bleed B&W */}
        <div
          className="relative overflow-hidden shadow-[0_18px_48px_rgba(0,0,0,0.18)]"
          style={{
            width: `${curW}%`,
            height: `${curH}%`,
            borderRadius: `${(1 - easedZoom) * 2}px`,
          }}
        >
          {/* Base photo inside zooming frame */}
          <img
            src={coverUrl}
            alt={coupleName}
            className="w-full h-full object-cover"
            style={{
              objectPosition: `${focalX}% ${focalY}%`,
              filter: `grayscale(${backdropGrayscale}) contrast(${1 + backdropGrayscale * 0.12})`,
              transform: `scale(${zoom / 100 + easedZoom * 0.04})`,
              transition: 'filter 260ms ease',
            }}
          />

          {/* Soft cinematic scrim fades in during reveal */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: 'linear-gradient(to bottom, rgba(0,0,0,0.22) 0%, rgba(0,0,0,0.16) 45%, rgba(0,0,0,0.52) 100%)',
              opacity: easedReveal,
            }}
          />
        </div>

        {/* REVEAL OVERLAY: Top Couple Name + Center Scalloped Color Stamp + Bottom Date & Studio */}
        {revealP > 0.01 && (
          <div
            className="absolute inset-0 z-20 flex flex-col items-center justify-between py-6 sm:py-10 px-4 pointer-events-none"
            style={{ opacity: easedReveal }}
          >
            {/* Top Couple Name (Clean spacing below header, crisp white default) */}
            <div
              className={`w-full text-center ${
                fullViewport ? 'pt-12 sm:pt-16' : isMobile ? 'pt-9' : 'pt-12'
              }`}
              style={{
                transform: `translate3d(0, ${(1 - easedReveal) * -20}px, 0)`,
              }}
            >
              <h2
                className={`${
                  fullViewport
                    ? 'text-4xl sm:text-6xl md:text-7xl lg:text-8xl'
                    : isMobile
                      ? 'text-3xl'
                      : 'text-6xl'
                } font-normal uppercase tracking-[0.06em] leading-none drop-shadow-[0_4px_18px_rgba(0,0,0,0.45)] truncate`}
                style={{ fontFamily: headingFont, color: textColor || '#FFFFFF' }}
              >
                {coupleName}
              </h2>
            </div>

            {/* Center Full-Color Scalloped Postage Stamp Inset */}
            <div
              className="my-auto drop-shadow-[0_24px_44px_rgba(0,0,0,0.45)]"
              style={{
                transform: `scale(${0.86 + 0.14 * easedReveal})`,
              }}
            >
              <StampFrame
                stampColor={stampColor}
                padding={fullViewport ? 9 : isMobile ? 6 : 8}
                holeRadius={fullViewport ? 4.2 : isMobile ? 3.2 : 4}
                step={fullViewport ? 14 : isMobile ? 11 : 13}
              >
                <div
                  className={`${
                    fullViewport
                      ? 'w-[175px] sm:w-[225px] md:w-[260px]'
                      : isMobile
                        ? 'w-[138px]'
                        : 'w-[195px]'
                  } aspect-[3/3.6] overflow-hidden bg-stone-900`}
                >
                  <img
                    src={coverUrl}
                    alt={coupleName}
                    className="w-full h-full object-cover"
                    style={{
                      objectPosition: `${focalX}% ${focalY}%`,
                      transformOrigin: `${focalX}% ${focalY}%`,
                      transform: `scale(${zoom / 100})`,
                    }}
                  />
                </div>
              </StampFrame>
            </div>

            {/* Bottom Event Date & Studio Branding */}
            <div
              className="text-center space-y-1 text-white"
              style={{
                transform: `translate3d(0, ${(1 - easedReveal) * 20}px, 0)`,
              }}
            >
              <div
                className={`${fullViewport ? 'text-lg sm:text-2xl' : isMobile ? 'text-sm' : 'text-lg'} font-normal tracking-[0.06em] drop-shadow-sm`}
                style={{ fontFamily: headingFont }}
              >
                {eventDateFormatted}
              </div>
              <div className="text-[9px] sm:text-[10px] font-mono uppercase tracking-[0.26em] text-white/85">
                {studioName}
              </div>
              <div className="pt-1 pointer-events-auto">
                {footerAction || <ArrowDown className="w-3.5 h-3.5 mx-auto opacity-80 animate-bounce" />}
              </div>
            </div>
          </div>
        )}

        {/* Subtle Scroll Cue or Immediate Action (visible before Stage 2 reveal) */}
        {revealP <= 0.01 && (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2">
            {footerAction ? (
              <div className="pointer-events-auto">{footerAction}</div>
            ) : (
              progress < 0.25 && (
                <div className="flex flex-col items-center gap-1.5 text-zinc-500 pointer-events-none">
                  <span className="text-[8.5px] font-mono uppercase tracking-[0.24em]">
                    Scroll to Reveal
                  </span>
                  <ArrowDown className="w-3.5 h-3.5 opacity-60 animate-bounce" />
                </div>
              )
            )}
          </div>
        )}
      </div>
    </div>
  );
}
