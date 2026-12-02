import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import './index.css'
// The Liquid Glass material, imported once for the whole app — the components
// that use it are no longer local, so no component pulls its own stylesheet in.
import '@dimitrisafendras/liquid-glass/styles.css'
// The accent palettes (blue/red x light/dark). Last, so its [data-palette]
// blocks land after index.css's neutral base.
import '@dimitrisafendras/liquid-glass/palettes.css'
import { seedTestData, clearTestData } from './lib/devSeed'

// Dev-only test-data helpers. Visit `?seed` to load a backlog of tummy/feed
// data (or `?unseed` to clear), then the URL param is stripped and the page
// reloads. Also exposed on `window` for the console.
if (import.meta.env.DEV) {
  ;(window as unknown as Record<string, unknown>).seedTestData = seedTestData
  ;(window as unknown as Record<string, unknown>).clearTestData = clearTestData
  const params = new URLSearchParams(window.location.search)
  if (params.has('seed') || params.has('unseed')) {
    if (params.has('unseed')) clearTestData()
    else seedTestData()
    params.delete('seed')
    params.delete('unseed')
    const qs = params.toString()
    window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : ''))
  }
}

/**
 * **On a phone the installed app opens on the feed log.** It is the page a
 * caregiver opens the app for, many times a day. Only the launch is moved: the
 * app as installed (`display-mode: standalone`, or the manifest's
 * `?source=pwa`), on a screen below `lg`, at the root, once a session — so the
 * Today tab still opens Today, and a browser tab or a desktop is not touched.
 * Before the router mounts, so no frame of Today is drawn first.
 */
try {
  const base = import.meta.env.BASE_URL
  const params = new URLSearchParams(window.location.search)
  const installed = window.matchMedia('(display-mode: standalone)').matches || params.get('source') === 'pwa'
  const phone = window.matchMedia('(max-width: 1023px)').matches
  const atRoot = window.location.pathname === base || window.location.pathname + '/' === base
  if (installed && atRoot && !sessionStorage.getItem('eda-launched')) {
    sessionStorage.setItem('eda-launched', '1')
    if (phone) window.history.replaceState(null, '', `${base}feed`)
    else if (params.has('source')) window.history.replaceState(null, '', base)
  }
} catch {
  // No session storage (a private window): the app opens on Today, as before.
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {/* Above the router on purpose: a render error anywhere — including in the
        shell itself — otherwise unmounts the tree and leaves a blank page that
        still returns 200. See `ErrorBoundary`. */}
    <ErrorBoundary>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <App />
      </BrowserRouter>
    </ErrorBoundary>
  </React.StrictMode>,
)

// Register the service worker for offline / installable PWA support.
// Scope is the Vite base path so it works under the GitHub Pages sub-path.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {})
  })
}
