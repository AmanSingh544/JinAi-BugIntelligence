/**
 * jinAi logo: lamp, genie and the "jinAi / BUG INTELLIGENCE" lockup.
 *
 * One logo everywhere: `full` (default) renders the lockup image
 * (`/brand/jinai-logo.webp`); `size` is its height in px.
 * `wordmark` is the text-only "jinAi / BUG INTELLIGENCE" mark for tight
 * horizontal spots like the sidebar; `size` 40 = 35px "jinAi" text.
 * `lamp` is the painted lamp from the logo, for the collapsed sidebar;
 * `size` is its width and height.
 * `icon` is the lamp-and-smoke mark (`/brand/jinai-icon.svg`), kept for
 * favicon-sized spots only; `size` is its width and height.
 */
interface JinniLogoProps {
  size?: number;
  variant?: 'full' | 'wordmark' | 'lamp' | 'icon';
  className?: string;
}

const WORDMARK_FONT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';

function Wordmark({ size, className }: { size: number; className: string }) {
  const scale = size / 40;
  return (
    <div
      className={className}
      role="img"
      aria-label="jinAi Bug Intelligence"
      style={{ display: 'flex', alignItems: 'center', height: size * 1.8 }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', marginLeft: 6 * scale, position: 'relative' }}>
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

/** Width / height of the lockup image. */
const LOCKUP_RATIO = 642 / 720;

export function JinniLogo({ size = 96, variant = 'full', className = '' }: JinniLogoProps) {
  if (variant === 'wordmark') return <Wordmark size={size} className={className} />;

  if (variant === 'lamp') {
    return (
      <img
        src="/brand/jinai-lamp-icon.webp"
        alt="jinAi"
        width={size}
        height={size}
        className={className}
        style={{ display: 'block' }}
      />
    );
  }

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

  return (
    <img
      src="/brand/jinai-logo.webp"
      alt="jinAi Bug Intelligence"
      width={Math.round(size * LOCKUP_RATIO)}
      height={size}
      className={className}
      style={{ display: 'block', objectFit: 'contain' }}
    />
  );
}

export default JinniLogo;
