import { useEffect } from 'react'

// Detect Capacitor native runtime
export const isNative = typeof (window as any).Capacitor !== 'undefined' &&
  (window as any).Capacitor?.isNativePlatform?.() === true

export const nativePlatform: 'android' | 'ios' | 'web' =
  (window as any).Capacitor?.getPlatform?.() ?? 'web'

// Light tap feedback — no-op on web
export async function hapticLight() {
  if (!isNative) return
  try {
    const { Haptics, ImpactStyle } = await import('@capacitor/haptics')
    await Haptics.impact({ style: ImpactStyle.Light })
  } catch { /* plugin unavailable */ }
}

export async function hapticSuccess() {
  if (!isNative) return
  try {
    const { Haptics, NotificationType } = await import('@capacitor/haptics')
    await Haptics.notification({ type: NotificationType.Success })
  } catch { /* plugin unavailable */ }
}

// Network status hook
export function useNetworkStatus(onOffline?: () => void, onOnline?: () => void) {
  useEffect(() => {
    if (!isNative) return
    let unsub: (() => void) | undefined

    import('@capacitor/network').then(({ Network }) => {
      Network.addListener('networkStatusChange', status => {
        if (!status.connected) onOffline?.()
        else onOnline?.()
      }).then(handle => { unsub = () => handle.remove() })
    }).catch(() => {})

    return () => { unsub?.() }
  }, [])
}

// Android hardware back button
export function useAndroidBack(handler: () => void) {
  useEffect(() => {
    if (nativePlatform !== 'android') return
    let unsub: (() => void) | undefined

    import('@capacitor/app').then(({ App }) => {
      App.addListener('backButton', handler)
        .then(handle => { unsub = () => handle.remove() })
    }).catch(() => {})

    return () => { unsub?.() }
  }, [handler])
}
