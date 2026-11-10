export type RunStatus = 'running' | 'completed' | 'failed' | 'skipped'
export type TradeAction = 'BUY' | 'SELL' | 'HOLD'
export type RiskStatus = 'approved' | 'rejected' | 'hold'

export interface AccountSummary {
  equity: number
  last_equity: number
  cash: number
  buying_power: number
  portfolio_value: number
  long_market_value: number
  short_market_value: number
  currency: string
  status: string
  daily_pl: number
  daily_return_percentage: number
  total_pl: number
  total_return_percentage: number
  source: 'live' | 'snapshot'
  captured_at?: string
}

export interface Objective {
  initial_equity_usd: number
  target_equity_usd: number
  progress_percentage: number | null
  remaining_to_target: number | null
  target_period_days: number
  target_date: string | null
  days_remaining: number | null
}

export interface TradingStatus {
  enabled: boolean
  status: 'active' | 'paused'
  decision_interval_hours: number
  market_status: 'open' | 'closed' | 'unknown'
  market_open: boolean | null
  next_open: string | null
  next_close: string | null
  next_run_at: string | null
  last_execution_at: string | null
  last_successful_run_at: string | null
  last_failed_run_at: string | null
  active_run_id: string | null
  alpaca_connected: boolean
  alpaca_error: string | null
  llm_configured: boolean
  llm_error: string | null
  last_llm_failure_at: string | null
}

export interface LlmConfig {
  provider_id: string
  base_url: string
  model_id: string
  display_name: string
  api_key_secret_name: string
  credential_configured: boolean
  temperature: number
  max_output_tokens: number
  timeout_seconds: number
  is_active: boolean
  updated_at: string | null
}

export interface LastRunSummary {
  id: string
  status: RunStatus
  started_at: string
  completed_at: string | null
  model: string | null
  error_message: string | null
}

export interface DashboardSummary {
  account: AccountSummary | null
  objective: Objective
  trading: TradingStatus
  ai_model: LlmConfig | null
  latest_snapshot: { captured_at: string; total_equity: number } | null
  last_run: LastRunSummary | null
  server_time: string
}

export interface HistoryPoint {
  captured_at: string
  equity: number
  cash: number
  invested_value: number
  daily_pl: number
  total_pl: number
  daily_return_percentage: number
  total_return_percentage: number
  spy_price: number | null
}

export interface DashboardHistory {
  period: string
  points: HistoryPoint[]
  initial_equity: number | null
  target_equity: number | null
  benchmark: string
  has_data: boolean
}

export interface Position {
  symbol: string
  company_name: string
  quantity: number
  side: string
  average_entry_price: number
  current_price: number
  market_value: number
  cost_basis: number
  unrealized_pl: number
  unrealized_pl_percentage: number
  allocation_percentage: number
  change_today_percentage: number
}

export interface PositionsResponse {
  positions: Position[]
  count: number
  equity: number
  initial_equity: number | null
}

export interface Order {
  id: string
  alpaca_order_id: string | null
  client_order_id: string
  run_id: string
  decision_id: string | null
  symbol: string
  side: 'BUY' | 'SELL'
  quantity: number
  notional: number
  order_type: string
  status: string
  filled_avg_price: number | null
  filled_quantity: number | null
  realized_pl: number | null
  realized_pl_percentage: number | null
  submitted_at: string | null
  filled_at: string | null
  created_at: string
  error_message: string | null
}

export interface OrdersResponse {
  orders: Order[]
  count: number
  limit: number
  offset: number
}

export interface TradesResponse {
  trades: Order[]
  count: number
  limit: number
  offset: number
}

export interface HealthStatus {
  status: 'ok' | 'degraded' | string
  database: 'ok' | 'unconfigured' | 'error' | string
  timestamp: string
}

export interface ContextNewsItem {
  headline: string
  source: string
  created_at: string | null
}

export interface ContextSymbol {
  symbol?: string
  available?: boolean
  price?: number
  previous_close?: number
  change_percentage?: number
  day_high?: number
  day_low?: number
  volume?: number
  sma_20?: number | null
  sma_50?: number | null
  rsi_14?: number | null
  return_5d_percentage?: number | null
  return_20d_percentage?: number | null
  average_volume_20d?: number | null
  relative_volume?: number | null
  recent_news?: ContextNewsItem[]
}

export interface MarketContextSnapshot {
  as_of?: string
  benchmark?: {
    symbol?: string
    price?: number | null
    change_percentage?: number | null
  }
  market_clock?: {
    is_open?: boolean
    next_close?: string | null
  }
  symbols?: Record<string, ContextSymbol>
  data_failures?: string[]
}

export interface MarketEvidence {
  market?: {
    symbol?: string
    available?: boolean
    price?: number
    previous_close?: number
    change_percentage?: number
    day_high?: number
    day_low?: number
    volume?: number
    sma_20?: number | null
    sma_50?: number | null
    rsi_14?: number | null
    return_5d_percentage?: number | null
    return_20d_percentage?: number | null
    average_volume_20d?: number | null
    relative_volume?: number | null
    recent_news?: Array<{
      headline: string
      source: string
      created_at: string | null
    }>
  }
  risk_limits?: Record<string, string | number | boolean>
}

export interface Decision {
  id: string
  run_id: string
  symbol: string
  action: TradeAction
  proposed_notional: number
  confidence: number
  summary: string
  bullish_factors: string[]
  bearish_factors: string[]
  risks: string[]
  market_evidence: MarketEvidence
  risk_status: RiskStatus
  risk_reason: string | null
  provider_id: string
  model_id: string
  model_display_name: string
  created_at: string
}

export interface AiRun {
  id: string
  trigger_type: 'cron' | 'manual'
  scheduled_at: string
  started_at: string
  completed_at: string | null
  status: RunStatus
  market_status: string | null
  symbols_analyzed: string[]
  market_assessment: string | null
  portfolio_assessment: string | null
  model: {
    provider_id: string | null
    model_id: string | null
    display_name: string | null
  }
  error_message: string | null
  created_at: string
  decisions: Decision[]
  orders: Order[]
  context_snapshot?: MarketContextSnapshot
}

export interface RunsResponse {
  runs: AiRun[]
  count: number
  limit: number
  offset: number
}

export interface Quote {
  symbol: string
  price: number
  bid: number
  ask: number
  open: number
  high: number
  low: number
  close: number
  previous_close: number
  change: number
  change_percentage: number
  volume: number
  timestamp: string | null
}

export interface QuotesResponse {
  quotes: Quote[]
  requested?: string[]
  missing?: string[]
}

export interface Candle {
  time: string
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export interface CandlesResponse {
  symbol: string
  timeframe: string
  bars: Candle[]
}

export interface TradingConfig {
  initial_equity_usd: string
  target_equity_usd: string
  target_period_days: number
  decision_interval_hours: number
  market_timezone: string
  watchlist: string[]
  max_position_percentage: string
  max_portfolio_exposure: string
  max_daily_loss_percentage: string
  max_drawdown_percentage: string
  max_open_positions: number
  max_order_notional_usd: string
  min_cash_reserve_percentage: string
  duplicate_order_window_minutes: number
  trading_enabled: boolean
  last_cycle_at: string | null
  created_at: string
  updated_at: string
}

export interface OrderFilters {
  symbol?: string
  side?: string
  status?: string
  start?: string
  end?: string
}

export interface ManualRunResult {
  status: string
  run_id: string
  message: string
  decision_count: number
  order_count: number
}
