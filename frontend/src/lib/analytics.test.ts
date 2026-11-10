import { describe, expect, it } from 'vitest'
import type { AccountSummary, Candle, HistoryPoint, Position, TradingConfig } from '../api/types'
import { makeOrder } from '../test/fixtures'
import {
  computeHistoryStats,
  computeRiskUsage,
  computeTechnicals,
  computeTradeStats,
} from './analytics'

describe('computeTradeStats', () => {
  it('summarizes fills, realized outcomes and notional', () => {
    const stats = computeTradeStats([
      makeOrder({ id: 'buy', side: 'BUY', notional: 500, status: 'filled' }),
      makeOrder({
        id: 'win',
        side: 'SELL',
        notional: 300,
        status: 'filled',
        realized_pl: 40,
        realized_pl_percentage: 8,
      }),
      makeOrder({
        id: 'loss',
        side: 'SELL',
        notional: 200,
        status: 'filled',
        realized_pl: -10,
        realized_pl_percentage: -2,
      }),
      makeOrder({ id: 'rejected', status: 'rejected', side: 'SELL' }),
    ])

    expect(stats.total).toBe(4)
    expect(stats.filled).toBe(3)
    expect(stats.fillRate).toBe(75)
    expect(stats.realizedPl).toBe(30)
    expect(stats.wins).toBe(1)
    expect(stats.losses).toBe(1)
    expect(stats.winRate).toBe(50)
    expect(stats.buyNotional).toBe(500)
    expect(stats.sellNotional).toBe(500)
  })
})

describe('computeHistoryStats', () => {
  it('computes returns, drawdown and day counts', () => {
    const points: HistoryPoint[] = [
      makeHistoryPoint({ captured_at: '2026-11-01T15:00:00Z', equity: 100, daily_return_percentage: 0 }),
      makeHistoryPoint({ captured_at: '2026-11-02T15:00:00Z', equity: 110, daily_return_percentage: 10 }),
      makeHistoryPoint({ captured_at: '2026-11-03T15:00:00Z', equity: 105, daily_return_percentage: -4.5 }),
      makeHistoryPoint({ captured_at: '2026-11-04T15:00:00Z', equity: 120, daily_return_percentage: 14.3 }),
    ]

    const stats = computeHistoryStats(points)
    expect(stats).not.toBeNull()
    expect(stats?.returnPercentage).toBeCloseTo(20)
    expect(stats?.maxDrawdownPercentage).toBeCloseTo((5 / 110) * 100)
    expect(stats?.bestDayPercentage).toBe(14.3)
    expect(stats?.worstDayPercentage).toBe(-4.5)
    expect(stats?.positiveDays).toBe(2)
    expect(stats?.negativeDays).toBe(1)
    expect(stats?.snapshots).toBe(4)
  })
})

describe('computeTechnicals', () => {
  it('derives moving averages, RSI, returns and range from candles', () => {
    const candles = Array.from({ length: 60 }, (_, index) => makeCandle(index))
    const technicals = computeTechnicals(candles)

    expect(technicals).not.toBeNull()
    expect(technicals?.sma20).not.toBeNull()
    expect(technicals?.sma50).not.toBeNull()
    expect(technicals?.rsi14).toBe(100)
    expect(technicals?.return5d).toBeGreaterThan(0)
    expect(technicals?.week52High).toBe(59)
    expect(technicals?.week52Low).toBe(0)
    expect(technicals?.averageVolume20d).toBe(1000)
    expect(technicals?.relativeVolume).toBeCloseTo(1)
  })
})

describe('computeRiskUsage', () => {
  it('reports utilization against configured risk limits', () => {
    const usage = computeRiskUsage({
      config: makeConfig(),
      account: makeAccount({ equity: 100, long_market_value: 50, daily_return_percentage: -1 }),
      positions: [makePosition({ allocation_percentage: 50 })],
      peakEquity: 120,
    })

    expect(usage.map((item) => item.key)).toEqual([
      'exposure',
      'position',
      'positions',
      'daily-loss',
      'drawdown',
    ])
    expect(usage.find((item) => item.key === 'exposure')?.ratio).toBeCloseTo(50 / 75)
    expect(usage.find((item) => item.key === 'position')?.tone).toBe('negative')
    expect(usage.find((item) => item.key === 'daily-loss')?.value).toBe('1.00%')
    expect(usage.find((item) => item.key === 'drawdown')?.value).toBe('16.67%')
  })
})

function makeHistoryPoint(overrides: Partial<HistoryPoint> = {}): HistoryPoint {
  return {
    captured_at: '2026-11-01T15:00:00Z',
    equity: 100,
    cash: 100,
    invested_value: 0,
    daily_pl: 0,
    total_pl: 0,
    daily_return_percentage: 0,
    total_return_percentage: 0,
    spy_price: null,
    ...overrides,
  }
}

function makeCandle(index: number): Candle {
  return {
    time: new Date(Date.UTC(2026, 8, 1 + index)).toISOString(),
    open: index,
    high: index,
    low: index,
    close: index,
    volume: 1000,
  }
}

function makeAccount(overrides: Partial<AccountSummary> = {}): AccountSummary {
  return {
    equity: 100,
    last_equity: 100,
    cash: 50,
    buying_power: 100,
    portfolio_value: 100,
    long_market_value: 50,
    short_market_value: 0,
    currency: 'USD',
    status: 'ACTIVE',
    daily_pl: 0,
    daily_return_percentage: 0,
    total_pl: 0,
    total_return_percentage: 0,
    source: 'live',
    ...overrides,
  }
}

function makePosition(overrides: Partial<Position> = {}): Position {
  return {
    symbol: 'AAPL',
    company_name: 'Apple',
    quantity: 1,
    side: 'long',
    average_entry_price: 100,
    current_price: 100,
    market_value: 100,
    cost_basis: 100,
    unrealized_pl: 0,
    unrealized_pl_percentage: 0,
    allocation_percentage: 50,
    change_today_percentage: 0,
    ...overrides,
  }
}

function makeConfig(overrides: Partial<TradingConfig> = {}): TradingConfig {
  return {
    initial_equity_usd: '100.00',
    target_equity_usd: '120.00',
    target_period_days: 30,
    decision_interval_hours: 1,
    market_timezone: 'America/New_York',
    watchlist: ['AAPL'],
    max_position_percentage: '0.25',
    max_portfolio_exposure: '0.75',
    max_daily_loss_percentage: '0.02',
    max_drawdown_percentage: '0.10',
    max_open_positions: 6,
    max_order_notional_usd: '50.00',
    min_cash_reserve_percentage: '0.25',
    duplicate_order_window_minutes: 120,
    trading_enabled: true,
    last_cycle_at: null,
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-01T00:00:00Z',
    ...overrides,
  }
}
