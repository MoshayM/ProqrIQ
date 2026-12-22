import { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId:   'com.proqriq.app',
  appName: 'ProqrIQ',
  webDir:  'dist',

  // Always load the live Vercel deployment — no APK rebuild needed for feature updates
  server: {
    url:              'https://proqriq.vercel.app',
    cleartext:        false,
    allowNavigation:  ['proqriq.vercel.app', '*.vercel.app'],
  },

  android: {
    backgroundColor:            '#1e2d4e',
    allowMixedContent:          false,
    captureInput:               true,
    webContentsDebuggingEnabled: false,
    minWebViewVersion:          80,
  },

  ios: {
    backgroundColor:    '#1e2d4e',
    contentInset:       'automatic',
    scrollEnabled:      true,
    allowsLinkPreview:  false,
  },

  plugins: {
    SplashScreen: {
      launchAutoHide:        true,
      launchShowDuration:    1800,
      backgroundColor:       '#1e2d4e',
      showSpinner:           false,
      splashFullScreen:      true,
      splashImmersive:       true,
      androidScaleType:      'CENTER_CROP',
      fadeInDuration:        200,
      fadeOutDuration:       300,
    },
    StatusBar: {
      style:             'dark',
      backgroundColor:   '#1e2d4e',
      overlaysWebView:   false,
    },
    Keyboard: {
      resize:              'body',
      style:               'dark',
      resizeOnFullScreen:  true,
    },
  },
}

export default config
