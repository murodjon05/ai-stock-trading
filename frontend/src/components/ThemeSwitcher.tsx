import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Palette } from 'lucide-react'
import { applyTheme, THEMES, useTheme } from '../lib/theme'

export function ThemeSwitcher({ compact = false }: { compact?: boolean }) {
  const theme = useTheme()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const current = THEMES.find((option) => option.id === theme) ?? THEMES[0]

  return (
    <div
      ref={rootRef}
      className={`theme-switcher ${compact ? 'theme-switcher--compact' : ''}`.trim()}
    >
      <button
        type="button"
        className={`theme-switcher__trigger ${open ? 'is-open' : ''}`.trim()}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Color theme: ${current.label}`}
        title={`Color theme: ${current.label}`}
        onClick={() => setOpen((value) => !value)}
      >
        <Palette size={15} aria-hidden="true" />
        <span className="theme-switcher__label">{current.label}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div className="theme-switcher__menu" role="listbox" aria-label="Color theme">
          {THEMES.map((option) => (
            <button
              key={option.id}
              type="button"
              role="option"
              aria-selected={option.id === theme}
              className={`theme-option ${option.id === theme ? 'is-active' : ''}`.trim()}
              onClick={() => {
                applyTheme(option.id)
                setOpen(false)
              }}
            >
              <span className="theme-option__swatches" aria-hidden="true">
                <span style={{ background: option.preview.bg }} />
                <span style={{ background: option.preview.panel }} />
                <span style={{ background: option.preview.accent }} />
              </span>
              <span className="theme-option__text">
                <strong>{option.label}</strong>
                <small>{option.description}</small>
              </span>
              {option.id === theme && (
                <Check size={14} className="theme-option__check" aria-hidden="true" />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
