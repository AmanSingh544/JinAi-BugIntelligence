# jinAi

Bug Intelligence: an AI-powered browser observability and bug intelligence platform.

## Content

- Write the name as **jinAi** in the logo. The capitals in **BUG INTELLIGENCE** are part of the lockup.
- Severity is critical, high, medium or low. Status is open, resolved, ignored, AI Failed or dispatched.

## Visual foundations

- Two themes; **dark is the default**, light follows the user's choice or system setting.
- Page `th-bg`, panels `th-surface`, raised or hover layers `th-surface-2` and `th-surface-3`, edges `th-border`.
- Text `th-text`, secondary `th-text-2`, tertiary `th-text-3`.
- Actions and focus use `th-accent`, with `th-accent-2` on hover. State: `th-danger`, `th-success`, `th-warn`.
- Product type is small: 14px body, 12px for most supporting text. Mono for code.
- Cards use `radius-lg`; buttons and inputs `radius-md`.

## Brand colors

Two related sets exist. The logo image uses `magenta`, `violet`, `periwinkle`, `slate`, `gold`. The in-app wordmark (`JinniLogo`) uses `wordmark-pink`, `wordmark-purple`, `wordmark-indigo`, `wordmark-slate`. The product interface itself uses indigo (`th-accent`), not these.

## Logo and iconography

- Use `jinai-logo-transparent.png` for the lockup and `jinai-icon-transparent.svg` at small sizes. `jinai-logo.png` is the source image with a painted-in checkerboard.
- For loading states use `JinniLoader`.
- The app points to `/image.png`, which is not in the repository.
- The app uses lucide-react icons.

## Not synced

From `AmanSingh544/JinAi-BugIntelligence`, branch `18Jul2026`, commit `70f03da`.

- Font files: none in the repository. Inter and JetBrains Mono are named but not loaded, so fallbacks show unless installed.
- Extension icons: plain indigo squares, left out. `hero.png`, `react.svg`, `vite.svg` and `App.css` look like starter-template files, left out.
- Other components (NotificationBell, Pagination, SessionTimeline, VerifyEmailBanner) and page layouts: not built.
- Built components were bundled from `dashboard/src` with React 18; the app uses React 19.
