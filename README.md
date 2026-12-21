# Bug Intelligence Platform

<p align="center">
  <img src="dashboard/public/brand/jinai-logo.webp" alt="jinAi Bug Intelligence" width="220" />
</p>

An AI-powered browser observability and bug intelligence platform. Install the Chrome extension on any website you're testing — errors are automatically captured, deduplicated, analyzed by AI, clustered, and dispatched to your issue tracker.

---

## Screenshots

The dashboard and extension follow the jinAi design system: dark theme by default (light theme supported), Inter / JetBrains Mono type, the `th-*` colour tokens, the jinAi wordmark and the lamp-ring loader. All screenshots are in [`docs/screenshots/`](docs/screenshots/).

### Sign in

| Dark (default) | Light |
|---|---|
| ![Login, dark](docs/screenshots/01-login-dark.png) | ![Login, light](docs/screenshots/02-login-light.png) |

### Dashboard

| Sidebar open | Sidebar collapsed |
|---|---|
| ![Dashboard overview](docs/screenshots/04-dashboard-sidebar-open.png) | ![Dashboard with collapsed sidebar](docs/screenshots/05-dashboard-sidebar-collapsed.png) |

| Light theme | Forgot password |
|---|---|
| ![Dashboard, light](docs/screenshots/06-dashboard-light.png) | ![Forgot password](docs/screenshots/03-forgot-password.png) |

### Phones and tablets

The dashboard works on any screen size. From 1024 px wide up (laptops and desktops) it looks and behaves exactly as above, with the docked sidebar you can drag to resize or collapse. Below 1024 px:

- the sidebar becomes a slide-in menu, opened from the ☰ button in the header and closed by tapping outside it, swiping it left, pressing Esc or choosing a page;
- the header keeps search and notifications, and the account avatar opens a menu with the theme switch, All projects and Sign out;
- lists stack into cards, row actions wrap under each item, pagination shows "3 / 22", and the bulk-action bar floats at the bottom of the screen;
- dialogs such as New project slide up from the bottom; notifications and search open full width;
- buttons and links get finger-sized tap areas on touch screens, and form fields use 16 px text so phones don't zoom in.

Motion is consistent across all sizes (sections and list items ease in, menus and sheets slide, the active sidebar item glides), and turns off for anyone whose device is set to reduce motion.

| Bugs on a phone | Menu | Bug detail |
|---|---|---|
| ![Bugs list on a phone](docs/screenshots/11-phone-bugs.png) | ![Slide-in menu on a phone](docs/screenshots/12-phone-menu.png) | ![Bug detail on a phone](docs/screenshots/13-phone-bug-detail.png) |

### Loading states

| Page loading overlay | Notifications loading |
|---|---|
| ![Page loading overlay](docs/screenshots/08-page-loading-overlay.png) | ![Notifications loading](docs/screenshots/07-notifications-loading.png) |

![Loading animation](docs/screenshots/10-loading-preview.gif)

Full-quality video: [`docs/screenshots/10-loading-video.mp4`](docs/screenshots/10-loading-video.mp4)

### Chrome extension popup

<img src="docs/screenshots/09-extension-popup.png" alt="Extension popup" width="320" />

---

## How It Works

```
Browser (extension)
  └─ captures errors, clicks, network calls, console logs
      └─ POST /api/v1/ingest/batch  (X-API-Key auth)
          └─ [ingest queue]  →  IngestWorker
              └─ saves events + session to DB
              └─ [error-detection queue]  →  ErrorDetectionWorker
                  └─ fingerprints + deduplicates (DB-level unique constraint)
                  └─ [ai-analysis queue]  →  AiAnalysisWorker
                      └─ checks Redis cache by fingerprint
                      └─ fetches last 20 session events from DB
                      └─ calls Claude Haiku → structured Bug record
                      └─ generates embedding
                      └─ [clustering queue]  →  ClusteringWorker
                          └─ pgvector KNN → assigns/creates ErrorCluster
                      └─ [rule-evaluation queue]  →  RuleEvaluationWorker
                          └─ evaluates project rules (severity, occurrences, unique users)
                          └─ on match → [dispatch queue]  →  DispatchWorker
                              └─ calls IntegrationProvider (Meridian / Jira / GitHub)
                              └─ retries with backoff [0s, 30s, 5m, 30m, 2h]
                              └─ dead after 5 attempts → DLQ
```

---

## Project Structure

```
Extension--/
├── backend/                  NestJS API + all workers
│   ├── prisma/
│   │   └── schema.prisma     Full DB schema (all tables)
│   ├── src/
│   │   ├── modules/
│   │   │   ├── auth/         JWT login/register + API key generation
│   │   │   ├── projects/     Project CRUD + API key rotation
│   │   │   ├── ingest/       POST /ingest/batch → BullMQ → IngestWorker
│   │   │   ├── errors/       ErrorDetectionWorker (fingerprint + dedup)
│   │   │   ├── ai-analysis/  AiAnalysisWorker + PromptService
│   │   │   ├── clustering/   ClusteringWorker (pgvector KNN)
│   │   │   ├── rules/        RuleEvaluationWorker + rule-evaluator
│   │   │   ├── integrations/ DispatchWorker + provider registry
│   │   │   │   └── providers/
│   │   │   │       ├── integration.interface.ts   IntegrationProvider interface
│   │   │   │       ├── integration.registry.ts    Provider registry
│   │   │   │       ├── meridian-3sc.provider.ts   ✅ Real implementation
│   │   │   │       ├── jira.provider.ts            🔲 Phase 2 stub
│   │   │   │       └── github.provider.ts          🔲 Phase 2 stub
│   │   │   ├── sessions/     GET /projects/:id/sessions
│   │   │   └── bugs/         GET/PATCH /projects/:id/bugs
│   │   └── shared/
│   │       ├── guards/       ApiKeyGuard + JwtAuthGuard
│   │       ├── prisma/       PrismaService (pg adapter)
│   │       └── redis/        Redis provider (ioredis)
│   └── .env.example
│
├── extension/                Chrome Extension (Manifest V3)
│   ├── public/manifest.json
│   └── src/
│       ├── background/service-worker.ts   Buffer + flush (5s / 20 events)
│       ├── content/
│       │   ├── shared.ts                  generateId, getSessionId, sendEvent, etc.
│       │   ├── error-tracker.ts           window.onerror + unhandledrejection
│       │   ├── network-tracker.ts         fetch + XHR intercept
│       │   ├── console-tracker.ts         console.log/warn/error intercept
│       │   └── dom-tracker.ts             clicks + SPA navigation
│       └── popup/App.tsx                  API key config + enable/pause toggle
│
├── dashboard/                React SPA (Vite)
│   └── src/
│       ├── pages/
│       │   ├── LoginPage.tsx
│       │   ├── ProjectsPage.tsx     Create projects, copy API key
│       │   ├── SessionsPage.tsx     Sessions list per project
│       │   ├── BugsPage.tsx         Bug list with severity/status filters
│       │   └── BugDetailPage.tsx    AI summary, root cause, steps, fix, stack trace
│       └── api.ts                   Typed API client
│
└── docker-compose.yml        PostgreSQL (pgvector) + Redis
```

---

## Getting Started

### Prerequisites

- Docker Desktop
- Node.js 20+
- Chrome browser

### 1. Start infrastructure

```bash
cd Extension--
docker compose up -d
```

This starts:
- PostgreSQL 16 with pgvector extension on port 5432
- Redis 7 on port 6379

### 2. Configure backend

```bash
cd backend
cp .env.example .env
```

Edit `.env` and fill in:

```env
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/bug_intelligence?schema=public"
REDIS_URL="redis://localhost:6379"
JWT_SECRET="your-long-random-secret"
ANTHROPIC_API_KEY="sk-ant-..."   # get from console.anthropic.com
```

### 3. Run database migrations

```bash
cd backend
npm install
npm run db:generate   # generates Prisma client
npm run db:migrate    # runs migrations (creates all tables)
```

### 4. Start the backend

```bash
npm run start:dev
```

API runs at `http://localhost:4000`. Swagger docs at `http://localhost:4000/api`.

### 5. Start the dashboard

```bash
cd dashboard
npm install
npm run dev
```

Dashboard runs at `http://localhost:5173`.

### 6. Create your first project

1. Open `http://localhost:5173` → register an account
2. Create a project — copy the API key shown (it's only shown once)
3. Note the project's API key: `bi_live_<64 hex chars>`

### 7. Install the Chrome extension

```bash
cd extension
npm install
npm run build        # outputs to extension/dist/
```

Then in Chrome:
1. Go to `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked** → select the `extension/dist/` folder
4. Click the Bug Intelligence icon in the toolbar
5. Paste your API key → click **Start Capture**

#### Debug build (verbose extension logging)

A normal build (`npm run build`) logs nothing to the browser console. When you need to see what the extension is doing (config sync, events buffered and flushed, replay, screenshots), make a debug build. It turns on the `[BugIntel]` log lines.

| Shell | Command (run inside `extension/`) |
|-------|-----------------------------------|
| macOS / Linux / Git Bash | `BI_DEBUG=1 npm run build` |
| Windows PowerShell | `$env:BI_DEBUG=1; npm run build; Remove-Item Env:BI_DEBUG` |
| Windows Command Prompt | `set BI_DEBUG=1&& npm run build&& set BI_DEBUG=` |

`BI_DEBUG=1 npm run dev` works the same way for the watch build.

After building, click the reload icon on the extension card in `chrome://extensions`, then reload the page you are testing. The logs show up in two places:

- **Page logs** (bridge, config received, replay start): open DevTools on the website being captured → **Console**.
- **Service worker logs** (config sync, buffering, flushes, uploads): `chrome://extensions` → Bug Intelligence → **Inspect views: service worker** → **Console**.

To go back to a quiet build, run `npm run build` again without `BI_DEBUG` and reload the extension.

> Never ship a debug build to customers. Page logs appear in their websites' DevTools, and the extension's console tracker records them as events.

Only the value `1` turns logging on. Anything else, or not setting it, gives the normal quiet build. Real failures (for example a failed upload) are still reported as warnings in the service worker console in both builds.

---

## Auth Model

```
Dashboard users  →  JWT (Bearer token)       login/register at /auth/*
Extension        →  Project API Key          X-API-Key header on /ingest/batch
Live updates     →  One-time stream ticket   POST /events/ticket, then GET /events/stream?ticket=
```

Browsers can't send an `Authorization` header when opening an event stream, so the dashboard never puts the login token in that URL (URLs end up in proxy and access logs). It exchanges the token for a random ticket that works once, within 30 seconds, and fetches a new one on every reconnect. `?token=` on the stream is no longer accepted.

The API key is the real security boundary. `allowed_origins` is a soft DX filter — set `block_unknown_origins: true` on a project to hard-enforce it.

API key format: `bi_live_{64 hex chars}` (256 bits of entropy). Only the SHA-256 hash is stored in the database. The raw key is shown once at creation.

Failed sign-ins are rate limited in Redis over a 15-minute window: 5 failures on one account lock that account's logins (HTTP 429, even with the right password) until the window ends, and 20 failures from one IP across any accounts block that IP. A successful login clears the account's counter.

### Workspaces, roles and team invitations

Every account gets its own **workspace** (a tenant) at sign-up and is its owner. Projects belong to a workspace, and everyone in a workspace can open every project in it, with the permissions of their role:

| Role | Can do |
|---|---|
| **Owner** | Everything, including changing or removing owners. A workspace always keeps at least one owner. |
| **Admin** | Create/delete projects, rotate API keys, manage rules, integrations, alert channels and the GitHub repository, and manage the team (invite, change roles, remove), except owners. |
| **Developer** | Work on bugs: assign, resolve, bulk-change status, dispatch, AI chat. |
| **Viewer** | Read-only. |

Everything is managed from the dashboard's **Team** page (sidebar, inside any project). No database editing is needed:

- **Invite by email:** admins and owners enter an email and a role. Only owners can invite another owner. The invitee gets an email with a link (`/invite?token=…`) that works only for that email address, once, for 7 days.
  - If email isn't set up (`SMTP_HOST` empty) or sending fails, the Team page says so and shows the link once so you can send it yourself.
- **Accepting:** the link shows the workspace, role and who invited them. Without an account they create one (the email is pre-filled) and land back on the invitation. If they're signed in as someone else, they're told to switch accounts.
- **Pending invitations:** listed on the Team page with expiry. *Resend* issues a new link (the old one stops working); *Revoke* cancels it.
- **Change role / remove:** admins and owners. Removing someone takes effect immediately: their API calls are refused, their open dashboard stops receiving live updates for that workspace, and bugs assigned to them in that workspace are unassigned.
- **Leave workspace:** anyone can leave. The last owner must first make someone else an owner.
- **Rename workspace:** admins and owners.

Safety limits: only a SHA-256 hash of each invite token is stored; at most 100 pending invitations per workspace; at most 30 invitation emails per workspace per hour (HTTP 429 after that). Every team change is written to the workspace's activity log (`member_invited`, `member_joined`, `member_role_changed`, `member_removed`, `member_left`, `member_invite_resent`, `member_invite_revoked`, `workspace_renamed`).

Someone in several workspaces sees all their projects on the Projects page, grouped by workspace. When creating a project they pick which workspace it goes in (`tenant_id` on `POST /projects`; without it, the first workspace where they're an owner or admin).

API (all under `/api/v1`, Bearer token):

| Method | Path | Who |
|---|---|---|
| GET | `/tenants` | your workspaces and your role in each |
| GET / PATCH | `/tenants/:tenantId` | any member / admin+ (rename) |
| GET | `/tenants/:tenantId/members` | any member |
| PATCH / DELETE | `/tenants/:tenantId/members/:userId` | admin+ (change role / remove); DELETE your own id to leave |
| GET / POST | `/tenants/:tenantId/invitations` | admin+ |
| POST | `/tenants/:tenantId/invitations/:id/resend` | admin+ |
| DELETE | `/tenants/:tenantId/invitations/:id` | admin+ |
| GET | `/invitations/:token` | public preview (404 invalid or used, 410 expired) |
| POST | `/invitations/:token/accept` | signed in as the invited email |

Invitation links use `DASHBOARD_URL`, so set it to the dashboard's public address in production.

### Platform administrators

Workspace roles (owner, admin, developer, viewer) only cover a customer's own projects. A few backend operations act on **every tenant at once**, so they are limited to *platform administrators* — the people who run this jinAi deployment:

| Endpoint | What it does |
|---|---|
| `POST /api/v1/system/retention/cleanup` | Runs the data-retention job for all projects right now |
| `GET /api/v1/system/metrics` | Platform-wide pipeline latency and queue depths |

#### How admin access is stored

Admin access is a flag on each user in the database (`User.is_platform_admin`). A request to an admin-only endpoint is allowed only when **both** are true:

1. The signed-in user's flag is set.
2. That user has **verified** their email.

Everyone else gets `403 Platform administrator access required`. The flag is read from the database on every request, so removing someone's access takes effect immediately, without waiting for their 15-minute token to expire.

Projects don't matter: an admin needs no project or tenant membership.

#### The first admin: `PLATFORM_ADMIN_EMAILS`

Nobody can grant admin in the app before an admin exists, so the backend environment variable `PLATFORM_ADMIN_EMAILS` creates the first one(s):

```env
PLATFORM_ADMIN_EMAILS="aman@yourcompany.com"
```

A listed email is promoted when it is a signed-up, verified account: either at backend startup, or the first time that person uses the app after verifying their email.

This only works during **initial setup**: while there are no admins yet, or while every admin came from this list and nobody has granted or removed an admin in the app. After the first grant or removal through the app, the list is ignored for good. That means:

- **Taking an email off the list does not remove that admin.** Remove them in the app.
- **Adding an email later does nothing.** Grant them in the app.
- **Email not signed up yet:** harmless. It is promoted once that person signs up and verifies, as long as setup is still in progress.
- **Unset or empty:** no one is promoted. The scheduled retention job still runs on its own.

Once your first admin exists you can clear the variable.

Where to set it:

| Setup | Where |
|---|---|
| Local dev (`npm run start:dev`) | `backend/.env` |
| Production (`docker-compose.prod.yml`) | `.env.production` (loaded whole into the backend container) |
| `docker-compose.yml` backend service | Shell env or a root `.env` file; the compose file passes `PLATFORM_ADMIN_EMAILS` through |

#### Managing admins (no restart needed)

In the dashboard, admins see a **Platform admins** link on the Projects page. It opens `/platform/admins`, which you can also open directly. The page lists the admins, adds one by email, removes one, and shows recent changes.

The same actions through the API (admins only):

| Endpoint | What it does |
|---|---|
| `GET /api/v1/platform/admins` | List admins |
| `POST /api/v1/platform/admins` `{ "email": "..." }` | Grant admin. `404` if no account uses the email, `400` if it isn't verified. Granting an existing admin is a no-op |
| `DELETE /api/v1/platform/admins/:userId` | Remove admin (`204`). `404` if the user isn't an admin |
| `GET /api/v1/platform/audit-log?limit=50` | Who granted, removed or bootstrapped whom, and when |

Rules:

- **The last admin can't be removed** (`409`), so you can't lock everyone out. Add another admin first.
- **Every change is logged** in the `PlatformAuditLog` table, including bootstrap promotions.
- **Recovery:** if every admin account is lost, an operator with database access can set `is_platform_admin = true` on a verified user.
- `GET /api/v1/auth/me` returns `isPlatformAdmin`.

Not admin-only: `GET /api/v1/system/health` is open to any signed-in user but only reports integrations, notification channels and failed deliveries for projects that user belongs to (or one project with `?projectId=`, which needs membership). The dashboard's **Health** page uses this.

---

## Adding a New Integration

To add Linear (or any other tracker), you need exactly **2 changes**:

**1. Create the provider** — `backend/src/modules/integrations/providers/linear.provider.ts`:

```typescript
import { Injectable } from '@nestjs/common';
import type { IntegrationProvider, BugReportPayload, JsonValue, TicketResult } from './integration.interface';

@Injectable()
export class LinearProvider implements IntegrationProvider {
  readonly id = 'linear';
  readonly name = 'Linear';

  async validateCredentials(config: Record<string, JsonValue>): Promise<boolean> {
    // validate API key against Linear API
  }

  async createTicket(payload: BugReportPayload, config: Record<string, JsonValue>): Promise<TicketResult> {
    // POST to Linear GraphQL API
  }
}
```

**2. Register it** — add to `integration.registry.ts`:

```typescript
constructor(meridian: MeridianProvider, jira: JiraProvider, github: GitHubProvider, linear: LinearProvider) {
  this.providers = new Map<string, IntegrationProvider>([
    [meridian.id, meridian],
    [jira.id, jira],
    [github.id, github],
    [linear.id, linear],   // ← add this
  ]);
}
```

And add `LinearProvider` to the `IntegrationsModule` providers array. That's it — the dispatch worker resolves providers by ID automatically.

---

## Key Design Decisions

### Deduplication

Errors are deduplicated at the DB level using a unique constraint:

```sql
UNIQUE (fingerprint, project_id, dedup_bucket)
-- dedup_bucket = date_trunc('hour', created_at)
```

The worker uses `INSERT ... ON CONFLICT DO NOTHING RETURNING id`. If the `RETURNING` result is empty, a duplicate was detected and processing stops — no distributed locks, no race conditions.

### AI Queue Payloads

The `ai-analysis` queue carries only IDs + fingerprint (not event data). The worker fetches context fresh from the DB at processing time. This keeps queue payloads ~200 bytes and durable across retries.

### Clustering

Each error gets a 1536-dim embedding. The clustering worker finds the nearest existing cluster centroid using pgvector cosine distance (`<=>`). If the distance is within the project's `clustering_threshold` (default 0.15), the error joins that cluster and the centroid is updated as a running mean. Otherwise a new cluster is created.

### Unique Users

"Unique users affected" is defined as `COUNT(DISTINCT session_id)` for a cluster within a time window — no PII required. Because duplicates of an error only bump `Error.occurrence_count`, every session that hits an error is recorded in the `ErrorSession` table (`error_id`, `session_id`, first/last seen), and the count is taken from there.

---

## Rule Engine (Phase 1)

Rules trigger automatic dispatch when conditions are met. Supported fields:

| Field | Source | Operators |
|---|---|---|
| `error.severity` | Bug severity | `=`, `>=` |
| `error.status_code` | Last API response status | `=`, `>=` |
| `cluster.occurrences` | ErrorCluster.occurrence_count | `>`, `>=` |
| `session.unique_users` | COUNT(DISTINCT session_id) in last 60 min | `>`, `>=` |

Example rule (create via DB or future Rules API):

```json
{
  "name": "Critical errors auto-dispatch",
  "conditions": {
    "all": [
      { "field": "error.severity", "op": ">=", "value": "high" },
      { "field": "cluster.occurrences", "op": ">", "value": 3 }
    ]
  },
  "action": "auto_dispatch"
}
```

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | ✅ | PostgreSQL connection string |
| `REDIS_URL` | ✅ | Redis connection string |
| `JWT_SECRET` | ✅ | Secret for signing dashboard JWTs |
| `AI_API_KEY` | ✅ | Key for any OpenAI-compatible AI provider (Gemini, OpenAI, OpenRouter, Groq, Anthropic's compat layer) |
| `AI_BASE_URL` | ❌ | Provider endpoint, e.g. `https://generativelanguage.googleapis.com/v1beta/openai/` for Gemini. Omit for OpenAI |
| `AI_MODELS` | ❌ | Comma-separated fallback chain for bug summaries, tried left to right |
| `AI_EMBEDDING_MODEL` | ❌ | Embedding model; enables semantic clustering and Similar bugs (e.g. `gemini-embedding-001`, `text-embedding-3-small`) |
| `AI_EMBEDDING_DIMENSIONS` | ❌ | Sent as `dimensions` on embedding requests (default `1536`, which the database requires). `0` omits it, for models that reject the parameter |
| `AI_TIMEOUT_MS` | ❌ | Per-request AI timeout before moving to the next model (default `30000`) |
| `PORT` | ❌ | Backend port (default: 4000) |
| `PLATFORM_ADMIN_EMAILS` | ❌ | Comma-separated emails that become the first platform admins during initial setup (ignored afterwards; admins are then managed in the app). See [Platform administrators](#platform-administrators) |
| `METRICS_TOKEN` | ❌ | Bearer token for `GET /api/v1/metrics`. Unset: only direct private-network requests (local Prometheus) can read metrics |

---

## Phase 2 (not yet built)

- Session replay (rrweb)
- Screenshot auto-capture
- Real Jira and GitHub provider implementations
- Nested rule conditions (`any` / `all`)
- Slack / email notification channel
- AI debug chat

# --------------------------------------------------------------------------------

# Your `docker-compose.yml` already includes both Prometheus and Grafana. Here is how to access them:

### 1. Start the services
From the project root (`Extension--`), run:

```powershell
docker compose up -d
```

This starts:
- **Prometheus** on port `9090`
- **Grafana** on port `3001`

---

### 2. Open the UIs

| Service | URL | Credentials |
|---------|-----|-------------|
| **Prometheus** | http://localhost:9090 | No login required |
| **Grafana** | http://localhost:3001 | `admin` / `admin` |

---

### 3. What to check

**Prometheus**
- Go to **Status → Targets** (`http://localhost:9090/targets`) to verify the backend scrape target is `UP`.
- Go to **Graph** to query metrics, e.g.:
  ```
  rate(http_requests_total[5m])
  ```

**Grafana**
- Your dashboards are provisioned from `./grafana/dashboards/`.
- Log in with `admin` / `admin`, then browse to **Dashboards** to see them.

---

### 4. If targets are down in Prometheus

Check that your backend is actually exposing metrics. From the machine running the backend:

```
curl http://localhost:4000/api/v1/metrics
```

If that errors out, the backend metrics endpoint isn't running, and Prometheus will show the target as `DOWN`.

**Who can read `/api/v1/metrics`:**

- **`METRICS_TOKEN` not set (default):** only direct requests from the same machine or a private network, such as the Prometheus container in `docker-compose.yml`. Requests that pass through a reverse proxy or load balancer (they carry `X-Forwarded-For`) get 403, so the endpoint is never public by accident.
- **`METRICS_TOKEN` set:** every request must send `Authorization: Bearer <token>`, from anywhere. Use this when Prometheus scrapes from another network or through a proxy, and uncomment the `authorization` block in `prometheus.yml`.

Requests are labelled by route template (e.g. `/api/v1/projects/:projectId/bugs`); URLs that match no route share the label `unmatched`.

---

### Note
Docker does not appear to be installed in this current environment, so you will need to run the `docker compose up -d` command on the machine where you have Docker Desktop installed.

# --------------------------------------------------------