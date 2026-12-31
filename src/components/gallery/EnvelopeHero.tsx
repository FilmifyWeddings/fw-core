'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';

interface EnvelopeHeroProps {
  coverUrl: string;
  coupleName: string;
  studioName: string;
  eventDateFormatted: string;
  headingFont: string;
  envelopeColor?: string;
  textColor?: string;
  accentColor?: string;
  bgColor?: string;
  focalX?: number;
  focalY?: number;
  zoom?: number;
  isMobile?: boolean;
  fullViewport?: boolean;
  footerAction?: React.ReactNode;
}

const COTTON_PAPER_NOISE =
  "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 220 220' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='p'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.72' numOctaves='5' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3CfeComponentTransfer%3E%3CfeFuncR type='linear' slope='1.65' intercept='-0.32'/%3E%3CfeFuncG type='linear' slope='1.65' intercept='-0.32'/%3E%3CfeFuncB type='linear' slope='1.65' intercept='-0.32'/%3E%3C/feComponentTransfer%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23p)' opacity='1'/%3E%3C/svg%3E\")";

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

function isHexLight(hex?: string): boolean {
  if (!hex || !/^#[0-9A-Fa-f]{6}$/.test(hex)) return true;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 140;
}

export default function EnvelopeHero({
  coverUrl,
  coupleName,
  studioName,
  eventDateFormatted,
  headingFont,
  envelopeColor = '#969B86',
  textColor = '#272320',
  accentColor = '#52634F',
  bgColor = '#1C1C1F',
  focalX = 50,
  focalY = 22,
  zoom = 100,
  isMobile = false,
  fullViewport = false,
  footerAction,
}: EnvelopeHeroProps) {
  const runwayRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0); // 0 = open, 1 = sealed closed

  useEffect(() => {
    const runway = runwayRef.current;
    if (!runway) return;
    const scroller = getScrollParent(runway);

    const update = () => {
      if (scroller === window) {
        const runwayRect = runway.getBoundingClientRect();
        const scrolled = Math.max(0, -runwayRect.top);
        const totalTravel = Math.max(160, runway.offsetHeight - window.innerHeight);
        setProgress(Math.max(0, Math.min(1, scrolled / totalTravel)));
      } else {
        // Use unscaled offsetTop / scrollTop so CSS transform: scale() in Desktop preview stays 100% accurate!
        const el = scroller as HTMLElement;
        const scrolled = Math.max(0, el.scrollTop - runway.offsetTop);
        const totalTravel = Math.max(160, runway.offsetHeight - el.clientHeight);
        setProgress(Math.max(0, Math.min(1, scrolled / totalTravel)));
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

  // Phase 1 (0 -> 0.45): couple photo slides smoothly DOWN into the pocket
  const slideP = Math.max(0, Math.min(1, progress / 0.45));
  const easedSlide = 1 - Math.pow(1 - slideP, 3);
  const cardTranslateY = easedSlide * 88;

  // Phase 2 (0.38 -> 0.86): top flap folds smoothly from upright OPEN -> folded flat CLOSED
  const flapP = Math.max(0, Math.min(1, (progress - 0.38) / 0.48));
  const easedFlap =
    flapP < 0.5 ? 4 * flapP * flapP * flapP : 1 - Math.pow(-2 * flapP + 2, 3) / 2;
  const flapInFront = easedFlap >= 0.48;
  const flapScaleY = flapInFront
    ? (easedFlap - 0.48) / 0.52 // 0 -> 1 folding DOWN across the front pocket
    : 1 - easedFlap / 0.48; // 1 -> 0 lowering down to crease

  const envPaperColor =
    envelopeColor && envelopeColor !== '#E8DFD5' && envelopeColor !== '#FFFFFF'
      ? envelopeColor
      : '#969B86';
  const envTextColor = isHexLight(envPaperColor) ? textColor : '#F7F3EC';

  // Exact full-bleed stage height matching the parent scroll viewport
  const stageH = fullViewport
    ? 'h-[92vh] sm:h-[96vh]'
    : isMobile
      ? 'h-[580px]'
      : 'h-[620px]';
  const runwayH = fullViewport
    ? 'h-[195vh] sm:h-[210vh]'
    : isMobile
      ? 'h-[1120px]'
      : 'h-[1200px]';

  const envW = fullViewport
    ? 'w-[285px] sm:w-[400px] md:w-[440px]'
    : isMobile
      ? 'w-[238px]'
      : 'w-[360px]';
  const envH = fullViewport
    ? 'h-[200px] sm:h-[275px] md:h-[300px]'
    : isMobile
      ? 'h-[168px]'
      : 'h-[246px]';

  const paperTextureStyle: React.CSSProperties = {
    backgroundImage: COTTON_PAPER_NOISE,
    backgroundSize: '190px 190px',
  };

  // Pure percentage CSS clip-path polygons (100% immune to SVG pixel-coordinate bugs!)
  const flapPolyUp = 'polygon(0% 100%, 4% 88%, 45% 28%, 50% 24%, 55% 28%, 96% 88%, 100% 100%)';
  const linerPolyUp = 'polygon(5% 100%, 10% 87%, 46% 35%, 50% 31%, 54% 35%, 90% 87%, 95% 100%)';
  const flapPolyDown = 'polygon(0% 0%, 100% 0%, 96% 12%, 55% 70%, 50% 74%, 45% 70%, 4% 12%)';
  const pocketPoly = 'polygon(0% 100%, 0% 88%, 32% 46%, 40% 41%, 60% 41%, 68% 46%, 100% 88%, 100% 100%)';

  return (
    <div ref={runwayRef} className={`relative isolate z-0 shrink-0 w-full ${runwayH}`}>
      <div
        className={`sticky top-0 w-full ${stageH} flex flex-col items-center justify-center overflow-hidden ${
          fullViewport ? 'px-4 py-10' : isMobile ? 'px-4 py-6' : 'px-8 py-6'
        }`}
        style={{ backgroundColor: bgColor }}
      >
        <style>{`
          @keyframes envBgShake {
            0%, 100% { transform: scale(1.14) translate3d(-1.2%, 0, 0); }
            50% { transform: scale(1.17) translate3d(1.2%, -0.8%, 0); }
          }
        `}</style>

        {/* Same Couple Photo in B&W with Dreamy Motion-Blur & Subtle Shake */}
        <img
          src={coverUrl}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover grayscale contrast-115 blur-[3.5px] opacity-88 pointer-events-none"
          style={{
            objectPosition: `${focalX}% ${focalY}%`,
            animation: 'envBgShake 11s ease-in-out infinite',
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/26 via-black/14 to-black/48 pointer-events-none" />
        <div className="absolute inset-0 opacity-22 mix-blend-overlay pointer-events-none" style={paperTextureStyle} />

        {/* Centered 3D Handmade Cotton Paper Envelope */}
        <div className={`relative z-10 ${fullViewport ? 'mt-20 sm:mt-24' : isMobile ? 'mt-16' : 'mt-20'} ${envW} ${envH}`}>
          {/* Ground contact shadow */}
          <div className="absolute -inset-x-3 -bottom-4 h-12 rounded-full bg-black/45 blur-xl pointer-events-none" />

          {/* 1. Open Upright Back Flap (pure % clip-path — ZERO corner artifact!) */}
          {!flapInFront && (
            <div
              className="absolute left-0 right-0 -top-[88%] h-[88%] origin-bottom z-[4] pointer-events-none"
              style={{
                transform: `scaleY(${Math.max(0.01, flapScaleY)})`,
                filter: 'drop-shadow(0 -6px 14px rgba(0,0,0,0.28))',
              }}
            >
              {/* Outer sage paper rim */}
              <div
                className="absolute inset-0 overflow-hidden"
                style={{ backgroundColor: envPaperColor, clipPath: flapPolyUp }}
              >
                <div className="absolute inset-0 opacity-38 mix-blend-multiply" style={paperTextureStyle} />
              </div>
              {/* Inner botanical calla-lily artwork liner */}
              <div
                className="absolute inset-0 overflow-hidden"
                style={{ clipPath: linerPolyUp }}
              >
                <img
                  src="/images/envelope-lily-liner.jpg"
                  alt=""
                  aria-hidden="true"
                  className="w-full h-full object-cover object-center"
                />
                <div className="absolute inset-0 opacity-18 mix-blend-multiply" style={paperTextureStyle} />
              </div>
            </div>
          )}

          {/* 2. Envelope Back Wall */}
          <div
            className="absolute inset-0 rounded-[3px] shadow-[0_28px_60px_rgba(0,0,0,0.45),0_4px_12px_rgba(0,0,0,0.28)] overflow-hidden"
            style={{ backgroundColor: envPaperColor, filter: 'brightness(0.84)' }}
          >
            <img
              src="/images/envelope-lily-liner.jpg"
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover opacity-50 pointer-events-none"
            />
            <div className="absolute inset-0 shadow-[inset_0_16px_28px_rgba(0,0,0,0.3)] pointer-events-none" />
          </div>

          {/* 3. Sliding Couple Photo Card */}
          <div className="absolute left-[7%] right-[7%] -top-[58%] bottom-[8%] overflow-hidden z-10 pointer-events-none">
            <div
              className="w-full h-full bg-[#FCFBF9] shadow-[0_14px_30px_rgba(0,0,0,0.3)] p-1.5 sm:p-2 flex flex-col"
              style={{ transform: `translate3d(0, ${cardTranslateY}%, 0)` }}
            >
              <div className="relative flex-1 overflow-hidden bg-stone-900">
                <img
                  src={coverUrl}
                  alt={coupleName}
                  className="w-full h-full object-cover"
                  style={{
                    objectPosition: `${focalX}% ${Math.min(focalY, 26)}%`,
                    transformOrigin: `${focalX}% ${Math.min(focalY, 26)}%`,
                    transform: `scale(${zoom / 100})`,
                  }}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/22 via-transparent to-black/10 pointer-events-none" />
              </div>
            </div>
          </div>

          {/* 4. Envelope Front Pocket (Left/Right folded flaps + Rounded Trapezoid Body) */}
          <div className="absolute inset-0 z-20 pointer-events-none overflow-hidden rounded-[3px]">
            {/* Left Inner Fold Flap */}
            <div
              className="absolute inset-0"
              style={{
                backgroundColor: envPaperColor,
                clipPath: 'polygon(0% 0%, 52% 56%, 0% 100%)',
                filter: 'brightness(0.94)',
              }}
            >
              <div className="absolute inset-0 opacity-42 mix-blend-multiply" style={paperTextureStyle} />
              <div
                className="absolute inset-0"
                style={{
                  background: 'linear-gradient(125deg, rgba(0,0,0,0.12) 0%, transparent 48%, rgba(255,255,255,0.14) 100%)',
                }}
              />
            </div>

            {/* Right Inner Fold Flap */}
            <div
              className="absolute inset-0"
              style={{
                backgroundColor: envPaperColor,
                clipPath: 'polygon(100% 0%, 100% 100%, 48% 56%)',
                filter: 'brightness(0.91)',
              }}
            >
              <div className="absolute inset-0 opacity-42 mix-blend-multiply" style={paperTextureStyle} />
              <div
                className="absolute inset-0"
                style={{
                  background: 'linear-gradient(235deg, rgba(0,0,0,0.16) 0%, transparent 48%, rgba(255,255,255,0.10) 100%)',
                }}
              />
            </div>

            {/* Rounded Front Trapezoid Pocket (pure % clip-path — ZERO corner artifact!) */}
            <div
              className="absolute inset-0"
              style={{
                filter: 'drop-shadow(0 -6px 10px rgba(0,0,0,0.22))',
              }}
            >
              <div
                className="absolute inset-0"
                style={{
                  backgroundColor: envPaperColor,
                  clipPath: pocketPoly,
                }}
              >
                <div className="absolute inset-0 opacity-45 mix-blend-multiply" style={paperTextureStyle} />
                <div
                  className="absolute inset-0"
                  style={{
                    background: 'linear-gradient(180deg, rgba(255,255,255,0.20) 0%, rgba(0,0,0,0.01) 50%, rgba(0,0,0,0.14) 100%)',
                  }}
                />
              </div>
            </div>

            {/* Couple Name & Studio Signature sitting cleanly on front pocket */}
            <div
              className="absolute left-0 right-0 bottom-0 flex flex-col items-center justify-end pb-4 sm:pb-6 px-4 text-center"
              style={{ color: envTextColor }}
            >
              <span
                className="w-5 h-px mb-1.5 opacity-55 block"
                style={{ backgroundColor: accentColor || envTextColor }}
              />
              <h2
                className={`${fullViewport ? 'text-xl sm:text-2xl md:text-3xl' : isMobile ? 'text-base' : 'text-2xl'} font-normal tracking-[0.04em] leading-tight truncate max-w-full drop-shadow-2xs`}
                style={{ fontFamily: headingFont }}
              >
                {coupleName}
              </h2>
              <span className="text-[7px] sm:text-[9px] font-mono uppercase tracking-[0.22em] opacity-75 mt-0.5 block truncate max-w-full">
                {eventDateFormatted}
              </span>
            </div>
          </div>

          {/* 5. Closing Front Flap (pure % clip-path, smoothly folds down WITH the gold wax seal attached to its center tip!) */}
          {flapInFront && (
            <div
              className="absolute left-0 right-0 top-0 h-[92%] origin-top z-30 pointer-events-none"
              style={{
                transform: `scaleY(${Math.max(0.01, flapScaleY)})`,
                filter: 'drop-shadow(0 12px 16px rgba(0,0,0,0.34)) drop-shadow(0 2px 4px rgba(0,0,0,0.22))',
              }}
            >
              <div
                className="absolute inset-0"
                style={{
                  backgroundColor: envPaperColor,
                  clipPath: flapPolyDown,
                }}
              >
                <div className="absolute inset-0 opacity-45 mix-blend-multiply" style={paperTextureStyle} />
                <div
                  className="absolute inset-0"
                  style={{
                    background: 'linear-gradient(180deg, rgba(255,255,255,0.22) 0%, rgba(0,0,0,0.02) 55%, rgba(0,0,0,0.18) 100%)',
                  }}
                />
              </div>

              {/* Exact User-Uploaded Transparent Gold Wax Seal (cache-busted v2) */}
              <img
                src="/images/gold-wax-seal-v2.png"
                alt=""
                aria-hidden="true"
                className={`absolute left-1/2 -translate-x-1/2 -translate-y-1/2 object-contain pointer-events-none ${
                  fullViewport ? 'w-16 h-16 sm:w-[74px] sm:h-[74px]' : isMobile ? 'w-11 h-11' : 'w-[60px] h-[60px]'
                }`}
                style={{
                  top: '70%',
                  filter: 'drop-shadow(0 8px 12px rgba(0,0,0,0.44)) drop-shadow(0 2px 3px rgba(0,0,0,0.3))',
                }}
              />
            </div>
          )}
        </div>

        {/* Clean Scroll Hint Below Envelope */}
        <div className="relative z-10 mt-6 sm:mt-8 flex flex-col items-center gap-1.5 text-white/90">
          <div className="w-24 h-[2px] rounded-full bg-white/25 overflow-hidden">
            <div
              className="h-full bg-amber-300 rounded-full"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </div>
          <span className="text-[9px] sm:text-[10px] font-mono uppercase tracking-[0.24em] drop-shadow-xs">
            {progress >= 0.85 ? 'Sealed — Open Gallery' : 'Scroll to Open Gallery'}
          </span>
          <span
            className="text-[11px] sm:text-xs tracking-[0.06em] opacity-85 drop-shadow-xs"
            style={{ fontFamily: headingFont }}
          >
            {studioName}
          </span>
          {footerAction || <ArrowDown className="w-3.5 h-3.5 opacity-80 animate-bounce" />}
        </div>
      </div>
    </div>
  );
}
