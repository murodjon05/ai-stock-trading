import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  UNAUTHORIZED_EVENT,
  clearApiToken,
  getApiToken,
  setApiToken,
  validateToken,
} from '../api/client'

interface AuthContextValue {
  token: string | null
  signIn: (token: string) => Promise<void>
  signOut: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => getApiToken())

  useEffect(() => {
    const handleUnauthorized = () => setToken(null)
    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized)
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized)
  }, [])

  const signIn = useCallback(async (nextToken: string) => {
    const cleaned = nextToken.trim()
    if (!cleaned) {
      throw new Error('Enter an API access token.')
    }
    await validateToken(cleaned)
    setApiToken(cleaned)
    setToken(cleaned)
  }, [])

  const signOut = useCallback(() => {
    clearApiToken()
    setToken(null)
  }, [])

  const value = useMemo(
    () => ({ token, signIn, signOut }),
    [token, signIn, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
