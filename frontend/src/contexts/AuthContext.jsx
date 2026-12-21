import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { login as loginRequest } from '../services/auth'
import { setAuthToken } from '../services/api'

const STORAGE_KEY = 'voiceai_auth'

export const AuthContext = createContext(null)

function readStoredAuth() {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (!stored) {
      return null
    }

    const parsed = JSON.parse(stored)
    if (
      typeof parsed.token !== 'string'
      || !parsed.user
      || typeof parsed.user.id !== 'string'
      || typeof parsed.user.email !== 'string'
    ) {
      window.localStorage.removeItem(STORAGE_KEY)
      return null
    }

    return parsed
  } catch {
    window.localStorage.removeItem(STORAGE_KEY)
    return null
  }
}

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(() => readStoredAuth())

  useEffect(() => {
    setAuthToken(auth?.token ?? null)
  }, [auth])

  const login = useCallback(async (email, password) => {
    const result = await loginRequest(email, password)
    const nextAuth = { token: result.token, user: result.user }

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextAuth))
    setAuth(nextAuth)
    setAuthToken(result.token)
  }, [])

  const logout = useCallback(() => {
    window.localStorage.removeItem(STORAGE_KEY)
    setAuthToken(null)
    setAuth(null)
  }, [])

  const value = useMemo(() => ({
    user: auth?.user ?? null,
    token: auth?.token ?? null,
    isAuthenticated: Boolean(auth?.token && auth.user),
    login,
    logout,
  }), [auth, login, logout])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
