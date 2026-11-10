import type {
  AiRun,
  CandlesResponse,
  DashboardHistory,
  DashboardSummary,
  HealthStatus,
  LlmConfig,
  ManualRunResult,
  OrderFilters,
  OrdersResponse,
  PositionsResponse,
  Quote,
  QuotesResponse,
  RunsResponse,
  TradesResponse,
  TradingConfig,
} from './types'

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '')
const TOKEN_KEY = 'aurelius_api_token'
export const UNAUTHORIZED_EVENT = 'aurelius:unauthorized'

export class ApiError extends Error {
  status: number
  code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export function getApiToken(): string | null {
  return window.sessionStorage.getItem(TOKEN_KEY)
}

export function setApiToken(token: string): void {
  window.sessionStorage.setItem(TOKEN_KEY, token)
}

export function clearApiToken(): void {
  window.sessionStorage.removeItem(TOKEN_KEY)
}

function notifyUnauthorized(): void {
  clearApiToken()
  window.dispatchEvent(new Event(UNAUTHORIZED_EVENT))
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  tokenOverride?: string,
): Promise<T> {
  const token = tokenOverride ?? getApiToken()
  const headers = new Headers(options.headers)
  headers.set('Accept', 'application/json')
  if (options.body) {
    headers.set('Content-Type', 'application/json')
  }
  if (token) {
    headers.set('X-API-Key', token)
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
    })
  } catch {
    throw new ApiError(
      'Cannot reach the trading backend. Check your connection and API URL.',
      0,
    )
  }

  if (response.status === 401) {
    notifyUnauthorized()
    throw new ApiError('Your API access token is invalid or expired.', 401)
  }

  let payload: unknown = null
  if (response.status !== 204) {
    try {
      payload = await response.json()
    } catch {
      payload = null
    }
  }

  if (!response.ok) {
    const detail =
      typeof payload === 'object' && payload && 'detail' in payload
        ? String((payload as { detail: unknown }).detail)
        : `Request failed with status ${response.status}.`
    const code =
      typeof payload === 'object' && payload && 'code' in payload
        ? String((payload as { code: unknown }).code)
        : undefined
    throw new ApiError(detail, response.status, code)
  }

  return payload as T
}

function queryString(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value))
    }
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

export async function validateToken(token: string): Promise<void> {
  await request<LlmConfig>('/api/config/llm', {}, token)
}

export const api = {
  getSummary: () => request<DashboardSummary>('/api/dashboard/summary'),
  getHistory: (period: string) =>
    request<DashboardHistory>(`/api/dashboard/history?period=${period}`),
  getPositions: () => request<PositionsResponse>('/api/portfolio/positions'),
  getOrders: (filters: OrderFilters = {}, limit = 100, offset = 0) =>
    request<OrdersResponse>(
      `/api/portfolio/orders${queryString({
        symbol: filters.symbol,
        side: filters.side,
        status: filters.status,
        start: filters.start,
        end: filters.end,
        limit,
        offset,
      })}`,
    ),
  getTrades: (limit = 200, offset = 0) =>
    request<TradesResponse>(`/api/portfolio/trades?limit=${limit}&offset=${offset}`),
  getHealth: () => request<HealthStatus>('/api/health'),
  getRuns: (limit = 50, offset = 0) =>
    request<RunsResponse>(`/api/ai/runs?limit=${limit}&offset=${offset}`),
  getRun: (runId: string) => request<AiRun>(`/api/ai/runs/${runId}`),
  getDecisionsForSymbol: (symbol: string) =>
    request<{ decisions: import('./types').Decision[] }>(
      `/api/ai/decisions?symbol=${encodeURIComponent(symbol)}&limit=100`,
    ),
  getQuote: (symbol: string) =>
    request<Quote>(`/api/market/quote/${encodeURIComponent(symbol)}`),
  getQuotes: (symbols: string[]) =>
    request<QuotesResponse>(
      `/api/market/quotes?symbols=${encodeURIComponent(symbols.join(','))}`,
    ),
  getCandles: (symbol: string, timeframe: string, limit: number) =>
    request<CandlesResponse>(
      `/api/market/candles/${encodeURIComponent(symbol)}?timeframe=${encodeURIComponent(timeframe)}&limit=${limit}`,
    ),
  getLlmConfig: () => request<LlmConfig>('/api/config/llm'),
  getTradingConfig: () => request<TradingConfig>('/api/config/trading'),
  pauseTrading: () =>
    request<{ trading_enabled: boolean; status: string }>('/api/admin/trading/pause', {
      method: 'POST',
    }),
  resumeTrading: () =>
    request<{ trading_enabled: boolean; status: string; equity: number }>(
      '/api/admin/trading/resume',
      {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
      },
    ),
  runOnce: () =>
    request<ManualRunResult>('/api/admin/trading/run-once', {
      method: 'POST',
      body: JSON.stringify({ confirm: true }),
    }),
  testLlm: () =>
    request<{
      success: boolean
      provider_id: string
      model_id: string
      display_name: string
      latency_ms: number
    }>('/api/admin/llm/test', { method: 'POST' }),
}
