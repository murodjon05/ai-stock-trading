import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'

export function NotFoundPage() {
  return (
    <div className="not-found">
      <span className="eyebrow">404 / Off the map</span>
      <h1>This route is not part of the desk.</h1>
      <p>Return to the portfolio overview to continue monitoring the trading system.</p>
      <Link to="/" className="button button--primary">
        <ArrowLeft size={15} /> Back to overview
      </Link>
    </div>
  )
}
