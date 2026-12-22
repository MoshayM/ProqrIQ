import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import App from './App'
import './styles/index.css'

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 60_000 } },
})

async function initNative() {
  const cap = (window as any).Capacitor
  if (!cap?.isNativePlatform?.()) return

  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar')
    await StatusBar.setStyle({ style: Style.Dark })
    await StatusBar.setBackgroundColor({ color: '#1e2d4e' })
  } catch { /* plugin unavailable */ }

  try {
    const { SplashScreen } = await import('@capacitor/splash-screen')
    await SplashScreen.hide({ fadeOutDuration: 300 })
  } catch { /* plugin unavailable */ }

  try {
    const { Keyboard } = await import('@capacitor/keyboard')
    await Keyboard.setAccessoryBarVisible({ isVisible: false })
  } catch { /* plugin unavailable */ }

  // Add safe-area CSS vars for notched devices
  document.documentElement.style.setProperty('--sat', 'env(safe-area-inset-top)')
  document.documentElement.style.setProperty('--sar', 'env(safe-area-inset-right)')
  document.documentElement.style.setProperty('--sab', 'env(safe-area-inset-bottom)')
  document.documentElement.style.setProperty('--sal', 'env(safe-area-inset-left)')
}

initNative().catch(console.error)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
        <Toaster position="top-right" richColors />
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
)
