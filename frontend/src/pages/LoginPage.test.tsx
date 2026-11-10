import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthProvider } from '../auth/AuthContext'
import { LoginPage } from './LoginPage'

const mocks = vi.hoisted(() => ({
  validateToken: vi.fn(),
  setApiToken: vi.fn(),
}))

vi.mock('../api/client', () => ({
  validateToken: mocks.validateToken,
  setApiToken: mocks.setApiToken,
  getApiToken: vi.fn(() => null),
  clearApiToken: vi.fn(),
  UNAUTHORIZED_EVENT: 'aurelius:unauthorized',
}))

function renderLogin() {
  return render(
    <AuthProvider>
      <LoginPage />
    </AuthProvider>,
  )
}

describe('LoginPage', () => {
  beforeEach(() => {
    mocks.validateToken.mockReset()
    mocks.setApiToken.mockReset()
  })

  it('validates the token before opening the dashboard', async () => {
    mocks.validateToken.mockResolvedValue(undefined)
    const user = userEvent.setup()
    renderLogin()

    await user.type(screen.getByLabelText('API access token'), 'super-secret-token')
    await user.click(screen.getByRole('button', { name: /Open trading desk/i }))

    expect(mocks.validateToken).toHaveBeenCalledWith('super-secret-token')
    expect(mocks.setApiToken).toHaveBeenCalledWith('super-secret-token')
  })

  it('shows a validation error for a bad token', async () => {
    mocks.validateToken.mockRejectedValue(new Error('Token rejected by backend.'))
    const user = userEvent.setup()
    renderLogin()

    await user.type(screen.getByLabelText('API access token'), 'wrong-token')
    await user.click(screen.getByRole('button', { name: /Open trading desk/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Token rejected by backend.',
    )
    expect(mocks.setApiToken).not.toHaveBeenCalled()
  })
})
