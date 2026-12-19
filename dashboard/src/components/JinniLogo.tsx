/**
 * jinAi logo (design system: JinniLogo + Logos asset group).
 *
 * - `full`   – the in-app text wordmark "jinAi" over "BUG INTELLIGENCE",
 *              coloured with the wordmark-* brand tokens. Default.
 * - `icon`   – the lamp-and-smoke mark (`/brand/jinai-icon.svg`) for small sizes,
 *              e.g. the collapsed sidebar.
 * - `lockup` – the full genie logo image (`/brand/jinai-logo.webp`). Designed for
 *              dark surfaces; `size` is its width.
 */
interface JinniLogoProps {
  size?: number;
  variant?: 'full' | 'icon' | 'lockup';
  className?: string;
}

const WORDMARK_FONT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';

export function JinniLogo({ size = 40, variant = 'full', className = '' }: JinniLogoProps) {
  const scale = size / 40;

  if (variant === 'icon') {
    return (
      <img
        src="/brand/jinai-icon.svg"
        alt="jinAi"
        width={size}
        height={size}
        className={className}
        style={{ display: 'block' }}
      />
    );
  }

  if (variant === 'lockup') {
    return (
      <img
        src="/brand/jinai-logo.webp"
        alt="jinAi Bug Intelligence"
        width={size}
        className={className}
        style={{ display: 'block', height: 'auto' }}
      />
    );
  }

  return (
    <div
      className={className}
      role="img"
      aria-label="jinAi Bug Intelligence"
      style={{ display: 'flex', alignItems: 'center', height: size * 1.8 }}
    >
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        marginLeft: 6 * scale,
        position: 'relative',
      }}>
        <span style={{
          fontFamily: WORDMARK_FONT,
          fontWeight: 800,
          fontSize: 35 * scale,
          letterSpacing: 2 * scale,
          lineHeight: 1.2,
          background: 'linear-gradient(90deg, var(--wordmark-pink) 0%, var(--wordmark-purple) 45%, var(--wordmark-indigo) 100%)',
          WebkitBackgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
          backgroundClip: 'text',
          whiteSpace: 'nowrap',
        }}>
          jinAi
        </span>
        <span style={{
          fontFamily: WORDMARK_FONT,
          fontWeight: 800,
          fontSize: 8 * scale,
          letterSpacing: 1 * scale,
          color: 'var(--wordmark-slate)',
          whiteSpace: 'nowrap',
          position: 'absolute',
          left: 10 * scale,
          bottom: -5.5 * scale,
        }}>
          BUG INTELLIGENCE
        </span>
      </div>
    </div>
  );
}

export default JinniLogo;
