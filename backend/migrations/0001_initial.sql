-- AI stock trading schema.
-- Monetary values are stored as decimal strings to avoid binary floating-point.
-- All timestamps are UTC ISO-8601 strings (or SQLite UTC timestamps for defaults).

CREATE TABLE IF NOT EXISTS llm_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    provider_id TEXT NOT NULL,
    base_url TEXT NOT NULL,
    model_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    api_key_secret_name TEXT NOT NULL CHECK (
        api_key_secret_name IN (
            'OPENAI_API_KEY',
            'DEEPSEEK_API_KEY',
            'OPENROUTER_API_KEY',
            'ZAI_API_KEY',
            'CUSTOM_LLM_API_KEY'
        )
    ),
    temperature REAL NOT NULL DEFAULT 0.2 CHECK (temperature >= 0 AND temperature <= 2),
    max_output_tokens INTEGER NOT NULL DEFAULT 1800 CHECK (max_output_tokens BETWEEN 64 AND 32000),
    timeout_seconds INTEGER NOT NULL DEFAULT 60 CHECK (timeout_seconds BETWEEN 5 AND 300),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS trading_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    initial_equity_usd TEXT NOT NULL,
    target_equity_usd TEXT NOT NULL,
    target_period_days INTEGER NOT NULL CHECK (target_period_days > 0),
    decision_interval_hours INTEGER NOT NULL DEFAULT 1 CHECK (decision_interval_hours BETWEEN 1 AND 24),
    market_timezone TEXT NOT NULL DEFAULT 'America/New_York',
    watchlist TEXT NOT NULL CHECK (json_valid(watchlist)),
    max_position_percentage REAL NOT NULL CHECK (max_position_percentage > 0 AND max_position_percentage <= 1),
    max_portfolio_exposure REAL NOT NULL CHECK (max_portfolio_exposure > 0 AND max_portfolio_exposure <= 1),
    max_daily_loss_percentage REAL NOT NULL CHECK (max_daily_loss_percentage > 0 AND max_daily_loss_percentage <= 1),
    max_drawdown_percentage REAL NOT NULL CHECK (max_drawdown_percentage > 0 AND max_drawdown_percentage <= 1),
    max_open_positions INTEGER NOT NULL CHECK (max_open_positions > 0),
    max_order_notional_usd TEXT NOT NULL,
    min_cash_reserve_percentage REAL NOT NULL CHECK (min_cash_reserve_percentage >= 0 AND min_cash_reserve_percentage <= 1),
    duplicate_order_window_minutes INTEGER NOT NULL DEFAULT 120 CHECK (duplicate_order_window_minutes BETWEEN 0 AND 1440),
    trading_enabled INTEGER NOT NULL DEFAULT 0 CHECK (trading_enabled IN (0, 1)),
    last_cycle_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS decision_runs (
    id TEXT PRIMARY KEY,
    run_key TEXT NOT NULL UNIQUE,
    trigger_type TEXT NOT NULL CHECK (trigger_type IN ('cron', 'manual')),
    scheduled_at TEXT NOT NULL,
    started_at TEXT NOT NULL,
    completed_at TEXT,
    status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'skipped')),
    market_status TEXT,
    symbols_analyzed TEXT NOT NULL DEFAULT '[]',
    market_assessment TEXT,
    portfolio_assessment TEXT,
    model_config_snapshot TEXT,
    context_snapshot TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_decision_runs_started_at ON decision_runs(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_decision_runs_status ON decision_runs(status);

CREATE TABLE IF NOT EXISTS ai_decisions (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES decision_runs(id) ON DELETE CASCADE,
    symbol TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('BUY', 'SELL', 'HOLD')),
    proposed_notional TEXT NOT NULL DEFAULT '0',
    confidence REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
    summary TEXT NOT NULL,
    bullish_factors TEXT NOT NULL DEFAULT '[]',
    bearish_factors TEXT NOT NULL DEFAULT '[]',
    risks TEXT NOT NULL DEFAULT '[]',
    market_evidence TEXT NOT NULL DEFAULT '{}',
    risk_status TEXT NOT NULL DEFAULT 'hold' CHECK (risk_status IN ('approved', 'rejected', 'hold')),
    risk_reason TEXT,
    provider_id TEXT NOT NULL,
    model_id TEXT NOT NULL,
    model_display_name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (run_id, symbol)
);

CREATE INDEX IF NOT EXISTS idx_ai_decisions_run_id ON ai_decisions(run_id);
CREATE INDEX IF NOT EXISTS idx_ai_decisions_symbol_created ON ai_decisions(symbol, created_at DESC);

CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    alpaca_order_id TEXT,
    client_order_id TEXT NOT NULL UNIQUE,
    run_id TEXT NOT NULL REFERENCES decision_runs(id) ON DELETE CASCADE,
    ai_decision_id TEXT REFERENCES ai_decisions(id) ON DELETE SET NULL,
    symbol TEXT NOT NULL,
    side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
    quantity TEXT NOT NULL,
    notional TEXT NOT NULL,
    order_type TEXT NOT NULL DEFAULT 'market',
    status TEXT NOT NULL,
    filled_avg_price TEXT,
    filled_quantity TEXT,
    cost_basis_price TEXT,
    realized_pl TEXT,
    realized_pl_pct TEXT,
    submitted_at TEXT,
    filled_at TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_run_id ON orders(run_id);
CREATE INDEX IF NOT EXISTS idx_orders_symbol_created ON orders(symbol, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_alpaca_order_id ON orders(alpaca_order_id);

CREATE TABLE IF NOT EXISTS portfolio_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT REFERENCES decision_runs(id) ON DELETE SET NULL,
    captured_at TEXT NOT NULL,
    total_equity TEXT NOT NULL,
    cash TEXT NOT NULL,
    buying_power TEXT NOT NULL,
    invested_value TEXT NOT NULL,
    daily_pl TEXT NOT NULL,
    total_pl TEXT NOT NULL,
    daily_return TEXT NOT NULL,
    total_return TEXT NOT NULL,
    spy_price TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_portfolio_snapshots_captured_at ON portfolio_snapshots(captured_at DESC);
CREATE INDEX IF NOT EXISTS idx_portfolio_snapshots_run_id ON portfolio_snapshots(run_id);

CREATE TABLE IF NOT EXISTS positions_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT REFERENCES decision_runs(id) ON DELETE SET NULL,
    captured_at TEXT NOT NULL,
    symbol TEXT NOT NULL,
    quantity TEXT NOT NULL,
    average_entry_price TEXT NOT NULL,
    current_price TEXT NOT NULL,
    market_value TEXT NOT NULL,
    unrealized_pl TEXT NOT NULL,
    unrealized_pl_percentage TEXT NOT NULL,
    allocation_percentage TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_positions_snapshots_run_id ON positions_snapshots(run_id);
CREATE INDEX IF NOT EXISTS idx_positions_snapshots_symbol_captured ON positions_snapshots(symbol, captured_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    level TEXT NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'warning', 'error', 'critical')),
    event_type TEXT NOT NULL,
    message TEXT NOT NULL,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    run_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_run_id ON audit_logs(run_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_event_type ON audit_logs(event_type);

INSERT INTO llm_config (
    id, provider_id, base_url, model_id, display_name, api_key_secret_name,
    temperature, max_output_tokens, timeout_seconds, is_active
) VALUES (
    1,
    'openrouter',
    'https://openrouter.ai/api/v1',
    'nvidia/nemotron-3-ultra-550b-a55b:free',
    'Nemotron 3 Ultra',
    'OPENROUTER_API_KEY',
    0.3,
    32000,
    180,
    1
);

INSERT INTO trading_config (
    id, initial_equity_usd, target_equity_usd, target_period_days,
    decision_interval_hours, market_timezone, watchlist,
    max_position_percentage, max_portfolio_exposure,
    max_daily_loss_percentage, max_drawdown_percentage,
    max_open_positions, max_order_notional_usd,
    min_cash_reserve_percentage, duplicate_order_window_minutes,
    trading_enabled
) VALUES (
    1,
    '15000.00',
    '20000.00',
    30,
    1,
    'America/New_York',
    '["AAPL","MSFT","NVDA","AMZN","GOOGL","META","JPM","COST"]',
    0.20,
    0.75,
    0.025,
    0.10,
    6,
    '1500.00',
    0.25,
    120,
    0
);
