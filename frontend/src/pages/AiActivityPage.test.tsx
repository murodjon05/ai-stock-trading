import { describe, expect, it, vi, beforeEach } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AiActivityPage } from './AiActivityPage'
import { makeRun } from '../test/fixtures'
import { renderWithProviders } from '../test/utils'

const mocks = vi.hoisted(() => ({
  getRuns: vi.fn(),
  getRun: vi.fn(),
}))

vi.mock('../api/client', () => ({
  api: {
    getRuns: mocks.getRuns,
    getRun: mocks.getRun,
  },
}))

describe('AiActivityPage', () => {
  beforeEach(() => {
    mocks.getRuns.mockReset()
    mocks.getRun.mockReset()
    mocks.getRun.mockResolvedValue(makeRun())
  })

  it('shows a loading state before rendering recorded runs', async () => {
    let resolveRuns: (value: unknown) => void = () => {}
    const pending = new Promise((resolve) => {
      resolveRuns = resolve
    })
    mocks.getRuns.mockReturnValue(pending)
    renderWithProviders(<AiActivityPage />)

    expect(
      screen.getAllByRole('status', { name: 'Loading AI execution' }).length,
    ).toBeGreaterThan(0)

    resolveRuns({
      runs: [makeRun()],
      count: 1,
      limit: 100,
      offset: 0,
    })
    expect(await screen.findByText('Cautiously bullish.')).toBeInTheDocument()
    expect(screen.getByText('1 hold')).toBeInTheDocument()
  })

  it('filters runs by status', async () => {
    mocks.getRuns.mockResolvedValue({
      runs: [
        makeRun(),
        makeRun({
          id: 'run-2',
          status: 'failed',
          market_assessment: 'Risk-off conditions.',
          portfolio_assessment: 'No changes made.',
          decisions: [],
          orders: [],
          error_message: 'The model call timed out.',
        }),
      ],
      count: 2,
      limit: 100,
      offset: 0,
    })
    const user = userEvent.setup()
    renderWithProviders(<AiActivityPage />)

    expect(await screen.findByText('Cautiously bullish.')).toBeInTheDocument()
    expect(screen.getByText('Risk-off conditions.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Failed' }))
    expect(screen.queryByText('Cautiously bullish.')).not.toBeInTheDocument()
    expect(screen.getByText('Risk-off conditions.')).toBeInTheDocument()
    expect(screen.getByText('The model call timed out.')).toBeInTheDocument()
  })

  it('renders an error state when runs cannot be loaded', async () => {
    mocks.getRuns.mockRejectedValue(new Error('Runs unavailable'))
    renderWithProviders(<AiActivityPage />)

    expect(await screen.findByText('AI activity unavailable')).toBeInTheDocument()
  })
})
