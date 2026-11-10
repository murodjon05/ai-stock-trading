import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { PerformanceChart } from './PerformanceChart'
import { renderWithProviders } from '../test/utils'

const mocks = vi.hoisted(() => ({
  getHistory: vi.fn(),
}))

vi.mock('../api/client', () => ({
  api: {
    getHistory: mocks.getHistory,
  },
}))

describe('PerformanceChart', () => {
  it('uses an honest empty state instead of generating history', async () => {
    mocks.getHistory.mockResolvedValue({
      period: '1M',
      points: [],
      initial_equity: 100000,
      target_equity: 120000,
      benchmark: 'SPY',
      has_data: false,
    })
    renderWithProviders(<PerformanceChart />)

    expect(await screen.findByText('No portfolio snapshots yet')).toBeInTheDocument()
  })

  it('surfaces history request errors', async () => {
    mocks.getHistory.mockRejectedValue(new Error('History endpoint failed'))
    renderWithProviders(<PerformanceChart />)

    expect(await screen.findByText('Performance data unavailable')).toBeInTheDocument()
  })
})
