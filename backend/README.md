# AI Stock Trading — Backend

Autonomous AI paper-trading backend built with FastAPI on Cloudflare Python Workers, Cloudflare D1, Alpaca Paper Trading, and a dynamic OpenAI-compatible LLM configuration stored in D1.

The application is **paper-trading only**. The Alpaca trading endpoint is a fixed constant and there is no live-trading fallback.

---

## Architecture

```text
backend/
├── migrations/
│   └── 0001_initial.sql          D1 schema + safe initial configuration
├── src/
│   ├── worker.py                 WorkerEntrypoint: ASGI fetch + scheduled Cron handler
│   ├── app.py                    FastAPI app, CORS, auth, error handling
│   ├── api/
│   │   ├── deps.py               Request-scoped env, D1 repositories, Alpaca client
│   │   ├── formatting.py         API serialization
│   │   └── routes/               health, dashboard, portfolio, market, AI, config, admin
│   ├── core/                     auth, errors, clocks, secrets, validation
│   ├── db/                       D1 wrapper + repository classes
│   ├── models/                   Pydantic config models and domain types
│   └── services/
│       ├── alpaca/client.py      Paper trading + IEX market data client
│       ├── llm/                  dynamic config, secret resolution, prompts, schemas, client
│       ├── market/               indicator calculations and compact market context
│       ├── risk/engine.py        independent risk engine
│       └── trading/              cycle orchestration, order idempotency, Cron scheduler
└── tests/                        unit and integration tests with fake D1/Alpaca/LLM
```

Key design decisions:

- The active LLM config is loaded from D1 at the start of every cycle. It is never cached in a Python global.
- Provider API keys live only in Worker Secrets. D1 stores an allowlisted secret alias such as `DEEPSEEK_API_KEY`.
- Every AI decision snapshots the provider, model ID, and display name used at that time.
- The LLM proposes trades; the independent risk engine decides whether they are permitted.
- Amounts are stored as decimal strings. Monies are never persisted as binary floats.
- Order submissions use deterministic client order IDs and are never blindly retried.
- Cron resolves every 30 minutes, but actual decision frequency comes from `trading_config.decision_interval_hours`.
- Market open/close is determined from Alpaca's clock, not hard-coded US hours.
- Failed, malformed, or incomplete LLM responses result in no orders.

---

## Requirements

- Python 3.13+
- [uv](https://docs.astral.sh/uv/)
- Node.js 20.19+ (for `pywrangler` / Wrangler)
- A Cloudflare account
- An Alpaca **paper** account
- An API key for at least one OpenAI-compatible LLM provider

---

## Local development

From `backend/`:

```bash
uv sync
cp .dev.vars.example .dev.vars
```

Fill in `.dev.vars` with local-only values:

- `API_AUTH_TOKEN`
- `ALPACA_API_KEY` / `ALPACA_SECRET_KEY` from Alpaca **paper**
- at least one provider key, e.g. `DEEPSEEK_API_KEY`

Apply the schema to the local D1 database:

```bash
npx wrangler d1 migrations apply ai-stock-trading --local
```

Start the Python Worker using the real Workers runtime:

```bash
uv run pywrangler dev
```

The API runs at `http://localhost:8787`.

Smoke test:

```bash
curl http://localhost:8787/api/health

curl \
  -H "X-API-Key: $API_AUTH_TOKEN" \
  http://localhost:8787/api/config/llm
```

Do not use Uvicorn as the production runtime. `pywrangler dev` uses workerd, which matches the deployment target.

### Worker entrypoint and FastAPI/ASGI

`src/worker.py` defines the Cloudflare `WorkerEntrypoint`. The `fetch` handler passes requests into FastAPI through the runtime's ASGI adapter, and the same class exposes `scheduled()` for Cron:

```python
class Default(WorkerEntrypoint):
    async def fetch(self, request):
        return await asgi.fetch(app, request, self.env, self.ctx)

    async def scheduled(self, controller, env=None, ctx=None):
        await run_scheduled_cycle(env or self.env, controller)
```

The fallback to `self.env` matters because the local scheduled-event harness can pass `env=None`, while production bindings are available through the entrypoint. `wrangler.jsonc` includes the required `python_workers` compatibility flag. Both HTTP and scheduled execution are tested in `pywrangler dev`.

### Test the scheduled handler locally

The local workerd harness does not automatically fire Cron schedules. Trigger it explicitly:

```bash
curl "http://localhost:8787/cdn-cgi/local/scheduled?format=json"
```

If trading is paused or the market is closed, the handler intentionally returns without starting a run. Scheduled-cycle tests can be run without real network calls:

```bash
uv run pytest tests/test_engine.py
```

---

## Cloudflare resources and configuration

### 1. Create the D1 database

```bash
npx wrangler d1 create ai-stock-trading
```

Copy the returned `database_id` into `wrangler.jsonc`:

```jsonc
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "ai-stock-trading",
    "database_id": "YOUR_REAL_DATABASE_ID"
  }
]
```

The binding name is `DB` and must stay that way. The backend uses parameterized prepared statements for every query.

### 2. Apply migrations

Local:

```bash
npx wrangler d1 migrations apply ai-stock-trading --local
```

Remote:

```bash
npx wrangler d1 migrations apply ai-stock-trading --remote
```

Migration files are version-controlled in `migrations/`. Never edit an applied migration in place; add a new numbered migration.

### 3. Worker Secrets

Required:

| Secret | Purpose |
| --- | --- |
| `API_AUTH_TOKEN` | Single-user bearer token used by the dashboard and admin endpoints |
| `ALPACA_API_KEY` | Alpaca paper account key |
| `ALPACA_SECRET_KEY` | Alpaca paper secret |
| `OPENAI_API_KEY` | OpenAI credential, if selected |
| `DEEPSEEK_API_KEY` | DeepSeek credential, if selected |
| `OPENROUTER_API_KEY` | OpenRouter credential, if selected |
| `ZAI_API_KEY` | Z.AI / GLM credential, if selected |
| `CUSTOM_LLM_API_KEY` | Generic custom-provider credential |

Set secrets interactively (recommended), or through the Cloudflare dashboard:

```bash
npx wrangler secret put API_AUTH_TOKEN
npx wrangler secret put ALPACA_API_KEY
npx wrangler secret put ALPACA_SECRET_KEY
npx wrangler secret put DEEPSEEK_API_KEY
```

Changing a Worker Secret publishes a new Worker version but requires no source-code changes.

The provider API key is never stored in D1. `llm_config.api_key_secret_name` must be exactly one of the approved aliases above. Arbitrary environment-variable access is rejected.

### 4. Public vars

`wrangler.jsonc` currently contains local development values. For production, update:

```jsonc
"vars": {
  "ENVIRONMENT": "production",
  "FRONTEND_ORIGINS": "https://ai-stock-trading-api.your-subdomain.workers.dev"
}
```

`FRONTEND_ORIGINS` is a comma-separated exact allowlist. Wildcard CORS is not used in production.

### 5. Cron trigger

The included trigger is:

```jsonc
"triggers": {
  "crons": ["*/30 * * * 2-6"]
}
```

Cloudflare Cron uses UTC and numbers Sunday as `1`, so `2-6` means Monday through Friday. The 30-minute cadence is only scheduler resolution. The backend checks `trading_config.decision_interval_hours` (1 or 2 hours in the default experiment) before starting a cycle, and uses Alpaca's market clock to skip holidays, weekends, and closed sessions.

---

## Dynamic LLM configuration

Configuration lives in the singleton row `llm_config.id = 1`. The backend re-reads it on every trading cycle.

Inspect current configuration:

```bash
npx wrangler d1 execute ai-stock-trading --remote --command \
  "SELECT provider_id, base_url, model_id, display_name, api_key_secret_name, temperature, max_output_tokens, timeout_seconds, is_active, updated_at FROM llm_config WHERE id = 1;"
```

You can also use the **Cloudflare D1 Console** in the dashboard and run the same SQL.

### Switch to DeepSeek

```sql
UPDATE llm_config
SET
    provider_id = 'deepseek',
    base_url = 'https://api.deepseek.com/v1',
    model_id = 'deepseek-chat',
    display_name = 'DeepSeek Chat',
    api_key_secret_name = 'DEEPSEEK_API_KEY',
    temperature = 0.2,
    max_output_tokens = 1800,
    timeout_seconds = 60,
    is_active = 1,
    updated_at = CURRENT_TIMESTAMP
WHERE id = 1;
```

Make sure `DEEPSEEK_API_KEY` exists as a Worker Secret.

### Switch to OpenRouter

```sql
UPDATE llm_config
SET
    provider_id = 'openrouter',
    base_url = 'https://openrouter.ai/api/v1',
    model_id = 'deepseek/deepseek-chat',
    display_name = 'DeepSeek via OpenRouter',
    api_key_secret_name = 'OPENROUTER_API_KEY',
    temperature = 0.2,
    max_output_tokens = 1800,
    timeout_seconds = 90,
    is_active = 1,
    updated_at = CURRENT_TIMESTAMP
WHERE id = 1;
```

### Switch to OpenAI

```sql
UPDATE llm_config
SET
    provider_id = 'openai',
    base_url = 'https://api.openai.com/v1',
    model_id = 'gpt-4.1-mini',
    display_name = 'OpenAI GPT-4.1 mini',
    api_key_secret_name = 'OPENAI_API_KEY',
    temperature = 0.2,
    max_output_tokens = 1800,
    timeout_seconds = 60,
    is_active = 1,
    updated_at = CURRENT_TIMESTAMP
WHERE id = 1;
```

### Switch to Z.AI / GLM

```sql
UPDATE llm_config
SET
    provider_id = 'zai',
    base_url = 'https://api.z.ai/api/paas/v4',
    model_id = 'glm-4.6',
    display_name = 'GLM 4.6',
    api_key_secret_name = 'ZAI_API_KEY',
    temperature = 0.2,
    max_output_tokens = 1800,
    timeout_seconds = 60,
    is_active = 1,
    updated_at = CURRENT_TIMESTAMP
WHERE id = 1;
```

### Custom OpenAI-compatible endpoint

```sql
UPDATE llm_config
SET
    provider_id = 'custom',
    base_url = 'https://llm.example.com/v1',
    model_id = 'your-model-id',
    display_name = 'Custom model',
    api_key_secret_name = 'CUSTOM_LLM_API_KEY',
    temperature = 0.1,
    max_output_tokens = 2000,
    timeout_seconds = 90,
    is_active = 1,
    updated_at = CURRENT_TIMESTAMP
WHERE id = 1;
```

Notes:

- Model IDs in these examples may change. Use the current model identifier from your provider.
- Base URLs must use HTTPS. Private, loopback, local, link-local, and reserved destinations are rejected. Userinfo, query strings, and URL fragments are rejected. The `/chat/completions` path is appended automatically unless already present.
- OpenAI reasoning models are sent `max_completion_tokens`; other providers receive `max_tokens`. A provider-specific failure is never silently retried against another model.
- You can test connectivity without trading:

```bash
curl -X POST \
  -H "X-API-Key: $API_AUTH_TOKEN" \
  https://your-worker.your-subdomain.workers.dev/api/admin/llm/test
```

- A model change affects the **next cycle**. Historical decisions retain their original model snapshots.

---

## Alpaca Paper Trading setup

1. Create an Alpaca account and open the **Paper Trading** dashboard.
2. Generate paper-trading API keys. Do not use live keys.
3. Use an Alpaca paper account with a **$100,000** starting balance (the Alpaca paper default) and confirm it matches `trading_config.initial_equity_usd`. If you use a different balance, update the initial equity in D1 before enabling trading. The backend never fabricates or overrides the account balance. The current default objective is **$100,000 → $120,000 over 30 days**. Trading continues after the milestone; it is not a stop condition.
4. Store the paper keys as `ALPACA_API_KEY` and `ALPACA_SECRET_KEY`.
5. Verify:

```bash
curl \
  -H "X-API-Key: $API_AUTH_TOKEN" \
  https://your-worker.your-subdomain.workers.dev/api/portfolio/account
```

The trading base is hard-coded to:

```text
https://paper-api.alpaca.markets
```

Market data uses:

```text
https://data.alpaca.markets
```

The Basic plan's IEX feed is used. The backend never accepts an endpoint from D1, an environment variable, the LLM, or the frontend.

### Starting-balance guard

When the app has no orders yet, `POST /api/admin/trading/resume` verifies the live paper-account equity against `trading_config.initial_equity_usd`. If the difference is greater than $1.00, resume is refused. This prevents enabling trading against an account whose balance does not match the configured objective.

After the first order exists, the guard no longer requires equity to equal the starting balance; real trading results are allowed to change equity.

---

## Trading engine

Each cycle:

1. Checks the kill switch, duplicate active run, market clock, and decision interval.
2. Fetches the actual Alpaca paper account, positions, and market clock.
3. Builds a compact market context from quotes, daily bars, indicators, and recent news.
4. Loads the active LLM configuration from D1 and resolves the allowlisted Worker Secret.
5. Sends one structured analysis request.
6. Validates the strict JSON decision schema, including BUY/SELL/HOLD semantics and duplicate symbols.
7. Runs the independent risk engine.
8. Persists **all** AI decisions, including HOLD and rejected proposals.
9. Submits only risk-approved orders to Alpaca paper trading.
10. Reconciles order states and saves portfolio/position snapshots.
11. Marks the run completed or failed and writes audit logs.

### Risk policy

The active limits are in `trading_config`:

- max allocation per stock
- max total portfolio exposure
- max daily loss
- max portfolio drawdown (using the highest recorded snapshot equity)
- max open positions
- max order notional
- minimum cash reserve
- no short selling
- no selling more than the held quantity
- regular market hours only
- duplicate symbol/side order suppression within the configured window

Any breach rejects the proposal and stores the reason. HOLD is always valid.

### Idempotency

- `decision_runs.run_key` has a unique constraint.
- An active/stale run check prevents overlapping cycles.
- `orders.client_order_id` has a unique constraint and is deterministic from run + decision index + symbol + side.
- Alpaca is checked by client order ID before submission.
- A timed-out/uncertain submission is reconciled, never blindly retried. If no broker order can be found, it is marked `submit_failed`.
- Duplicate detection also uses the configurable recent-order window.

### Kill switch

`trading_config.trading_enabled` is `0` by default. Use the dashboard or:

```bash
curl -X POST \
  -H "X-API-Key: $API_AUTH_TOKEN" \
  https://your-worker.your-subdomain.workers.dev/api/admin/trading/pause
```

The kill switch is re-read after the LLM call and before order submission, so pausing during a run prevents orders from that run.

---

## API

All routes except `/api/health` require:

```http
X-API-Key: <API_AUTH_TOKEN>
```

The dashboard uses this header. `Authorization: Bearer <token>` is also accepted.

| Method | Path |
| --- | --- |
| GET | `/api/health` (public) |
| GET | `/api/dashboard/summary` |
| GET | `/api/dashboard/history` |
| GET | `/api/portfolio/account` |
| GET | `/api/portfolio/positions` |
| GET | `/api/portfolio/orders` |
| GET | `/api/portfolio/trades` |
| GET | `/api/market/quote/{symbol}` |
| GET | `/api/market/quotes?symbols=AAPL,MSFT` |
| GET | `/api/market/candles/{symbol}` |
| GET | `/api/ai/decisions` |
| GET | `/api/ai/runs` |
| GET | `/api/ai/runs/{run_id}` |
| GET | `/api/config/llm` |
| GET | `/api/config/trading` |
| POST | `/api/admin/llm/test` |
| POST | `/api/admin/trading/run-once` |
| POST | `/api/admin/trading/pause` |
| POST | `/api/admin/trading/resume` |

`run-once` and `resume` require a JSON body:

```json
{ "confirm": true }
```

Configuration/admin endpoints never return API keys. The LLM config endpoint reports only the secret alias and whether that credential exists.

---

## Initial activation checklist

Do these in order:

1. Apply D1 migrations locally and remotely.
2. Set all required Worker Secrets.
3. Configure `llm_config` in D1 and select a provider whose secret is configured.
4. Review `trading_config` risk limits and watchlist.
5. Verify the Alpaca paper account works and its starting balance is $100,000.
6. Confirm the app is using only `paper-api.alpaca.markets`.
7. Test the LLM connection with `/api/admin/llm/test`.
8. Keep trading disabled until the checks pass.
9. When the US market is open, use the dashboard or API resume action. The server verifies the account and credential.
10. Optionally perform one manual cycle with confirmation.
11. Let the Cron trigger run.

Autonomous trading remains disabled by default until the authenticated resume action completes those checks.

### Useful D1 operations

Pause trading directly if the dashboard is unavailable:

```sql
UPDATE trading_config
SET trading_enabled = 0, updated_at = CURRENT_TIMESTAMP
WHERE id = 1;
```

Inspect latest runs:

```sql
SELECT id, status, started_at, completed_at, market_assessment, error_message
FROM decision_runs
ORDER BY started_at DESC
LIMIT 10;
```

Inspect decisions and risk results:

```sql
SELECT r.started_at, d.symbol, d.action, d.proposed_notional, d.confidence,
       d.risk_status, d.risk_reason
FROM ai_decisions d
JOIN decision_runs r ON r.id = d.run_id
ORDER BY d.created_at DESC
LIMIT 50;
```

Inspect orders:

```sql
SELECT created_at, symbol, side, quantity, notional, status,
       filled_avg_price, realized_pl, error_message
FROM orders
ORDER BY created_at DESC
LIMIT 50;
```

Change risk limits:

```sql
UPDATE trading_config
SET
    max_position_percentage = 0.15,
    max_portfolio_exposure = 0.70,
    max_daily_loss_percentage = 0.02,
    max_drawdown_percentage = 0.08,
    max_open_positions = 5,
    max_order_notional_usd = '1000.00',
    min_cash_reserve_percentage = 0.30,
    updated_at = CURRENT_TIMESTAMP
WHERE id = 1;
```

Change the watchlist (must be valid JSON):

```sql
UPDATE trading_config
SET
    watchlist = '["AAPL","MSFT","NVDA","AMZN","GOOGL","META"]',
    updated_at = CURRENT_TIMESTAMP
WHERE id = 1;
```

Change the objective:

```sql
UPDATE trading_config
SET
    initial_equity_usd = '100000.00',
    target_equity_usd = '120000.00',
    target_period_days = 30,
    updated_at = CURRENT_TIMESTAMP
WHERE id = 1;
```

The target is a milestone, not a stop condition. The engine will continue managing the portfolio after it is reached.

Change the decision interval from 1 hour to 2 hours:

```sql
UPDATE trading_config
SET decision_interval_hours = 2, updated_at = CURRENT_TIMESTAMP
WHERE id = 1;
```

Do not enable trading by editing D1 directly unless you have already verified the account and configuration. Prefer the authenticated resume endpoint, which performs the checks.

---

## Deploy the Worker

The frontend and API deploy together as one Worker: the Python Worker handles `/api/*`, and the built React app in `../frontend/dist` is served as static assets by the same Worker.

First-time setup:

```bash
cd frontend
npm ci
npm run build

cd ../backend
uv sync
npx wrangler login
npx wrangler d1 create ai-stock-trading
# update database_id in wrangler.jsonc
# also set ENVIRONMENT=production
npx wrangler d1 migrations apply ai-stock-trading --remote
uv run pywrangler deploy
```

`wrangler.jsonc` points `assets.directory` at `../frontend/dist`, uses `not_found_handling: "single-page-application"` for client-side routes, and `run_worker_first: ["/api/*"]` so API calls reach FastAPI. Rebuild the frontend before every deploy.

For Cloudflare Workers Builds, use one project with the repository root set to `backend`, this build command:

```bash
cd ../frontend && npm ci && npm run build
```

and this deploy command:

```bash
uv run pywrangler deploy
```

Do not set `VITE_API_BASE_URL` in the production build; the frontend then calls the API on the same origin. Keep it only for local development (`http://localhost:8787`).

The first deploy creates the Worker. Then add secrets:

```bash
npx wrangler secret put API_AUTH_TOKEN
npx wrangler secret put ALPACA_API_KEY
npx wrangler secret put ALPACA_SECRET_KEY
npx wrangler secret put DEEPSEEK_API_KEY   # or the provider you use
```

If your Wrangler version offers it, you can instead create the Worker and provide all secrets in one first deploy with `wrangler deploy --secrets-file`. Setting a Worker Secret publishes a new version but requires no source-code changes.

Then:

1. Confirm the Cron trigger is listed in the Worker dashboard.
2. Call `/api/health`.
3. Open the Worker URL and confirm the dashboard loads and can sign in.
4. Test the LLM connection and Alpaca account.
5. Resume trading only after the initial activation checklist passes.

Do not deploy this backend as a normal Uvicorn container. The required target is Cloudflare Python Workers.

---

## Cloudflare Access / authentication

The API is protected by a single-user `API_AUTH_TOKEN`; the dashboard prompts for it and keeps it in session storage. It is never embedded in the frontend build.

For an additional identity layer:

1. In Cloudflare Zero Trust, create an Access application for the Worker custom domain.
2. Add a single-email allow policy for your account.

Because the frontend and API share one origin, one Access policy covers both. The API is still protected independently by `API_AUTH_TOKEN`. Do not disable either layer without deciding explicitly.

Additional hardening:

- Use a long random `API_AUTH_TOKEN` (at least 32 bytes of randomness).
- Restrict `FRONTEND_ORIGINS` to the exact production origin if you ever separate the frontend.
- Keep all secrets in Worker Secrets.
- Do not add API keys to D1, the frontend, or logs.
- Review audit logs and run errors after enabling trading.

---

## Tests and checks

```bash
uv run pytest
uv run ruff check src tests
```

Tests use an in-memory D1-compatible fake, mocked LLM responses, and a fake Alpaca client. Automated tests never submit real orders or call a live provider.

Coverage includes:

- D1 repository behavior and uniqueness constraints
- dynamic LLM configuration and provider switching
- missing/invalid credentials
- strict BUY/SELL/HOLD parsing
- malformed AI output
- risk-limit enforcement
- duplicate execution and duplicate-order protection
- paper-account endpoint enforcement
- failed model requests producing no orders
- Cron interval and market-closed behavior
- pause/resume API checks

---

## Troubleshooting

**`No active LLM configuration` or missing secret**

Check:

```sql
SELECT * FROM llm_config WHERE id = 1;
```

Then set the referenced Worker Secret.

**`Alpaca rejected the configured paper-trading credentials`**

Make sure the keys are paper keys, not live keys. Re-generate them in the Alpaca paper dashboard and update the Worker Secrets.

**Resume rejects the starting balance**

The app is protecting against an account mismatch when no orders exist. Drift within 1% of the configured initial equity is accepted; larger differences require aligning the paper-account balance and `trading_config.initial_equity_usd`, or updating the objective in D1, then retrying resume. The default is a $100,000 account with a $120,000 milestone; migrations 0001 + 0002 set that objective.

**Cron runs but nothing happens**

Normal when trading is paused, the market is closed, or the decision interval has not elapsed. Check `audit_logs` and `decision_runs`. The 30-minute Cron is a wake-up signal, not a promise to trade every 30 minutes.

**Frontend CORS error**

Set `FRONTEND_ORIGINS` to the exact frontend origin, including the scheme, with no path or trailing slash, only if the frontend is served from a different origin. Redeploy the Worker after changing public vars.

**LLM test fails but the model should work**

Check the base URL, model ID, provider account access, and timeout. The app intentionally does not fall back to another model. A 401/403 means the credential is missing, invalid, or unauthorized for that model.

---

## Non-goals and safeguards

- No live trading.
- No short selling.
- No invented portfolio performance.
- No AI control over risk limits, secrets, endpoints, or configuration.
- No order submission on model/data/auth failure.
- No hidden chain-of-thought shown to the UI; the model returns a concise decision summary and explicit factors.
- No dashboard dependency for autonomous execution.

## Official references

- Cloudflare Python Workers: https://developers.cloudflare.com/workers/languages/python/
- FastAPI on Python Workers: https://developers.cloudflare.com/workers/languages/python/packages/fastapi/
- Query D1 from Python Workers: https://developers.cloudflare.com/d1/examples/query-d1-from-python-workers/
- Scheduled handler: https://developers.cloudflare.com/workers/runtime-apis/handlers/scheduled/
- D1 prepared statements: https://developers.cloudflare.com/d1/worker-api/prepared-statements/
- Worker secrets: https://developers.cloudflare.com/workers/configuration/secrets/
- Alpaca Paper Trading: https://docs.alpaca.markets/docs/paper-trading
- Alpaca Market Data: https://docs.alpaca.markets/docs/about-market-data-api
