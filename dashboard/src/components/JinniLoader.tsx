import { useId } from 'react';

/**
 * Animated loading indicator built from the jinAi logo (design system: JinniLoader).
 * `float` / `rise` (the genie) for full-page loading, `ring` / `fill` (the lamp) for
 * panels. Use the Button spinner inside buttons. Designed for dark surfaces.
 */
interface JinniLoaderProps {
  variant?: 'float' | 'rise' | 'ring' | 'fill';
  size?: number;
  label?: string;
  className?: string;
}

const BODY = 'M40 52C58 34 108 34 128 48C150 50 172 42 196 28C188 56 162 76 130 80C112 96 62 96 46 78C36 72 34 60 40 52Z';
const LID = 'M62 37C68 24 102 24 108 37Z';
const BASE = 'M72 90H102L116 108H58Z';
const HANDLE = 'M44 56C14 30 -6 58 16 74C26 81 38 79 46 72';

function LampShape() {
  return (
    <>
      <path d={BODY} />
      <path d={LID} />
      <circle cx="85" cy="19" r="7" />
      <path d={BASE} />
    </>
  );
}

function Lamp({ paint, handle = paint }: { paint: string; handle?: string }) {
  return (
    <>
      <g style={{ fill: paint }}><LampShape /></g>
      <path d={HANDLE} fill="none" style={{ stroke: handle }} strokeWidth="10" strokeLinecap="round" />
    </>
  );
}

export function JinniLoader({ variant = 'float', size, label = 'Loading', className = '' }: JinniLoaderProps) {
  const id = useId().replace(/:/g, '');
  const isGenie = variant === 'float' || variant === 'rise';
  const width = size ?? (isGenie ? 200 : 96);

  return (
    <div
      role="status"
      aria-label={label}
      className={`jinni-loader ${className}`}
      style={{ width, aspectRatio: isGenie ? '700 / 855' : '1' }}
    >
      {isGenie && (
        <>
          <img className={`jinni-loader__${variant}`} src="/brand/jinai-genie.webp" alt="" />
          <img src="/brand/jinai-lamp.webp" alt="" />
        </>
      )}
      {variant === 'ring' && (
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <defs>
            <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" style={{ stopColor: 'var(--periwinkle)' }} />
              <stop offset="1" style={{ stopColor: 'var(--magenta)' }} />
            </linearGradient>
          </defs>
          <g className="jinni-loader__ring" fill="none" stroke={`url(#${id}s)`} strokeWidth="6" strokeLinecap="round">
            <path d="M60 8A52 52 0 0 1 112 60" />
            <path d="M60 112A52 52 0 0 1 8 60" opacity=".4" />
          </g>
          <g transform="translate(27 38) scale(.34)">
            <Lamp paint="var(--gold)" />
          </g>
        </svg>
      )}
      {variant === 'fill' && (
        <svg viewBox="-8 -40 212 190" aria-hidden="true">
          <defs>
            <linearGradient id={`${id}f`} gradientUnits="userSpaceOnUse" x1="0" y1="20" x2="0" y2="110">
              <stop offset="0" style={{ stopColor: 'var(--magenta)' }} />
              <stop offset="1" style={{ stopColor: 'var(--periwinkle)' }} />
            </linearGradient>
            <clipPath id={`${id}c`}><LampShape /></clipPath>
          </defs>
          <Lamp paint="var(--th-surface-3)" handle="var(--gold)" />
          <g clipPath={`url(#${id}c)`}>
            <rect className="jinni-loader__fill" x="0" y="8" width="200" height="102" fill={`url(#${id}f)`} />
          </g>
        </svg>
      )}
    </div>
  );
}

export default JinniLoader;

/**
 * Page-level loading overlay: the page stays visible but dimmed behind a small
 * round badge with the lamp-ring loader, floating in the centre.
 */
export function JinniLoadingOverlay({ label = 'Loading' }: { label?: string }) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center animate-fade-in"
      style={{ background: 'color-mix(in srgb, var(--th-bg) 55%, transparent)', backdropFilter: 'blur(2px)' }}
    >
      <div className="w-24 h-24 rounded-full bg-th-surface border border-th shadow-2xl flex items-center justify-center">
        <JinniLoader variant="ring" size={72} label={label} />
      </div>
    </div>
  );
}
