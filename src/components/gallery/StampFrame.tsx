'use client';

import React, { useId, useLayoutEffect, useRef, useState } from 'react';

interface StampFrameProps {
  stampColor: string;
  padding?: number;
  holeRadius?: number;
  step?: number;
  children: React.ReactNode;
}

export default function StampFrame({
  stampColor,
  padding = 12,
  holeRadius = 4,
  step = 13,
  children,
}: StampFrameProps) {
  const maskId = useId().replace(/:/g, '');
  const innerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const totalPad = padding + holeRadius;

  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w > 0 && h > 0) setSize({ w, h });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const W = size.w;
  const H = size.h;

  // Symmetric perforation positions so all 4 corners are solid crisp square teeth
  const holesX: number[] = [];
  if (W > step * 1.5) {
    const innerSpan = W - step * 1.2;
    const count = Math.max(2, Math.round(innerSpan / step));
    const actualStep = innerSpan / (count - 1);
    const startX = (W - innerSpan) / 2;
    for (let i = 0; i < count; i++) holesX.push(startX + i * actualStep);
  }

  const holesY: number[] = [];
  if (H > step * 1.5) {
    const innerSpan = H - step * 1.2;
    const count = Math.max(2, Math.round(innerSpan / step));
    const actualStep = innerSpan / (count - 1);
    const startY = (H - innerSpan) / 2;
    for (let i = 0; i < count; i++) holesY.push(startY + i * actualStep);
  }

  return (
    <div
      ref={innerRef}
      className="relative inline-block"
      style={{ padding: `${totalPad}px` }}
    >
      {W > 0 && H > 0 ? (
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          <defs>
            <mask id={`stamp-mask-${maskId}`}>
              <rect x="0" y="0" width={W} height={H} fill="white" />
              {holesX.map((cx, i) => (
                <React.Fragment key={`hx-${i}`}>
                  <circle cx={cx} cy={0} r={holeRadius} fill="black" />
                  <circle cx={cx} cy={H} r={holeRadius} fill="black" />
                </React.Fragment>
              ))}
              {holesY.map((cy, i) => (
                <React.Fragment key={`hy-${i}`}>
                  <circle cx={0} cy={cy} r={holeRadius} fill="black" />
                  <circle cx={W} cy={cy} r={holeRadius} fill="black" />
                </React.Fragment>
              ))}
            </mask>
          </defs>
          <rect
            x="0"
            y="0"
            width={W}
            height={H}
            fill={stampColor}
            mask={`url(#stamp-mask-${maskId})`}
          />
        </svg>
      ) : (
        <div className="absolute inset-0 pointer-events-none" style={{ backgroundColor: stampColor }} />
      )}
      <div className="relative z-10">{children}</div>
    </div>
  );
}
