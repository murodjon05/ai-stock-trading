import type {
  AccountSummary,
  Candle,
  HistoryPoint,
  Order,
  Position,
  TradingConfig,
} from '../api/types'
import { formatPercent } from './format'

export interface TradeStats {
  total: number
  filled: number
  fillRate: number | null
  realizedPl: number
  wins: number
  losses: number
  winRate: number | null
  buyNotional: number
  sellNotional: number
  averageRealizedPercentage: number | null
}

export function computeTradeStats(orders: Order[]): TradeStats {
  const filled = orders.filter((order) => order.status.toLowerCase() === 'filled')
  const realized = orders.filter((order) => order.realized_pl !== null)
  const wins = realized.filter((order) => (order.realized_pl ?? 0) > 0)
  const losses = realized.filter((order) => (order.realized_pl ?? 0) < 0)
  const decided = wins.length + losses.length
  const realizedPl = realized.reduce((total, order) => total + (order.realized_pl ?? 0), 0)
  const realizedPercentages = realized
    .map((order) => order.realized_pl_percentage)
    .filter((value): value is number => value !== null && Number.isFinite(value))

  return {
    total: orders.length,
    filled: filled.length,
    fillRate: orders.length > 0 ? (filled.length / orders.length) * 100 : null,
    realizedPl,
    wins: wins.length,
    losses: losses.length,
    winRate: decided > 0 ? (wins.length / decided) * 100 : null,
    buyNotional: filled
      .filter((order) => order.side === 'BUY')
      .reduce((total, order) => total + order.notional, 0),
    sellNotional: filled
      .filter((order) => order.side === 'SELL')
      .reduce((total, order) => total + order.notional, 0),
    averageRealizedPercentage:
      realizedPercentages.length > 0
        ? realizedPercentages.reduce((total, value) => total + value, 0) /
          realizedPercentages.length
        : null,
  }
}

export interface HistoryStats {
  startEquity: number
  latestEquity: number
  returnPercentage: number
  maxDrawdownPercentage: number
  bestDayPercentage: number | null
  worstDayPercentage: number | null
  positiveDays: number
  negativeDays: number
  snapshots: number
}

export function computeHistoryStats(points: HistoryPoint[]): HistoryStats | null {
  if (!points.length) return null
  const startEquity = points[0].equity
  const latestEquity = points[points.length - 1].equity
  let peak = points[0].equity
  let maxDrawdownPercentage = 0
  const dailyReturns: number[] = []
  let positiveDays = 0
  let negativeDays = 0

  for (const point of points) {
    peak = Math.max(peak, point.equity)
    if (peak > 0) {
      maxDrawdownPercentage = Math.max(
        maxDrawdownPercentage,
        ((peak - point.equity) / peak) * 100,
      )
    }
    if (Number.isFinite(point.daily_return_percentage)) {
      dailyReturns.push(point.daily_return_percentage)
      if (point.daily_return_percentage > 0) positiveDays += 1
      if (point.daily_return_percentage < 0) negativeDays += 1
    }
  }

  return {
    startEquity,
    latestEquity,
    returnPercentage: startEquity > 0 ? ((latestEquity - startEquity) / startEquity) * 100 : 0,
    maxDrawdownPercentage,
    bestDayPercentage: dailyReturns.length ? Math.max(...dailyReturns) : null,
    worstDayPercentage: dailyReturns.length ? Math.min(...dailyReturns) : null,
    positiveDays,
    negativeDays,
    snapshots: points.length,
  }
}

export interface RiskUsage {
  key: string
  label: string
  value: string
  limit: string
  ratio: number
  tone: 'positive' | 'warning' | 'negative'
}

function riskTone(ratio: number): RiskUsage['tone'] {
  if (ratio >= 0.95) return 'negative'
  if (ratio >= 0.75) return 'warning'
  return 'positive'
}

export function computeRiskUsage({
  config,
  account,
  positions,
  peakEquity,
}: {
  config: TradingConfig | undefined
  account: AccountSummary | null | undefined
  positions: Position[]
  peakEquity?: number | null
}): RiskUsage[] {
  if (!config || !account) return []
  const equity = Math.max(account.equity, 1)
  const usage: RiskUsage[] = []

  const exposurePercentage = (account.long_market_value / equity) * 100
  const exposureLimit = Number(config.max_portfolio_exposure) * 100
  if (Number.isFinite(exposureLimit) && exposureLimit > 0) {
    const ratio = exposurePercentage / exposureLimit
    usage.push({
      key: 'exposure',
      label: 'Portfolio exposure',
      value: formatPercent(exposurePercentage, { signed: false, digits: 1 }),
      limit: `of ${formatPercent(exposureLimit, { signed: false, digits: 1 })} cap`,
      ratio,
      tone: riskTone(ratio),
    })
  }

  const largestPosition = positions.reduce(
    (largest, position) => Math.max(largest, position.allocation_percentage),
    0,
  )
  const positionLimit = Number(config.max_position_percentage) * 100
  if (Number.isFinite(positionLimit) && positionLimit > 0) {
    const ratio = largestPosition / positionLimit
    usage.push({
      key: 'position',
      label: 'Largest position',
      value: formatPercent(largestPosition, { signed: false, digits: 1 }),
      limit: `of ${formatPercent(positionLimit, { signed: false, digits: 1 })} cap`,
      ratio,
      tone: riskTone(ratio),
    })
  }

  const positionRatio = positions.length / config.max_open_positions
  usage.push({
    key: 'positions',
    label: 'Open positions',
    value: `${positions.length}`,
    limit: `of ${config.max_open_positions} allowed`,
    ratio: positionRatio,
    tone: riskTone(positionRatio),
  })

  const dailyLoss = Math.max(0, -account.daily_return_percentage)
  const dailyLossLimit = Number(config.max_daily_loss_percentage) * 100
  if (Number.isFinite(dailyLossLimit) && dailyLossLimit > 0) {
    const ratio = dailyLoss / dailyLossLimit
    usage.push({
      key: 'daily-loss',
      label: 'Daily loss used',
      value: formatPercent(dailyLoss, { signed: false, digits: 2 }),
      limit: `of ${formatPercent(dailyLossLimit, { signed: false, digits: 1 })} cap`,
      ratio,
      tone: riskTone(ratio),
    })
  }

  if (peakEquity && peakEquity > 0) {
    const drawdown = Math.max(0, ((peakEquity - account.equity) / peakEquity) * 100)
    const drawdownLimit = Number(config.max_drawdown_percentage) * 100
    if (Number.isFinite(drawdownLimit) && drawdownLimit > 0) {
      const ratio = drawdown / drawdownLimit
      usage.push({
        key: 'drawdown',
        label: 'Drawdown from peak',
        value: formatPercent(drawdown, { signed: false, digits: 2 }),
        limit: `of ${formatPercent(drawdownLimit, { signed: false, digits: 1 })} cap`,
        ratio,
        tone: riskTone(ratio),
      })
    }
  }

  return usage
}

export interface TechnicalSnapshot {
  sma20: number | null
  sma50: number | null
  rsi14: number | null
  return5d: number | null
  return20d: number | null
  averageVolume20d: number | null
  relativeVolume: number | null
  week52High: number | null
  week52Low: number | null
}

function simpleMovingAverage(candles: Candle[], period: number): number | null {
  if (candles.length < period) return null
  const closes = candles.slice(-period).map((candle) => candle.close)
  if (!closes.length) return null
  return closes.reduce((total, value) => total + value, 0) / closes.length
}

function percentageReturn(candles: Candle[], periods: number): number | null {
  if (candles.length <= periods) return null
  const latest = candles[candles.length - 1].close
  const earlier = candles[candles.length - 1 - periods].close
  if (earlier <= 0) return null
  return ((latest - earlier) / earlier) * 100
}

function rsi(candles: Candle[], period = 14): number | null {
  if (candles.length <= period) return null
  const changes: number[] = []
  for (let index = candles.length - period; index < candles.length; index += 1) {
    changes.push(candles[index].close - candles[index - 1].close)
  }
  const gains = changes.filter((change) => change > 0).reduce((total, value) => total + value, 0)
  const losses = changes
    .filter((change) => change < 0)
    .reduce((total, value) => total - value, 0)
  const averageGain = gains / period
  const averageLoss = losses / period
  if (averageLoss === 0) return 100
  const relativeStrength = averageGain / averageLoss
  return 100 - 100 / (1 + relativeStrength)
}

function averageVolume(candles: Candle[], period = 20): number | null {
  if (!candles.length) return null
  const sample = candles.slice(-period)
  const volumes = sample.map((candle) => candle.volume).filter((volume) => volume > 0)
  if (!volumes.length) return null
  return volumes.reduce((total, value) => total + value, 0) / volumes.length
}

export function computeTechnicals(candles: Candle[]): TechnicalSnapshot | null {
  if (!candles.length) return null
  const latest = candles[candles.length - 1]
  const average = averageVolume(candles, 20)
  const last252 = candles.slice(-252)
  return {
    sma20: simpleMovingAverage(candles, 20),
    sma50: simpleMovingAverage(candles, 50),
    rsi14: rsi(candles),
    return5d: percentageReturn(candles, 5),
    return20d: percentageReturn(candles, 20),
    averageVolume20d: average,
    relativeVolume: average && latest.volume > 0 ? latest.volume / average : null,
    week52High: last252.length ? Math.max(...last252.map((candle) => candle.high)) : null,
    week52Low: last252.length ? Math.min(...last252.map((candle) => candle.low)) : null,
  }
}
