import { useEffect, type ReactNode } from 'react'
import { AlertTriangle, Loader2, X } from 'lucide-react'

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  pending = false,
  tone = 'primary',
  icon,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  description: ReactNode
  confirmLabel: string
  cancelLabel?: string
  pending?: boolean
  tone?: 'primary' | 'danger'
  icon?: ReactNode
  onConfirm: () => void
  onCancel: () => void
}) {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !pending) onCancel()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, pending, onCancel])

  if (!open) return null

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={onCancel}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="dialog__close"
          aria-label="Close dialog"
          onClick={onCancel}
          disabled={pending}
        >
          <X size={17} />
        </button>
        <span className={`dialog__icon dialog__icon--${tone}`}>
          {icon ?? <AlertTriangle size={22} />}
        </span>
        <h2 id="confirm-title">{title}</h2>
        <div className="dialog__description">{description}</div>
        <div className="dialog__actions">
          <button
            type="button"
            className="button button--ghost"
            onClick={onCancel}
            disabled={pending}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`button ${tone === 'danger' ? 'button--danger' : 'button--primary'}`}
            onClick={onConfirm}
            disabled={pending}
          >
            {pending && <Loader2 size={15} className="spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
