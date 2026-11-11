import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  Activity,
  BrainCircuit,
  CandlestickChart,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  Settings2,
  X,
} from 'lucide-react'
import { useSummary } from '../api/queries'
import { useAuth } from '../auth/AuthContext'
import { formatDateTime, formatMoney, formatPercent } from '../lib/format'
import { StatusPill } from './ui'
import { ThemeSwitcher } from './ThemeSwitcher'

const navigation = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true, group: 'Portfolio' },
  { to: '/markets', label: 'Markets', icon: CandlestickChart, group: 'Portfolio' },
  { to: '/ai-activity', label: 'AI activity', icon: BrainCircuit, group: 'Intelligence' },
  { to: '/orders', label: 'Trading history', icon: ScrollText, group: 'Operations' },
  { to: '/system', label: 'System', icon: Settings2, group: 'Operations' },
]
const navigationGroups = ['Portfolio', 'Intelligence', 'Operations']

export function AppShell() {
  const { signOut } = useAuth()
  const location = useLocation()
  const summary = useSummary()
  const [mobileOpen, setMobileOpen] = useState(false)

  useEffect(() => {
    setMobileOpen(false)
  }, [location.pathname])

  const marketOpen = summary.data?.trading.market_open
  const automationEnabled = summary.data?.trading.enabled
  const modelName = summary.data?.ai_model?.display_name
  const account = summary.data?.account
  const dailyPositive = (account?.daily_pl ?? 0) >= 0
  const pageLabel = location.pathname.startsWith('/stock/')
    ? `Stock · ${location.pathname.split('/')[2] ?? ''}`.trim()
    : (navigation.find((item) =>
        item.end ? location.pathname === item.to : location.pathname.startsWith(item.to),
      )?.label ?? 'Not found')

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <aside className={`sidebar ${mobileOpen ? 'sidebar--open' : ''}`}>
        <div className="sidebar__brand">
          <span className="brand-mark">
            <span />
          </span>
          <div>
            <strong>AURELIUS</strong>
            <small>AI TRADING DESK</small>
          </div>
          <button
            type="button"
            className="sidebar__close"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>

        <div className="sidebar__mode">
          <span className="live-dot" aria-hidden="true" />
          PAPER ACCOUNT
          <span className="sidebar__mode-tag">ALPACA</span>
        </div>

        <nav className="sidebar__nav" aria-label="Primary navigation">
          {navigationGroups.map((group) => (
            <div className="sidebar__nav-group" key={group}>
              <span className="sidebar__section-label">{group}</span>
              {navigation
                .filter((item) => item.group === group)
                .map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      `nav-item ${isActive ? 'nav-item--active' : ''}`
                    }
                  >
                    <item.icon size={18} strokeWidth={1.8} />
                    <span>{item.label}</span>
                  </NavLink>
                ))}
            </div>
          ))}
        </nav>

        <div className="sidebar__footer">
          <div className="sidebar__status-card">
            <div className="sidebar__status-row sidebar__status-row--value">
              <span>Paper equity</span>
              <strong className="mono">{formatMoney(account?.equity)}</strong>
            </div>
            <div className="sidebar__status-row sidebar__status-row--value">
              <span>Today</span>
              <strong className={dailyPositive ? 'positive' : 'negative'}>
                {formatMoney(account?.daily_pl, { signed: true })}
              </strong>
            </div>
            <div className="sidebar__status-row">
              <span>Market</span>
              <StatusPill
                tone={marketOpen ? 'positive' : marketOpen === false ? 'neutral' : 'warning'}
              >
                {marketOpen === null || marketOpen === undefined
                  ? 'Unknown'
                  : marketOpen
                    ? 'Open'
                    : 'Closed'}
              </StatusPill>
            </div>
            <div className="sidebar__status-row">
              <span>Automation</span>
              <StatusPill tone={automationEnabled ? 'positive' : 'warning'}>
                {automationEnabled ? 'Active' : 'Paused'}
              </StatusPill>
            </div>
            <div className="sidebar__status-row sidebar__status-row--model">
              <span>Model</span>
              <strong title={modelName}>{modelName ?? 'Not configured'}</strong>
            </div>
          </div>
          <div className="sidebar__last-run">
            <Activity size={14} />
            <span>
              Last cycle{' '}
              {summary.data?.trading.last_execution_at
                ? formatDateTime(summary.data.trading.last_execution_at)
                : 'not run yet'}
            </span>
          </div>
          <button type="button" className="sidebar__signout" onClick={signOut}>
            <LogOut size={16} /> Lock terminal
          </button>
        </div>
      </aside>

      {mobileOpen && (
        <button
          type="button"
          className="sidebar-scrim"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <div className="app-main">
        <header className="topbar">
          <button
            type="button"
            className="topbar__menu"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
          >
            <Menu size={20} />
          </button>
          <div className="topbar__breadcrumb">
            <span>AI Paper Portfolio</span>
            <span className="topbar__slash">/</span>
            <strong>{pageLabel}</strong>
          </div>
          <div className="topbar__right">
            <ThemeSwitcher />
            <StatusPill
              tone={
                marketOpen === true ? 'positive' : marketOpen === false ? 'neutral' : 'warning'
              }
            >
              {marketOpen === true
                ? 'Market open'
                : marketOpen === false
                  ? 'Market closed'
                  : 'Market unknown'}
            </StatusPill>
            <StatusPill tone={automationEnabled ? 'positive' : 'warning'}>
              {automationEnabled ? 'Autonomous' : 'Manual safety'}
            </StatusPill>
            <div className="topbar__delta">
              <span>Today</span>
              <strong className={dailyPositive ? 'positive' : 'negative'}>
                {formatMoney(account?.daily_pl, { signed: true })}
                <em>{formatPercent(account?.daily_return_percentage)}</em>
              </strong>
            </div>
            <div className="topbar__account">
              <span>Paper equity</span>
              <strong>
                {summary.data?.account
                  ? new Intl.NumberFormat('en-US', {
                      style: 'currency',
                      currency: 'USD',
                      maximumFractionDigits: 0,
                    }).format(summary.data.account.equity)
                  : '—'}
              </strong>
            </div>
          </div>
        </header>
        <main id="main-content" className="content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
