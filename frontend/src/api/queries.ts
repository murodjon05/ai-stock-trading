import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { api } from './client'
import type { OrderFilters } from './types'

export const queryKeys = {
  summary: ['summary'] as const,
  history: (period: string) => ['history', period] as const,
  positions: ['positions'] as const,
  orders: (filters: OrderFilters) => ['orders', filters] as const,
  orderFeed: (filters: OrderFilters) => ['orders', 'feed', filters] as const,
  trades: (limit: number) => ['trades', limit] as const,
  health: ['health'] as const,
  runs: (limit: number) => ['runs', limit] as const,
  runFeed: ['runs', 'feed'] as const,
  run: (runId: string) => ['run', runId] as const,
  decisionsForSymbol: (symbol: string) => ['decisions', symbol] as const,
  quote: (symbol: string) => ['quote', symbol] as const,
  quotes: (symbols: string[]) => ['quotes', symbols.join(',')] as const,
  candles: (symbol: string, timeframe: string, limit: number) =>
    ['candles', symbol, timeframe, limit] as const,
  llmConfig: ['config', 'llm'] as const,
  tradingConfig: ['config', 'trading'] as const,
}

export function useSummary() {
  return useQuery({
    queryKey: queryKeys.summary,
    queryFn: api.getSummary,
    refetchInterval: 30_000,
  })
}

export function useHistory(period: string) {
  return useQuery({
    queryKey: queryKeys.history(period),
    queryFn: () => api.getHistory(period),
    refetchInterval: 60_000,
  })
}

export function usePositions() {
  return useQuery({
    queryKey: queryKeys.positions,
    queryFn: api.getPositions,
    refetchInterval: 60_000,
  })
}

export function useOrderFeed(filters: OrderFilters) {
  return useInfiniteQuery({
    queryKey: queryKeys.orderFeed(filters),
    queryFn: ({ pageParam }) => api.getOrders(filters, 100, pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) =>
      lastPage.orders.length === 100 ? allPages.length * 100 : undefined,
    refetchInterval: 30_000,
  })
}

export function useTrades(limit = 200) {
  return useQuery({
    queryKey: queryKeys.trades(limit),
    queryFn: () => api.getTrades(limit),
    refetchInterval: 60_000,
  })
}

export function useHealth() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: api.getHealth,
    refetchInterval: 60_000,
  })
}

export function useRuns(limit = 50) {
  return useQuery({
    queryKey: queryKeys.runs(limit),
    queryFn: () => api.getRuns(limit),
    refetchInterval: 30_000,
  })
}

export function useRunFeed() {
  return useInfiniteQuery({
    queryKey: queryKeys.runFeed,
    queryFn: ({ pageParam }) => api.getRuns(50, pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) =>
      lastPage.runs.length === 50 ? allPages.length * 50 : undefined,
    refetchInterval: 30_000,
  })
}

export function useRun(runId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.run(runId ?? ''),
    queryFn: () => api.getRun(runId as string),
    enabled: Boolean(runId),
  })
}

export function useDecisionsForSymbol(symbol: string | undefined) {
  return useQuery({
    queryKey: queryKeys.decisionsForSymbol(symbol ?? ''),
    queryFn: () => api.getDecisionsForSymbol(symbol as string),
    enabled: Boolean(symbol),
    refetchInterval: 60_000,
  })
}

export function useQuote(symbol: string | undefined) {
  return useQuery({
    queryKey: queryKeys.quote(symbol ?? ''),
    queryFn: () => api.getQuote(symbol as string),
    enabled: Boolean(symbol),
    refetchInterval: 30_000,
  })
}

export function useQuotes(symbols: string[]) {
  return useQuery({
    queryKey: queryKeys.quotes(symbols),
    queryFn: () => api.getQuotes(symbols),
    enabled: symbols.length > 0,
    refetchInterval: 60_000,
  })
}

export function useCandles(
  symbol: string | undefined,
  timeframe: string,
  limit: number,
) {
  return useQuery({
    queryKey: queryKeys.candles(symbol ?? '', timeframe, limit),
    queryFn: () => api.getCandles(symbol as string, timeframe, limit),
    enabled: Boolean(symbol),
    refetchInterval: 60_000,
  })
}

export function useLlmConfig() {
  return useQuery({
    queryKey: queryKeys.llmConfig,
    queryFn: api.getLlmConfig,
  })
}

export function useTradingConfig() {
  return useQuery({
    queryKey: queryKeys.tradingConfig,
    queryFn: api.getTradingConfig,
  })
}

export function useTradingActions() {
  const client = useQueryClient()
  const invalidate = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['summary'] }),
      client.invalidateQueries({ queryKey: ['config'] }),
      client.invalidateQueries({ queryKey: ['runs'] }),
      client.invalidateQueries({ queryKey: ['orders'] }),
      client.invalidateQueries({ queryKey: ['trades'] }),
    ])
  }

  const pause = useMutation({
    mutationFn: api.pauseTrading,
    onSuccess: invalidate,
  })
  const resume = useMutation({
    mutationFn: api.resumeTrading,
    onSuccess: invalidate,
  })
  const runOnce = useMutation({
    mutationFn: api.runOnce,
    onSuccess: invalidate,
  })
  const testLlm = useMutation({
    mutationFn: api.testLlm,
  })
  return { pause, resume, runOnce, testLlm, invalidate }
}
