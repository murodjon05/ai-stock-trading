import type { AiRun, Decision, Order } from '../api/types'

export function makeDecision(overrides: Partial<Decision> = {}): Decision {
  return {
    id: 'dec-1',
    run_id: 'run-1',
    symbol: 'AAPL',
    action: 'BUY',
    proposed_notional: 500,
    confidence: 0.78,
    summary: 'Positive momentum and improving volume.',
    bullish_factors: ['Positive price momentum', 'Volume expansion'],
    bearish_factors: ['Short-term volatility remains elevated'],
    risks: ['Potential market-wide correction'],
    market_evidence: {
      market: {
        symbol: 'AAPL',
        price: 200.5,
        change_percentage: 1.25,
        rsi_14: 61.2,
        sma_20: 195.1,
        return_20d_percentage: 4.2,
        volume: 12_400_000,
        recent_news: [
          {
            headline: 'Apple announces a new product cycle',
            source: 'Example Wire',
            created_at: '2026-11-05T12:00:00Z',
          },
        ],
      },
      risk_limits: {
        max_position_percentage: '0.2',
        independent_risk_check: 'approved',
      },
    },
    risk_status: 'approved',
    risk_reason: 'Approved by the independent risk engine.',
    provider_id: 'deepseek',
    model_id: 'deepseek-chat',
    model_display_name: 'DeepSeek',
    created_at: '2026-11-06T15:00:00Z',
    ...overrides,
  }
}

export function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'order-1',
    alpaca_order_id: 'alpaca-1',
    client_order_id: 'ai-run-1-00-AAPL-buy',
    run_id: 'run-1',
    decision_id: 'dec-1',
    symbol: 'AAPL',
    side: 'BUY',
    quantity: 5,
    notional: 500,
    order_type: 'market',
    status: 'filled',
    filled_avg_price: 200.5,
    filled_quantity: 5,
    realized_pl: null,
    realized_pl_percentage: null,
    submitted_at: '2026-11-06T15:00:02Z',
    filled_at: '2026-11-06T15:00:04Z',
    created_at: '2026-11-06T15:00:01Z',
    error_message: null,
    ...overrides,
  }
}

export function makeRun(overrides: Partial<AiRun> = {}): AiRun {
  return {
    id: 'run-1',
    trigger_type: 'cron',
    scheduled_at: '2026-11-06T15:00:00Z',
    started_at: '2026-11-06T15:00:01Z',
    completed_at: '2026-11-06T15:00:09Z',
    status: 'completed',
    market_status: 'open',
    symbols_analyzed: ['AAPL', 'MSFT'],
    market_assessment: 'Cautiously bullish.',
    portfolio_assessment: 'Exposure is within limits.',
    model: {
      provider_id: 'deepseek',
      model_id: 'deepseek-chat',
      display_name: 'DeepSeek',
    },
    error_message: null,
    created_at: '2026-11-06T15:00:01Z',
    decisions: [
      makeDecision(),
      makeDecision({
        id: 'dec-2',
        symbol: 'MSFT',
        action: 'HOLD',
        proposed_notional: 0,
        confidence: 0.65,
        summary: 'Wait for confirmation.',
        risk_status: 'hold',
        risk_reason: 'No trade proposed.',
      }),
    ],
    orders: [makeOrder()],
    ...overrides,
  }
}
