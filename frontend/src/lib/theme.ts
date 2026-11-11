import { useMemo, useSyncExternalStore } from 'react'

export type ThemeId =
  | 'graphite'
  | 'midnight'
  | 'ocean'
  | 'forest'
  | 'plum'
  | 'nord'
  | 'ember'
  | 'rose'
  | 'sand'
  | 'daylight'

export interface ThemeOption {
  id: ThemeId
  label: string
  description: string
  preview: {
    bg: string
    panel: string
    accent: string
  }
}

export const THEME_STORAGE_KEY = 'aurelius-theme'

export const THEMES: ThemeOption[] = [
  {
    id: 'graphite',
    label: 'Graphite',
    description: 'Neutral slate with amber highlights',
    preview: { bg: '#20252e', panel: '#2a303a', accent: '#f2b25c' },
  },
  {
    id: 'midnight',
    label: 'Midnight',
    description: 'Deep blue with a sky accent',
    preview: { bg: '#1b2230', panel: '#262f3f', accent: '#7cb8ff' },
  },
  {
    id: 'ocean',
    label: 'Ocean',
    description: 'Teal depths with mint accents',
    preview: { bg: '#17252c', panel: '#203039', accent: '#4fd4c4' },
  },
  {
    id: 'forest',
    label: 'Forest',
    description: 'Mossy green with lime highlights',
    preview: { bg: '#1c251f', panel: '#253128', accent: '#a9d97c' },
  },
  {
    id: 'plum',
    label: 'Plum',
    description: 'Violet dusk with orchid accents',
    preview: { bg: '#221d2c', panel: '#2e273a', accent: '#e6a2f2' },
  },
  {
    id: 'nord',
    label: 'Nord',
    description: 'Cool arctic blue-grey',
    preview: { bg: '#262e3b', panel: '#333d4d', accent: '#8fd0e0' },
  },
  {
    id: 'ember',
    label: 'Ember',
    description: 'Warm charcoal with copper glow',
    preview: { bg: '#271f1a', panel: '#332a23', accent: '#f0a76a' },
  },
  {
    id: 'rose',
    label: 'Rose',
    description: 'Soft mauve with blush accents',
    preview: { bg: '#271d23', panel: '#34272f', accent: '#f49fb8' },
  },
  {
    id: 'sand',
    label: 'Sand',
    description: 'Light parchment with warm copper',
    preview: { bg: '#f2ece2', panel: '#fdfaf4', accent: '#b06a1f' },
  },
  {
    id: 'daylight',
    label: 'Daylight',
    description: 'Bright neutral daylight theme',
    preview: { bg: '#edf1f6', panel: '#ffffff', accent: '#2569b0' },
  },
]

export const DEFAULT_THEME: ThemeId = 'graphite'

function isThemeId(value: string | null): value is ThemeId {
  return THEMES.some((theme) => theme.id === value)
}

const listeners = new Set<() => void>()

function readStoredTheme(): ThemeId {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (isThemeId(stored)) return stored
  } catch {
    /* storage may be unavailable */
  }
  return DEFAULT_THEME
}

let currentTheme: ThemeId = readStoredTheme()

export function applyTheme(theme: ThemeId) {
  currentTheme = theme
  document.documentElement.dataset.theme = theme
  const meta = document.querySelector('meta[name="theme-color"]')
  const option = THEMES.find((item) => item.id === theme)
  if (meta && option) meta.setAttribute('content', option.preview.bg)
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    /* storage may be unavailable */
  }
  listeners.forEach((listener) => listener())
}

export function applyStoredTheme() {
  const stored = readStoredTheme()
  if (stored !== currentTheme) currentTheme = stored
  document.documentElement.dataset.theme = currentTheme
  const meta = document.querySelector('meta[name="theme-color"]')
  const option = THEMES.find((item) => item.id === currentTheme)
  if (meta && option) meta.setAttribute('content', option.preview.bg)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useTheme(): ThemeId {
  return useSyncExternalStore(subscribe, () => currentTheme, () => DEFAULT_THEME)
}

const FALLBACK_COLORS = {
  bg: '#20252e',
  panel: '#2a303a',
  panelStrong: '#333a46',
  border: '#414a58',
  borderStrong: '#5d6a7c',
  text: '#f6f8fb',
  textSecondary: '#d8dfe8',
  muted: '#b0bac7',
  mutedSoft: '#8c97a5',
  accent: '#f2b25c',
  positive: '#5fd6b4',
  danger: '#ff8d9e',
  warning: '#f3c96d',
  info: '#8fc4f8',
  violet: '#c2a9f8',
} as const

function readColor(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback
  const value = window
    .getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim()
  return value || fallback
}

export interface ThemeColors {
  bg: string
  panel: string
  panelStrong: string
  border: string
  borderStrong: string
  text: string
  textSecondary: string
  muted: string
  mutedSoft: string
  accent: string
  positive: string
  danger: string
  warning: string
  info: string
  violet: string
}

export function useThemeColors(): ThemeColors {
  const theme = useTheme()
  return useMemo<ThemeColors>(
    () => ({
      bg: readColor('--bg', FALLBACK_COLORS.bg),
      panel: readColor('--panel', FALLBACK_COLORS.panel),
      panelStrong: readColor('--panel-strong', FALLBACK_COLORS.panelStrong),
      border: readColor('--border', FALLBACK_COLORS.border),
      borderStrong: readColor('--border-strong', FALLBACK_COLORS.borderStrong),
      text: readColor('--text', FALLBACK_COLORS.text),
      textSecondary: readColor('--text-secondary', FALLBACK_COLORS.textSecondary),
      muted: readColor('--muted', FALLBACK_COLORS.muted),
      mutedSoft: readColor('--muted-soft', FALLBACK_COLORS.mutedSoft),
      accent: readColor('--accent', FALLBACK_COLORS.accent),
      positive: readColor('--positive', FALLBACK_COLORS.positive),
      danger: readColor('--danger', FALLBACK_COLORS.danger),
      warning: readColor('--warning', FALLBACK_COLORS.warning),
      info: readColor('--info', FALLBACK_COLORS.info),
      violet: readColor('--violet', FALLBACK_COLORS.violet),
    }),
    [theme],
  )
}

export function withAlpha(color: string, alpha: number): string {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim())
  if (!match) return color
  const hex =
    match[1].length === 3
      ? match[1]
          .split('')
          .map((char) => char + char)
          .join('')
      : match[1]
  const value = Number.parseInt(hex, 16)
  const red = (value >> 16) & 255
  const green = (value >> 8) & 255
  const blue = value & 255
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`
}
