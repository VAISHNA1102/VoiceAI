import { useEffect, useState } from 'react'
import { BrowserRouter } from 'react-router-dom'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { AuthProvider } from './contexts/AuthContext'
import { AppRoutes } from './routes/AppRoutes'

function App() {
  const [isOffline, setIsOffline] = useState(() => !navigator.onLine)
  const [installPrompt, setInstallPrompt] = useState(null)
  const [isIos, setIsIos] = useState(false)
  const [isStandalone, setIsStandalone] = useState(false)
  const [installError, setInstallError] = useState('')
  const [serviceWorkerError, setServiceWorkerError] = useState('')
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError: () => {
      setServiceWorkerError('Offline support could not be initialized.')
    },
  })

  useEffect(() => {
    const updateNetworkStatus = () => setIsOffline(!navigator.onLine)
    const handleInstallPrompt = (event) => {
      event.preventDefault()
      setInstallPrompt(event)
    }
    const handleInstalled = () => {
      setInstallPrompt(null)
      setIsStandalone(true)
    }
    const standaloneQuery = window.matchMedia('(display-mode: standalone)')
    const standalone = standaloneQuery.matches || navigator.standalone === true
    const userAgent = navigator.userAgent || ''
    const isAppleMobile = /iphone|ipad|ipod/i.test(userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

    setIsStandalone(standalone)
    setIsIos(isAppleMobile && !standalone)
    window.addEventListener('online', updateNetworkStatus)
    window.addEventListener('offline', updateNetworkStatus)
    window.addEventListener('beforeinstallprompt', handleInstallPrompt)
    window.addEventListener('appinstalled', handleInstalled)

    return () => {
      window.removeEventListener('online', updateNetworkStatus)
      window.removeEventListener('offline', updateNetworkStatus)
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt)
      window.removeEventListener('appinstalled', handleInstalled)
    }
  }, [])

  async function handleInstall() {
    if (!installPrompt) {
      return
    }

    try {
      await installPrompt.prompt()
      await installPrompt.userChoice
      setInstallPrompt(null)
      setInstallError('')
    } catch {
      setInstallError('Installation could not be started. Use your browser menu to install VoiceAI.')
    }
  }

  return (
    <AuthProvider>
      <div className="min-h-screen">
        <div className="mx-auto max-w-7xl space-y-2 px-4 pt-3">
          {isOffline && (
            <p
              role="alert"
              className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            >
              You are offline. Server-backed actions require a connection; unsaved changes remain only in this tab.
            </p>
          )}
          {offlineReady && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
            >
              <span>
                The application shell is available offline. Candidate data and server actions still require a connection.
              </span>
              <button
                type="button"
                onClick={() => setOfflineReady(false)}
                className="font-semibold underline"
              >
                Dismiss
              </button>
            </div>
          )}
          {needRefresh && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900"
            >
              <span>An update is ready. Save any active work before updating.</span>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => updateServiceWorker()}
                  className="font-semibold underline"
                >
                  Update now
                </button>
                <button
                  type="button"
                  onClick={() => setNeedRefresh(false)}
                  className="font-semibold underline"
                >
                  Later
                </button>
              </div>
            </div>
          )}
          {installPrompt && !isStandalone && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
              <span>Install VoiceAI for quicker access from this device.</span>
              <button
                type="button"
                onClick={handleInstall}
                className="font-semibold text-indigo-700 underline"
              >
                Install app
              </button>
            </div>
          )}
          {isIos && !installPrompt && !isStandalone && (
            <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
              To install VoiceAI, open the browser Share menu and choose “Add to Home Screen”.
            </p>
          )}
          {(installError || serviceWorkerError) && (
            <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {installError || serviceWorkerError}
            </p>
          )}
        </div>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </div>
    </AuthProvider>
  )
}

export default App
