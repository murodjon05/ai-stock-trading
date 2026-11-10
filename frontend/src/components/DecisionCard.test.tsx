import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DecisionCard } from './DecisionCard'
import { makeDecision } from '../test/fixtures'

describe('DecisionCard', () => {
  it('reveals supporting evidence, factors and risk result on demand', async () => {
    const user = userEvent.setup()
    render(<DecisionCard decision={makeDecision()} />)

    expect(screen.getByText('Positive momentum and improving volume.')).toBeInTheDocument()
    expect(screen.queryByText('Positive price momentum')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /AAPL/i }))

    expect(screen.getByText('Positive price momentum')).toBeInTheDocument()
    expect(screen.getByText('Volume expansion')).toBeInTheDocument()
    expect(screen.getByText('Approved by the independent risk engine.')).toBeInTheDocument()
    expect(screen.getByText('Apple announces a new product cycle')).toBeInTheDocument()
    expect(screen.getByText(/untrusted data/i)).toBeInTheDocument()
  })

  it('shows a rejected risk reason for blocked proposals', async () => {
    const user = userEvent.setup()
    render(
      <DecisionCard
        decision={makeDecision({
          risk_status: 'rejected',
          risk_reason: 'The order would exceed the maximum allocation for this symbol.',
        })}
      />,
    )
    await user.click(screen.getByRole('button', { name: /AAPL/i }))
    expect(
      screen.getByText('The order would exceed the maximum allocation for this symbol.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Risk rejected')).toBeInTheDocument()
  })
})
