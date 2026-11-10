import { describe, expect, it, vi, beforeEach } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { OrdersPage } from './OrdersPage'
import { makeOrder } from '../test/fixtures'
import { renderWithProviders } from '../test/utils'

const mocks = vi.hoisted(() => ({
  getOrders: vi.fn(),
  getTrades: vi.fn(),
  getTradingConfig: vi.fn(),
}))

vi.mock('../api/client', () => ({
  api: {
    getOrders: mocks.getOrders,
    getTrades: mocks.getTrades,
    getTradingConfig: mocks.getTradingConfig,
  },
}))

describe('OrdersPage', () => {
  beforeEach(() => {
    mocks.getOrders.mockReset()
    mocks.getTrades.mockReset()
    mocks.getTradingConfig.mockReset()
    mocks.getTrades.mockResolvedValue({
      trades: [makeOrder()],
      count: 1,
      limit: 200,
      offset: 0,
    })
    mocks.getTradingConfig.mockResolvedValue({
      watchlist: ['AAPL', 'MSFT'],
    })
  })

  it('renders the order ledger and applies server-side filters', async () => {
    mocks.getOrders.mockResolvedValue({
      orders: [makeOrder()],
      count: 1,
      limit: 500,
      offset: 0,
    })
    const user = userEvent.setup()
    renderWithProviders(<OrdersPage />)

    expect(await screen.findByText('AAPL')).toBeInTheDocument()
    expect(screen.getAllByText('Filled').length).toBeGreaterThan(0)

    await user.selectOptions(screen.getByLabelText('Side'), 'buy')
    await user.click(screen.getByRole('button', { name: /Apply filters/i }))

    await waitFor(() => {
      const lastCall = mocks.getOrders.mock.calls.at(-1)
      expect(lastCall?.[0]).toMatchObject({ side: 'buy' })
    })
  })

  it('shows a useful error state when the ledger request fails', async () => {
    mocks.getOrders.mockRejectedValue(new Error('Order endpoint unavailable'))
    renderWithProviders(<OrdersPage />)

    expect(await screen.findByText('Order history unavailable')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument()
  })

  it('resets applied filters', async () => {
    mocks.getOrders.mockResolvedValue({
      orders: [makeOrder()],
      count: 1,
      limit: 500,
      offset: 0,
    })
    const user = userEvent.setup()
    renderWithProviders(<OrdersPage />)
    await screen.findByText('AAPL')

    await user.selectOptions(screen.getByLabelText('Side'), 'sell')
    await user.click(screen.getByRole('button', { name: /Apply filters/i }))
    await waitFor(() => {
      const lastCall = mocks.getOrders.mock.calls.at(-1)
      expect(lastCall?.[0]).toMatchObject({ side: 'sell' })
    })

    await user.click(screen.getByRole('button', { name: /Reset/i }))
    await waitFor(() => {
      const lastCall = mocks.getOrders.mock.calls.at(-1)
      expect(lastCall?.[0]).toEqual({})
    })
  })
})
