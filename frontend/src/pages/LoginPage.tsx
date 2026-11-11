import { useState, type FormEvent } from 'react'
import {
  Activity,
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ScrollText,
  ShieldCheck,
} from 'lucide-react'
import { useAuth } from '../auth/AuthContext'
import { ThemeSwitcher } from '../components/ThemeSwitcher'

export function LoginPage() {
  const { signIn } = useAuth()
  const [token, setToken] = useState('')
  const [visible, setVisible] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setPending(true)
    setError(null)
    try {
      await signIn(token)
    } catch (submitError) {
      setError(
        submitError instanceof Error ? submitError.message : 'Could not sign in.',
      )
    } finally {
      setPending(false)
    }
  }

  const apiHost = (() => {
    const configured = import.meta.env.VITE_API_BASE_URL
    if (!configured) return 'Same-origin API'
    try {
      return new URL(configured).host
    } catch {
      return configured
    }
  })()

  return (
    <main className="login">
      <div className="login__glow" aria-hidden="true" />
      <section className="login__card">
        <div className="login__theme">
          <ThemeSwitcher compact />
        </div>
        <div className="login__brand">
          <span className="brand-mark">
            <span />
          </span>
          <div>
            <strong>AURELIUS</strong>
            <small>AI TRADING DESK</small>
          </div>
        </div>

        <div className="login__intro">
          <span className="eyebrow">
            <ShieldCheck size={13} /> Private paper-trading terminal
          </span>
          <h1>Observe the machine.<br />Protect the capital.</h1>
          <p>
            This dashboard is connected to a live Alpaca paper account and an autonomous
            AI trading engine. Access requires the backend API token.
          </p>
          <div className="login__features">
            <span>
              <ShieldCheck size={14} /> Paper account only
            </span>
            <span>
              <Activity size={14} /> Independent risk engine
            </span>
            <span>
              <ScrollText size={14} /> Full decision audit trail
            </span>
          </div>
        </div>

        <form onSubmit={onSubmit} className="login__form">
          <label htmlFor="api-token">API access token</label>
          <div className="token-field">
            <KeyRound size={17} aria-hidden="true" />
            <input
              id="api-token"
              name="token"
              type={visible ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              placeholder="Enter your API_AUTH_TOKEN"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              disabled={pending}
              autoFocus
            />
            <button
              type="button"
              className="token-field__reveal"
              onClick={() => setVisible((current) => !current)}
              aria-label={visible ? 'Hide token' : 'Show token'}
              tabIndex={-1}
            >
              {visible ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="button button--primary button--wide" disabled={pending}>
            {pending ? <Loader2 size={16} className="spin" /> : <ShieldCheck size={16} />}
            {pending ? 'Verifying access' : 'Open trading desk'}
            {!pending && <ArrowRight size={15} />}
          </button>
        </form>

        <div className="login__meta">
          <span>{apiHost}</span>
          <span>Token stored only in this tab's session</span>
        </div>
        <p className="login__disclaimer">
          Paper trading only. No live brokerage orders are possible from this application.
        </p>
      </section>
    </main>
  )
}
