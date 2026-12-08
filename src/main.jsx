import React from 'react'
import ReactDOM from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from '@/App.jsx'
import '@/index.css'

// Gracefully recover if Vite detects an outdated preloaded chunk after deploy or dev rebuild
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault()
    try {
      const key = 'wmg_vite_preload_reload_ts'
      const last = Number(sessionStorage.getItem(key) || '0')
      if (Date.now() - last > 15_000) {
        sessionStorage.setItem(key, String(Date.now()))
        window.location.reload()
      }
    } catch {
      window.location.reload()
    }
  })
}

if (import.meta.env.PROD) {
  // Auto-update service worker in production so deployments propagate to installed PWAs
  const updateSW = registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          registration.update().catch(() => {})
        }
      })
    },
    onNeedRefresh() {
      updateSW(true)
    },
  })
} else if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  // In local dev, clear any stale service worker so dynamic module imports are never intercepted
  navigator.serviceWorker.getRegistrations().then((regs) => {
    regs.forEach((reg) => reg.unregister().catch(() => {}))
  }).catch(() => {})
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <App />
)
