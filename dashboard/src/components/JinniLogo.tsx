/**
 * jinAi logo: lamp, genie and the "jinAi / BUG INTELLIGENCE" lockup.
 *
 * One logo everywhere: `full` (default) renders the lockup image
 * (`/brand/jinai-logo.webp`); `size` is its height in px.
 * `icon` is the lamp-and-smoke mark (`/brand/jinai-icon.svg`), kept for
 * favicon-sized spots only; `size` is its width and height.
 */
interface JinniLogoProps {
  size?: number;
  variant?: 'full' | 'icon';
  className?: string;
}

/** Width / height of the lockup image. */
const LOCKUP_RATIO = 642 / 720;

export function JinniLogo({ size = 96, variant = 'full', className = '' }: JinniLogoProps) {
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
