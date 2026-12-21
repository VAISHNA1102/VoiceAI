import { useState } from 'react'
import axios from 'axios'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'

function getErrorMessage(error) {
  if (!axios.isAxiosError(error)) {
    return 'Unable to sign in. Please try again.'
  }

  if (!error.response) {
    return 'Unable to reach the server. Check your connection and try again.'
  }

  if (error.response.status === 401) {
    return 'The email or password is incorrect.'
  }

  const data = error.response.data

  if (data.errors?.[0]?.message) {
    return data.errors[0].message
  }

  if (data.message) {
    return data.message
  }

  return 'The server could not sign you in. Please try again.'
}

function utf8ByteLength(value) {
  return new TextEncoder().encode(value).length
}

export function LoginPage() {
  const navigate = useNavigate()
  const { login } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [errors, setErrors] = useState({})
  const [serverError, setServerError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  function validate() {
    const nextErrors = {}
    const normalizedEmail = email.trim()

    if (!normalizedEmail) {
      nextErrors.email = 'Email is required.'
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      nextErrors.email = 'Enter a valid email address.'
    }

    if (!password) {
      nextErrors.password = 'Password is required.'
    } else if (utf8ByteLength(password) > 72) {
      nextErrors.password = 'Password must not exceed 72 bytes.'
    }

    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setServerError('')

    if (!validate()) {
      return
    }

    setIsSubmitting(true)
    try {
      await login(email.trim().toLowerCase(), password)
      navigate('/dashboard', { replace: true })
    } catch (error) {
      setServerError(getErrorMessage(error))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="grid min-h-screen lg:grid-cols-[minmax(0,1.05fr)_minmax(420px,0.95fr)]">
        <section className="relative hidden overflow-hidden bg-indigo-950 lg:flex lg:flex-col lg:justify-between">
          <div className="absolute inset-0 opacity-25">
            <div className="absolute -left-24 top-16 h-72 w-72 rounded-full bg-indigo-500 blur-3xl" />
            <div className="absolute bottom-8 right-8 h-80 w-80 rounded-full bg-cyan-400 blur-3xl" />
          </div>
          <div className="relative px-14 py-12">
            <div className="flex items-center gap-3 text-white">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/10 text-lg font-bold ring-1 ring-white/20">
                V
              </span>
              <span className="text-lg font-semibold tracking-tight">
                VoiceAI Intake
              </span>
            </div>
          </div>
          <div className="relative max-w-xl px-14 pb-16">
            <p className="text-sm font-semibold uppercase tracking-[0.22em] text-indigo-300">
              Candidate intelligence
            </p>
            <h2 className="mt-5 text-4xl font-semibold leading-tight text-white">
              Turn every candidate conversation into structured insight.
            </h2>
            <p className="mt-5 text-base leading-7 text-indigo-100/80">
              Review resumes, prepare focused questions and keep call assessments
              clear, consistent and ready for HR review.
            </p>
          </div>
        </section>

        <section className="flex items-center justify-center px-6 py-12 sm:px-10">
          <div className="w-full max-w-md">
            <div className="mb-10 flex items-center gap-3 lg:hidden">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-950 text-lg font-bold text-white">
                V
              </span>
              <span className="font-semibold text-slate-950">VoiceAI Intake</span>
            </div>

            <div>
              <p className="text-sm font-semibold text-indigo-700">Welcome back</p>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">
                Sign in to your workspace
              </h1>
              <p className="mt-3 text-sm leading-6 text-slate-600">
                Use your administrator-provided HR account to continue.
              </p>
            </div>

            <form className="mt-8 space-y-5" onSubmit={handleSubmit} noValidate>
              {serverError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
                >
                  {serverError}
                </div>
              )}

              <div>
                <label htmlFor="email" className="block text-sm font-medium text-slate-700">
                  Email address
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value)
                    setErrors((current) => ({ ...current, email: undefined }))
                  }}
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={errors.email ? 'email-error' : undefined}
                  className="mt-2 h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
                  placeholder="you@company.com"
                />
                {errors.email && (
                  <p id="email-error" className="mt-2 text-sm text-rose-600">
                    {errors.email}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="password" className="block text-sm font-medium text-slate-700">
                  Password
                </label>
                <div className="relative mt-2">
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value)
                      setErrors((current) => ({ ...current, password: undefined }))
                    }}
                    aria-invalid={Boolean(errors.password)}
                    aria-describedby={errors.password ? 'password-error' : undefined}
                    className="h-12 w-full rounded-xl border border-slate-300 bg-white px-4 pr-24 text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
                    placeholder="Enter your password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    className="absolute inset-y-0 right-0 px-4 text-sm font-medium text-indigo-700 hover:text-indigo-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
                {errors.password && (
                  <p id="password-error" className="mt-2 text-sm text-rose-600">
                    {errors.password}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex h-12 w-full items-center justify-center rounded-xl bg-indigo-700 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {isSubmitting ? (
                  <>
                    <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                    Signing in...
                  </>
                ) : (
                  'Sign in'
                )}
              </button>
            </form>

            <p className="mt-8 text-center text-xs leading-5 text-slate-500">
              HR accounts are created by an administrator.
            </p>
          </div>
        </section>
      </div>
    </div>
  )
}
