import { lazy, Suspense, useEffect } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { useAuth } from './auth/AuthContext'
import { AppShell } from './components/AppShell'
import { LoginPage } from './pages/LoginPage'
import { NotFoundPage } from './pages/NotFoundPage'

const OverviewPage = lazy(() =>
  import('./pages/OverviewPage').then((module) => ({ default: module.OverviewPage })),
)
const MarketsPage = lazy(() =>
  import('./pages/MarketsPage').then((module) => ({ default: module.MarketsPage })),
)
const StockPage = lazy(() =>
  import('./pages/StockPage').then((module) => ({ default: module.StockPage })),
)
const AiActivityPage = lazy(() =>
  import('./pages/AiActivityPage').then((module) => ({ default: module.AiActivityPage })),
)
const OrdersPage = lazy(() =>
  import('./pages/OrdersPage').then((module) => ({ default: module.OrdersPage })),
)
const SystemPage = lazy(() =>
  import('./pages/SystemPage').then((module) => ({ default: module.SystemPage })),
)

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [pathname])
  return null
}

export default function App() {
  const { token } = useAuth()

  if (!token) {
    return <LoginPage />
  }

  return (
    <>
      <ScrollToTop />
      <Suspense
        fallback={
          <div className="route-loading" role="status" aria-label="Loading page">
            <Loader2 size={22} className="spin" />
            <span>Loading workspace</span>
          </div>
        }
      >
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<OverviewPage />} />
            <Route path="markets" element={<MarketsPage />} />
            <Route path="stock/:symbol" element={<StockPage />} />
            <Route path="ai-activity" element={<AiActivityPage />} />
            <Route path="orders" element={<OrdersPage />} />
            <Route path="system" element={<SystemPage />} />
            <Route path="404" element={<NotFoundPage />} />
            <Route path="*" element={<Navigate to="/404" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </>
  )
}
