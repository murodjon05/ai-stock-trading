import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { OrderTable } from './OrderTable'
import { makeOrder } from '../test/fixtures'

describe('OrderTable', () => {
  it('reveals broker and execution identifiers on demand', async () => {
    const user = userEvent.setup()
    render(<OrderTable orders={[makeOrder()]} />)

    expect(screen.queryByText('ai-run-1-00-AAPL-buy')).not.toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: /View order details for AAPL/i }),
    )

    expect(screen.getByText('ai-run-1-00-AAPL-buy')).toBeInTheDocument()
    expect(screen.getByText('alpaca-1')).toBeInTheDocument()
    expect(screen.getByText('Market')).toBeInTheDocument()
    expect(screen.getByText('run-1')).toBeInTheDocument()
  })
})
