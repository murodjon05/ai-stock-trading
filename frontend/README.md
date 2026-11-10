# AI Stock Trading — Frontend

A polished React dashboard for observing an autonomous AI paper-trading portfolio: live account state, performance against the configured equity milestone, individual stock charts, every AI decision, order history, and authenticated system controls.

The frontend is a **static application**. It contains no trading logic, no provider credentials, and no server-side secrets.

---

## Architecture

```text
frontend/
├── public/_headers               Security headers
├── src/
│   ├── api/
│   │   ├── client.ts             fetch wrapper, API token, typed errors
│   │   ├── queries.ts            TanStack Query hooks + polling
│   │   └── types.ts              API contracts
│   ├── auth/AuthContext.tsx      single-user session token gate
│   ├── components/
│   │   ├── AppShell.tsx          navigation, sidebar, topbar
│   │   ├── PerformanceChart.tsx  Recharts portfolio/SPY chart
│   │   ├── PriceChart.tsx        Lightweight Charts candles + volume + AI markers
│   │   ├── PositionsTable.tsx
│   │   ├── OrderTable.tsx
│   │   ├── RunCard.tsx
│   │   ├── DecisionCard.tsx      expandable AI evidence / risk details
│   │   └── ...                   dialogs, toasts, loading/error states
│   ├── pages/
│   │   ├── OverviewPage.tsx
│   │   ├── MarketsPage.tsx
│   │   ├── StockPage.tsx
│   │   ├── AiActivityPage.tsx
│   │   ├── OrdersPage.tsx
│   │   ├── SystemPage.tsx
│   │   └── LoginPage.tsx
│   └── lib/format.ts             currency, percentages, dates, relative time
└── src/test/                     Vitest setup and test fixtures
```

### Main dependencies

| Package | Role |
| --- | --- |
| React + TypeScript + Vite | Application and build tooling |
| TanStack Query | API fetching, caching, polling, mutations |
| Recharts | Portfolio performance and benchmark visualization |
| Lightweight Charts | Candlestick + volume stock charts |
| React Router | Overview, markets, instrument detail, activity, orders, system |
| Lucide React | Interface icons |
| Vitest + Testing Library | Component and API-client tests |

Styling is hand-written modern CSS with a dark financial-terminal design system and responsive layouts. No Tailwind runtime is required.

### Data rules

- All portfolio and historical values come from the backend/D1. There are no generated performance series.
- If there are no snapshots, the chart shows an honest empty state.
- AI decision summaries and supporting factors are displayed as escaped text. Hidden chain-of-thought is neither requested nor displayed.
- The SPY comparison is derived from the actual benchmark price stored with each portfolio snapshot and normalized to the first visible portfolio value.
- The dashboard labels stale snapshot fallback data if the live Alpaca account is temporarily unavailable.

---

## Requirements

- Node.js 20.19+ (Node 22/24 also supported)
- npm
- Running backend at the URL configured in `.env`

---

## Local setup

From `frontend/`:

```bash
npm install
cp .env.example .env
```

Set:

```dotenv
VITE_API_BASE_URL=http://localhost:8787
```

Start the backend separately (see `../backend/README.md`), then:

```bash
npm run dev
```

Open the Vite URL (normally `http://localhost:5173`).

### Signing in

The dashboard is protected by a single-user API token. Use the same value you configured as the backend's `API_AUTH_TOKEN` Worker Secret. The token is validated against `/api/config/llm` and stored only in that tab's `sessionStorage`; it is not embedded in the bundle, local storage, or URLs.

---

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Yes | Base URL of the deployed/backend Worker, e.g. `https://ai-stock-trading-api.example.workers.dev` |

**Important:** Vite exposes every `VITE_*` variable publicly in the generated JavaScript bundle. Never place an API key, Alpaca secret, provider credential, or other secret in a frontend environment variable.

No API keys belong on the frontend. The browser only receives public market/portfolio data and sanitized model metadata after proving possession of the API token.

---

## Commands

```bash
npm run dev          # Vite development server
npm run typecheck    # TypeScript strict check
npm run build        # typecheck + production build to dist/
npm run preview      # preview the production build
npm test             # Vitest component/API tests
npm run test:watch   # watch mode
```

---

## Tests

```bash
npm test
```

Tests cover:

- Order-ledger rendering and server-side filter interactions
- Loading, empty, and error states for AI activity and performance history
- AI decision expansion with factors, evidence, risk results, and untrusted headlines
- Login token validation and failure handling
- API client token header, 401 handling, and friendly network errors

The tests mock the HTTP boundary and never connect to Alpaca or an LLM. No real orders are possible from tests.

---

## Cloudflare Workers deployment

The frontend is built into `dist/` and deployed as static assets of the backend Worker, so the whole application is a single Cloudflare project. See the backend README for the full deploy commands.

1. Build the frontend from `frontend/`:

   ```bash
   npm run build
   ```

2. Deploy from `backend/`:

   ```bash
   uv run pywrangler deploy
   ```

The backend's `wrangler.jsonc` serves `../frontend/dist` with `not_found_handling: "single-page-application"` and routes `/api/*` to the Python Worker. Direct links such as `/stock/AAPL` and `/ai-activity` therefore work. Do not add a `/* /index.html 200` rule to `_redirects`; Cloudflare rejects it as an infinite loop.

Do not set `VITE_API_BASE_URL` for production: an empty value makes the frontend call the API on the same origin. Set it only for local development (for example `http://localhost:8787`).

### After deployment

The API and frontend share one origin, so CORS is not involved for production requests. If you expose them separately later, update the backend's `FRONTEND_ORIGINS` to the exact frontend origin, including the scheme, with no path or trailing slash.

Open the Worker URL, enter your `API_AUTH_TOKEN`, and confirm the dashboard can load `/api/health`, the configuration, and the portfolio summary.

CORS is an exact allowlist. Do not use `*` in production. The backend's development config allows `http://localhost:5173` by default; if Vite reports a different port, add that exact origin to the backend's `FRONTEND_ORIGINS` and restart it.

### Authentication

The dashboard requires the backend API token. For additional single-user protection, configure Cloudflare Access on the Worker/custom domain with an email allow policy for your account. The Worker API remains protected by the API token; if you also add Access to the Worker domain, requests must satisfy both layers.

---

## Feature map

| Page | Contents |
| --- | --- |
| Overview | Equity, P/L, cash, target progress, performance/SPY chart, positions, system pulse, latest AI runs |
| Markets | Watchlist breadth, movers, IEX quotes, current day ranges, links to instrument detail |
| Stock detail | Candlestick + volume chart, timeframes, position summary, average entry line, AI markers, decision history |
| AI activity | Chronological executions with model snapshot, assessments, every BUY/SELL/HOLD, evidence, risk outcomes, orders |
| Trading history | All app orders with symbol/side/status/date filters, fill prices, realized P/L |
| System | Pause/resume kill switch, confirmed manual run, model connectivity test, connection health, immutable risk/model configuration |

The dashboard never edits D1 model or risk configuration directly. Those changes are intentionally performed by an operator through the Cloudflare D1 Console, as documented in the backend README.

---

## Security notes

- Static hosting only; no server logic or secrets.
- API token is stored per browser tab in `sessionStorage` and sent via `X-API-Key`.
- 401 responses clear the session and return the user to the token screen.
- No credentials are logged.
- Market/AI content is rendered as text, never as HTML.
- The app cannot submit live trades: the backend is fixed to Alpaca Paper Trading.
