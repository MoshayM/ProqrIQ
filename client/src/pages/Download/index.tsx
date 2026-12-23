import React, { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Download as DownloadIcon, ExternalLink, ChevronRight, ArrowLeft,
  Shield, Zap, Wifi, Bell, ChevronDown, CheckCircle2, AlertTriangle,
  Copy, Check, RefreshCw, Monitor, Smartphone, Globe,
} from 'lucide-react'
import { Logo } from '../../components/ui/logo'
import { DOWNLOADS, GH_RELEASES_PAGE, GH_API_RELEASES } from '../../config/downloads'

// ─── Constants ────────────────────────────────────────────────────────────────
const REPO        = 'MoshayM/ProqrIQ'
const GH_RELEASES = GH_RELEASES_PAGE
const APP_URL     = 'https://proqriq.vercel.app'

// ─── Platform SVG icons ───────────────────────────────────────────────────────
function AndroidIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M6.18 15.64a2.18 2.18 0 0 1-2.18-2.18V9.19a2.18 2.18 0 1 1 4.36 0v4.27a2.18 2.18 0 0 1-2.18 2.18m11.64 0a2.18 2.18 0 0 1-2.18-2.18V9.19a2.18 2.18 0 1 1 4.36 0v4.27a2.18 2.18 0 0 1-2.18 2.18M3.18 7.07h17.64v9.82a2.18 2.18 0 0 1-2.18 2.18H5.36a2.18 2.18 0 0 1-2.18-2.18V7.07m14.36-3.6-1.49 2.6H7.95l-1.49-2.6a.36.36 0 0 1 .13-.49.37.37 0 0 1 .5.12l1.46 2.52h6.9l1.46-2.52a.37.37 0 0 1 .5-.12.36.36 0 0 1 .13.49M9.5 4.09a.91.91 0 1 1-.91-.91.91.91 0 0 1 .91.91m6.82 0a.91.91 0 1 1-.91-.91.91.91 0 0 1 .91.91" />
    </svg>
  )
}

function AppleIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.8-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M13 3.5c.73-.83 1.94-1.46 2.94-1.5.13 1.17-.34 2.35-1.04 3.19-.69.85-1.83 1.51-2.95 1.42-.15-1.15.41-2.35 1.05-3.11z" />
    </svg>
  )
}

function WindowsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M3 12V6.75l6-1.32v6.57H3m17-9v8.75H11V5.26L20 3m0 18-9-1.26V11h9v10m-17 0v-6.5l6-1.09V21L3 21z" />
    </svg>
  )
}

function PWAIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
    </svg>
  )
}

// ─── GitHub releases hook ─────────────────────────────────────────────────────
interface ReleaseAsset {
  url: string
  name: string
  size: number    // bytes
}

interface PlatformRelease {
  version: string
  tag: string
  publishedAt: string
  asset: ReleaseAsset | null
  sha256: string | null
}

type ReleasesMap = Record<'android' | 'ios' | 'windows', PlatformRelease | null>

function parseSHA256(body: string): string | null {
  const m = body.match(/SHA256[:\s*`]+([a-f0-9]{64})/i)
  return m ? m[1] : null
}

function makeInitialReleases(): ReleasesMap {
  const seed = (d: typeof DOWNLOADS[keyof typeof DOWNLOADS], prefix: string): PlatformRelease => ({
    version: d.version,
    tag: `${prefix}${d.build}`,
    publishedAt: '',
    asset: { url: d.url, name: d.filename, size: 0 },
    sha256: null,
  })
  return {
    android: seed(DOWNLOADS.android, 'android-'),
    ios:     seed(DOWNLOADS.ios,     'ios-'),
    windows: seed(DOWNLOADS.windows, 'windows-'),
  }
}

function useGitHubReleases() {
  const [releases, setReleases] = useState<ReleasesMap>(makeInitialReleases)
  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState(false)

  const fetch_ = useCallback(async () => {
    setLoading(true); setError(false)
    try {
      const res  = await fetch(GH_API_RELEASES, {
        headers: { Accept: 'application/vnd.github.v3+json' },
      })
      if (!res.ok) throw new Error(`GitHub API ${res.status}`)
      const all: any[] = await res.json()

      const find = (prefix: string): PlatformRelease | null => {
        const r = all.find(r => r.tag_name.startsWith(prefix))
        if (!r) return null
        // prefer signed release; fall back to debug
        const asset: any = r.assets.find((a: any) =>
          /\.(apk|ipa|exe|msi)$/i.test(a.name) && !a.name.includes('unsigned')
        ) ?? r.assets.find((a: any) => /\.(apk|ipa|exe|msi)$/i.test(a.name)) ?? null

        return {
          version:     r.tag_name.replace(`${prefix}`, '').replace(/^v/, ''),
          tag:         r.tag_name,
          publishedAt: r.published_at,
          asset:       asset ? { url: asset.browser_download_url, name: asset.name, size: asset.size } : null,
          sha256:      r.body ? parseSHA256(r.body) : null,
        }
      }

      setReleases({ android: find('android-v'), ios: find('ios-v'), windows: find('windows-v') })
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetch_() }, [fetch_])
  return { releases, loading, error, refetch: fetch_ }
}

// ─── Platform detection ───────────────────────────────────────────────────────
type DetectedPlatform = 'android' | 'ios' | 'windows' | 'mac' | 'linux' | 'unknown'

function usePlatform(): DetectedPlatform {
  const [p, setP] = useState<DetectedPlatform>('unknown')
  useEffect(() => {
    const ua = navigator.userAgent
    if (/android/i.test(ua))                           setP('android')
    else if (/ipad|iphone|ipod/i.test(ua))             setP('ios')
    else if (/win/i.test(navigator.platform))          setP('windows')
    else if (/mac/i.test(navigator.platform))          setP('mac')
    else if (/linux/i.test(navigator.platform))        setP('linux')
  }, [])
  return p
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function fmtSize(bytes: number | null): string {
  if (!bytes) return ''
  const mb = bytes / 1024 / 1024
  return mb >= 1 ? ` · ${mb.toFixed(1)} MB` : ` · ${(bytes / 1024).toFixed(0)} KB`
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function CopyHash({ hash }: { hash: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    navigator.clipboard.writeText(hash).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <button onClick={copy} className="ml-1.5 inline-flex items-center gap-1 text-[#9aa3b2] hover:text-[#4a5568] transition-colors">
      {copied ? <Check className="w-3 h-3 text-green-500" /> : <Copy className="w-3 h-3" />}
    </button>
  )
}

// ─── Platform card ────────────────────────────────────────────────────────────
interface PlatformCardProps {
  platform: 'android' | 'ios' | 'windows' | 'pwa'
  title: string
  subtitle: string
  icon: React.ReactNode
  accentColor: string
  highlighted: boolean
  release: PlatformRelease | null
  releasesLoading: boolean
  primaryCta: string
  primaryHref: string | null
  fallbackHref: string
  steps: Array<string | React.ReactNode>
  note?: React.ReactNode
  comingSoon?: boolean
  delay?: number
}

function PlatformCard({
  platform, title, subtitle, icon, accentColor, highlighted,
  release, releasesLoading, primaryCta, primaryHref, fallbackHref,
  steps, note, comingSoon = false, delay = 0,
}: PlatformCardProps) {
  const [stepsOpen, setStepsOpen] = useState(false)
  const [hashOpen,  setHashOpen]  = useState(false)

  const href    = (release?.asset?.url ?? primaryHref) || fallbackHref
  const version = release?.version ? `v${release.version}` : null
  const size    = fmtSize(release?.asset?.size ?? null)
  const date    = release?.publishedAt ? fmtDate(release.publishedAt) : null

  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay, ease: [0.16, 1, 0.3, 1] }}
      className={[
        'bg-white rounded-2xl border overflow-hidden shadow-sm transition-shadow hover:shadow-md relative',
        highlighted
          ? 'border-[#1a56db] ring-2 ring-[#1a56db]/20 shadow-[0_0_0_4px_rgba(26,86,219,0.08)]'
          : 'border-[#e5e8ef]',
      ].join(' ')}
    >
      {highlighted && (
        <div className="absolute top-0 inset-x-0 h-0.5 bg-gradient-to-r from-[#1a56db] to-[#4f8ef7]" />
      )}

      <div className="p-6">
        {/* Header */}
        <div className="flex items-start gap-4 mb-5">
          <div className={`w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 ${accentColor}`}>
            {icon}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
              <h2 className="text-base font-bold text-[#0f1729]">{title}</h2>
              {highlighted && (
                <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-[#dbeafe] text-[#1a56db] uppercase tracking-wide">
                  Your platform
                </span>
              )}
              {comingSoon && (
                <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-600 uppercase tracking-wide">
                  Soon
                </span>
              )}
            </div>
            <p className="text-xs text-[#9aa3b2] leading-relaxed">{subtitle}</p>
          </div>
        </div>

        {/* Release metadata */}
        {!comingSoon && (
          <div className="mb-4 min-h-[20px]">
            {releasesLoading ? (
              <div className="flex items-center gap-1.5 text-xs text-[#9aa3b2]">
                <RefreshCw className="w-3 h-3 animate-spin" />
                Checking for latest build…
              </div>
            ) : release ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#9aa3b2]">
                {version && <span className="font-mono font-semibold text-[#4a5568]">{version}</span>}
                {size    && <span>{size.replace(' · ', '')}</span>}
                {date    && <span>Built {date}</span>}
              </div>
            ) : platform !== 'pwa' ? (
              <div className="flex items-center gap-1.5 text-xs text-amber-600">
                <AlertTriangle className="w-3 h-3 flex-shrink-0" />
                No build yet — CI runs on next push to master
              </div>
            ) : null}
          </div>
        )}

        {/* Primary CTA */}
        {comingSoon ? (
          <div className="w-full py-3 px-5 bg-[#f4f6fb] border border-[#e5e8ef] rounded-xl text-sm font-medium text-[#9aa3b2] text-center cursor-not-allowed select-none">
            Coming soon
          </div>
        ) : (
          <a
            href={href}
            download={platform !== 'pwa' ? (release?.asset?.name ?? undefined) : undefined}
            target={platform === 'pwa' ? '_self' : '_blank'}
            rel="noopener noreferrer"
            className={[
              'flex items-center justify-center gap-2 w-full py-3 px-5 rounded-xl text-sm font-semibold transition-colors',
              highlighted
                ? 'bg-[#1a56db] hover:bg-[#1648b8] text-white'
                : 'bg-[#1e2d4e] hover:bg-[#162244] text-white',
            ].join(' ')}
          >
            <DownloadIcon className="w-4 h-4" />
            {releasesLoading && platform !== 'pwa'
              ? 'Loading…'
              : `${primaryCta}${version && !releasesLoading ? ` ${version}` : ''}`
            }
            {platform !== 'pwa' && <ExternalLink className="w-3 h-3 opacity-60" />}
          </a>
        )}

        {/* SHA256 */}
        {release?.sha256 && (
          <div className="mt-3">
            <button
              onClick={() => setHashOpen(v => !v)}
              className="flex items-center gap-1 text-[10px] text-[#9aa3b2] hover:text-[#4a5568] transition-colors font-mono"
            >
              <Shield className="w-3 h-3" />
              SHA256 checksum
              <ChevronDown className={`w-3 h-3 transition-transform ${hashOpen ? 'rotate-180' : ''}`} />
            </button>
            <AnimatePresence>
              {hashOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="overflow-hidden"
                >
                  <div className="mt-2 flex items-start gap-1.5 bg-[#f4f6fb] rounded-lg px-3 py-2">
                    <code className="text-[9px] font-mono text-[#4a5568] break-all leading-relaxed flex-1">
                      {release.sha256}
                    </code>
                    <CopyHash hash={release.sha256} />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* Install steps */}
        <div className="mt-3 border-t border-[#f4f6fb] pt-3">
          <button
            onClick={() => setStepsOpen(v => !v)}
            className="flex items-center gap-1.5 text-xs text-[#9aa3b2] hover:text-[#4a5568] transition-colors w-full text-left"
          >
            <ChevronDown className={`w-3.5 h-3.5 transition-transform flex-shrink-0 ${stepsOpen ? 'rotate-180' : ''}`} />
            How to install
          </button>
          <AnimatePresence>
            {stepsOpen && (
              <motion.ol
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.25 }}
                className="overflow-hidden mt-3 space-y-2.5"
              >
                {steps.map((step, i) => (
                  <li key={i} className="flex items-start gap-2.5">
                    <span className="flex-shrink-0 w-4.5 h-4.5 w-5 h-5 rounded-full bg-[#1e2d4e] text-white text-[9px] font-bold flex items-center justify-center mt-0.5">
                      {i + 1}
                    </span>
                    <span className="text-xs text-[#4a5568] leading-relaxed">{step}</span>
                  </li>
                ))}
              </motion.ol>
            )}
          </AnimatePresence>
        </div>

        {/* Note */}
        {note && <p className="mt-3 text-[10px] text-[#9aa3b2] leading-relaxed">{note}</p>}
      </div>
    </motion.div>
  )
}

// ─── Main page ────────────────────────────────────────────────────────────────
const FEATURES = [
  { icon: Monitor,    label: 'Full-screen, no browser UI',  desc: 'No address bar, no browser tabs — ProqrIQ fills the whole screen' },
  { icon: Smartphone, label: 'Hardware back / gestures',    desc: 'Android back button and iOS swipe-back work naturally in the native shell' },
  { icon: Zap,        label: 'Always up-to-date',           desc: 'The shell loads proqriq.vercel.app — every feature update is live immediately' },
  { icon: Wifi,       label: 'Offline-aware',               desc: 'Clear messaging when connectivity drops; API calls queue and retry automatically' },
  { icon: Bell,       label: 'Native notifications',        desc: 'Quote approvals and batch completions appear as system push alerts' },
  { icon: Shield,     label: 'Signed & verified builds',    desc: 'APKs/EXEs are built by GitHub Actions CI and SHA256-checksummed on every release' },
]

export default function Download() {
  const platform = usePlatform()
  const { releases, loading: relLoading, error: relError, refetch } = useGitHubReleases()

  return (
    <div className="min-h-screen bg-[#f4f6fb]">
      {/* Nav */}
      <nav className="sticky top-0 z-30 bg-white/80 backdrop-blur border-b border-[#e5e8ef]">
        <div className="max-w-5xl mx-auto px-6 h-14 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5">
            <Logo size="sm" />
          </Link>
          <Link to="/login" className="text-sm font-medium text-[#0f1729] hover:text-[#1a56db] transition-colors flex items-center gap-1">
            Sign in <ChevronRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </nav>

      <div className="max-w-5xl mx-auto px-6 py-14">

        {/* ── Hero ─────────────────────────────────────────────────── */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="text-center mb-12"
        >
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-[#e8f0fe] text-[#1a56db] mb-5">
            <DownloadIcon className="w-3.5 h-3.5" />
            Native apps + PWA — one codebase
          </span>
          <h1 className="text-4xl font-extrabold text-[#0f1729] tracking-tight mb-3">
            Get ProqrIQ on your device
          </h1>
          <p className="text-lg text-[#9aa3b2] max-w-2xl mx-auto">
            Download a true standalone app for Android, iOS, or Windows — built with
            Capacitor and Tauri from the same React codebase, always connecting to your
            live Vercel deployment.
          </p>

          {/* Platform detection pill */}
          {platform !== 'unknown' && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.3 }}
              className="mt-5 inline-flex items-center gap-2 px-4 py-2 bg-green-50 border border-green-200 rounded-xl text-sm text-green-700 font-medium"
            >
              <CheckCircle2 className="w-4 h-4" />
              {platform === 'android'  && 'Android detected — scroll to your download below'}
              {platform === 'ios'      && 'iPhone/iPad detected — see the iOS card below'}
              {platform === 'windows'  && 'Windows detected — download the native .exe below'}
              {(platform === 'mac' || platform === 'linux') && 'Use the PWA or iOS/Android app — no desktop wrapper yet for this OS'}
            </motion.div>
          )}

          {/* API error notice */}
          {relError && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-700"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Could not reach GitHub API — showing fallback links.
              <button onClick={refetch} className="underline font-semibold">Retry</button>
            </motion.div>
          )}
        </motion.div>

        {/* ── Platform cards ────────────────────────────────────────── */}
        <div className="grid sm:grid-cols-2 gap-5 mb-14">

          {/* Android */}
          <PlatformCard
            platform="android"
            title="Android"
            subtitle="Native APK — Capacitor shell loading proqriq.vercel.app. No Play Store needed."
            icon={<AndroidIcon className="w-6 h-6 text-[#3ddc84]" />}
            accentColor="bg-[#e8faf0]"
            highlighted={platform === 'android'}
            release={releases.android}
            releasesLoading={relLoading}
            primaryCta="Download APK"
            primaryHref={`${GH_RELEASES}/latest`}
            fallbackHref={`${GH_RELEASES}/latest`}
            delay={0.08}
            steps={[
              'Tap "Download APK" — your browser downloads the file.',
              <span key="2">On your device: <strong>Settings → Security → Install unknown apps</strong> → enable for your browser or Files app.</span>,
              'Open the downloaded APK from your notifications or Downloads folder and tap <strong>Install</strong>.',
              'Open ProqrIQ and sign in — the app loads the live Vercel deployment.',
            ]}
            note="Minimum Android 8.0 (API 26) · Uses system WebView · ~12 MB download · Re-install only needed for shell updates, not feature releases."
          />

          {/* iOS */}
          <PlatformCard
            platform="ios"
            title="iOS"
            subtitle="Capacitor IPA for sideloading, or add the PWA to your home screen today."
            icon={<AppleIcon className="w-6 h-6 text-[#555]" />}
            accentColor="bg-[#f4f6fb]"
            highlighted={platform === 'ios'}
            release={releases.ios}
            releasesLoading={relLoading}
            primaryCta="Download IPA"
            primaryHref={releases.ios?.asset?.url ?? `${GH_RELEASES}/latest`}
            fallbackHref={`${GH_RELEASES}/latest`}
            delay={0.14}
            steps={[
              <span key="1">Download the <code>.ipa</code> file from GitHub Releases.</span>,
              <span key="2">Install <a href="https://altstore.io" target="_blank" rel="noopener noreferrer" className="text-[#1a56db] underline">AltStore</a> (free) or <a href="https://sideloadly.io" target="_blank" rel="noopener noreferrer" className="text-[#1a56db] underline">Sideloadly</a> on your Mac or PC.</span>,
              'Connect your iPhone/iPad via USB and trust the computer.',
              'Drag the .ipa into AltStore or Sideloadly and sign with your Apple ID.',
              <span key="5">On device: <strong>Settings → General → VPN & Device Management</strong> → trust the developer certificate.</span>,
            ]}
            note={
              <>
                <span className="font-semibold text-amber-600">Free Apple ID</span>: requires re-sign every 7 days with AltStore.
                Apple Developer account ($99/yr) removes this limit.{' '}
                <span className="font-semibold">Quickest alternative</span>: use{' '}
                <a href={APP_URL} className="underline text-[#1a56db]">Safari → Share → Add to Home Screen</a>{' '}
                for a near-native PWA install with no sideloading.
              </>
            }
          />

          {/* Windows */}
          <PlatformCard
            platform="windows"
            title="Windows"
            subtitle="Tauri v2 wrapper — no browser chrome, uses system WebView2 (built into Windows 10/11)."
            icon={<WindowsIcon className="w-6 h-6 text-[#0078d4]" />}
            accentColor="bg-[#e8f4fd]"
            highlighted={platform === 'windows'}
            release={releases.windows}
            releasesLoading={relLoading}
            primaryCta="Download for Windows"
            primaryHref={releases.windows?.asset?.url ?? `${GH_RELEASES}/latest`}
            fallbackHref={`${GH_RELEASES}/latest`}
            delay={0.20}
            steps={[
              'Click "Download for Windows" — the .exe starts downloading.',
              <span key="2"><strong>Browser download warning</strong> ("isn't commonly downloaded"): click the <em>⋯ menu</em> next to the download → <em>Keep</em> → <em>Show more</em> → <em>Keep anyway</em>. This appears because the build is currently unsigned.</span>,
              <span key="3"><strong>Windows SmartScreen</strong> may appear when you run it — click <em>More info → Run anyway</em>. The installer is built by GitHub Actions CI and SHA256-verified.</span>,
              'ProqrIQ installs to your user directory — no admin rights needed.',
              'Launch from Start or the desktop shortcut.',
            ]}
            note="Requires Windows 10 (build 1803+) or Windows 11 · WebView2 ships pre-installed on all current Windows · ~15 MB installer · Always loads the live proqriq.vercel.app."
          />

          {/* PWA / Any platform */}
          <PlatformCard
            platform="pwa"
            title="Progressive Web App"
            subtitle="Zero install on any device or OS — works on Android, iOS, Windows, Mac, Linux."
            icon={<PWAIcon className="w-6 h-6 text-[#e85c1a]" />}
            accentColor="bg-[#fff3ee]"
            highlighted={false}
            release={null}
            releasesLoading={false}
            primaryCta="Open ProqrIQ in browser"
            primaryHref={APP_URL}
            fallbackHref={APP_URL}
            delay={0.26}
            steps={[
              <span key="1"><strong>Android (Chrome)</strong>: tap the ⋮ menu → <em>Add to Home Screen</em> → Install.</span>,
              <span key="2"><strong>iOS (Safari)</strong>: tap the Share icon <em>□↑</em> → <em>Add to Home Screen</em>.</span>,
              <span key="3"><strong>Windows/Mac (Chrome/Edge)</strong>: click the install icon in the address bar → <em>Install ProqrIQ</em>.</span>,
              'Sign in with your existing credentials — all data is on the server.',
            ]}
            note="No download required. Runs as a full-screen app on home screen. PWA is always up-to-date and works across all platforms without installing anything."
          />
        </div>

        {/* ── Feature grid ──────────────────────────────────────────── */}
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35 }}
          className="bg-white rounded-2xl border border-[#e5e8ef] p-8 mb-10"
        >
          <h2 className="text-base font-bold text-[#0f1729] mb-7 text-center">
            Why use the native app vs. the browser
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {FEATURES.map(({ icon: Icon, label, desc }) => (
              <div key={label} className="flex gap-3">
                <div className="w-9 h-9 rounded-lg bg-[#f0f4ff] flex items-center justify-center flex-shrink-0">
                  <Icon className="w-4 h-4 text-[#1e2d4e]" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#0f1729]">{label}</p>
                  <p className="text-xs text-[#9aa3b2] mt-0.5 leading-relaxed">{desc}</p>
                </div>
              </div>
            ))}
          </div>
        </motion.section>

        {/* ── How we build & sign ───────────────────────────────────── */}
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.42 }}
          className="bg-white rounded-2xl border border-[#e5e8ef] p-8 mb-10"
        >
          <div className="flex items-center gap-3 mb-6">
            <div className="w-9 h-9 rounded-lg bg-[#f0f4ff] flex items-center justify-center">
              <Shield className="w-4 h-4 text-[#1e2d4e]" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#0f1729]">How we build and sign</h2>
              <p className="text-xs text-[#9aa3b2]">Transparency on the CI pipeline and security model</p>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-6">
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-[#0f1729]">Build pipeline</h3>
              <ul className="space-y-2.5 text-sm text-[#4a5568]">
                <li className="flex gap-2">
                  <CheckCircle2 className="w-4 h-4 text-green-500 flex-shrink-0 mt-0.5" />
                  <span><strong>Android APK/AAB</strong> — built by GitHub Actions (<code>build-android.yml</code>) using Capacitor CLI + Gradle on Ubuntu. No secrets needed for a debug APK.</span>
                </li>
                <li className="flex gap-2">
                  <CheckCircle2 className="w-4 h-4 text-green-500 flex-shrink-0 mt-0.5" />
                  <span><strong>iOS IPA</strong> — built on <code>macos-latest</code> runner with Xcode + CocoaPods. Unsigned for sideloading; signed with your Apple Dev account for TestFlight.</span>
                </li>
                <li className="flex gap-2">
                  <CheckCircle2 className="w-4 h-4 text-green-500 flex-shrink-0 mt-0.5" />
                  <span><strong>Windows .exe</strong> — built on <code>windows-latest</code> using Tauri v2 + Rust + WebView2. NSIS user-installer, no admin rights required.</span>
                </li>
                <li className="flex gap-2">
                  <CheckCircle2 className="w-4 h-4 text-green-500 flex-shrink-0 mt-0.5" />
                  <span>SHA256 checksums are computed by CI and embedded in every GitHub Release body — verify before installing.</span>
                </li>
              </ul>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-[#0f1729]">Code signing roadmap</h3>
              <ul className="space-y-2.5 text-sm text-[#4a5568]">
                <li className="flex gap-2">
                  <div className="w-4 h-4 rounded-full border-2 border-amber-400 flex-shrink-0 mt-0.5" />
                  <span><strong>Android</strong>: current builds use a debug keystore. Production release signing (with a Keystore stored as a GitHub secret) is planned for the Play Store submission.</span>
                </li>
                <li className="flex gap-2">
                  <div className="w-4 h-4 rounded-full border-2 border-amber-400 flex-shrink-0 mt-0.5" />
                  <span><strong>Windows</strong>: current builds are unsigned. Edge/Chrome will show "isn't commonly downloaded" — click <em>⋯ → Keep → Keep anyway</em>. Windows SmartScreen on run: <em>More info → Run anyway</em>. Code-signing is planned for v1.0.</span>
                </li>
                <li className="flex gap-2">
                  <div className="w-4 h-4 rounded-full border-2 border-amber-400 flex-shrink-0 mt-0.5" />
                  <span><strong>iOS</strong>: TestFlight / App Store submission requires an Apple Developer account ($99/yr). The sideloaded IPA works without it today.</span>
                </li>
                <li className="flex gap-2">
                  <CheckCircle2 className="w-4 h-4 text-green-500 flex-shrink-0 mt-0.5" />
                  <span><strong>No local data</strong>: the native shell is a thin wrapper. All business data lives on your Vercel/Turso backend — no sensitive data is ever written to the device.</span>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-6 pt-5 border-t border-[#f4f6fb] flex flex-wrap gap-4 text-xs text-[#9aa3b2]">
            <span>Built with <strong className="text-[#4a5568]">Capacitor v9</strong> (Android/iOS)</span>
            <span>·</span>
            <span>Built with <strong className="text-[#4a5568]">Tauri v2</strong> (Windows)</span>
            <span>·</span>
            <a href={`https://github.com/${REPO}/actions`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 hover:text-[#4a5568] transition-colors">
              View CI runs <ExternalLink className="w-2.5 h-2.5" />
            </a>
            <span>·</span>
            <a href={GH_RELEASES} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 hover:text-[#4a5568] transition-colors">
              All releases <ExternalLink className="w-2.5 h-2.5" />
            </a>
          </div>
        </motion.section>

        {/* ── Latest release status ─────────────────────────────────── */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.48 }}
          className="bg-[#fafbff] border border-[#e5e8ef] rounded-2xl p-6 mb-10"
        >
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-[#0f1729]">Latest builds</h2>
            <button onClick={refetch} className="flex items-center gap-1.5 text-xs text-[#9aa3b2] hover:text-[#4a5568] transition-colors">
              <RefreshCw className="w-3 h-3" />
              Refresh
            </button>
          </div>
          <div className="grid sm:grid-cols-3 gap-3 text-xs">
            {(['android', 'ios', 'windows'] as const).map(p => {
              const r = releases[p]
              return (
                <div key={p} className="flex items-center gap-2 bg-white rounded-xl border border-[#e5e8ef] px-3 py-2.5">
                  <div className={`w-2 h-2 rounded-full flex-shrink-0 ${
                    relLoading ? 'bg-[#e5e8ef] animate-pulse' :
                    r ? 'bg-green-400' : 'bg-amber-300'
                  }`} />
                  <span className="font-semibold text-[#0f1729] capitalize">{p}</span>
                  <span className="text-[#9aa3b2] ml-auto">
                    {relLoading ? '…' : r ? `v${r.version}` : 'No build'}
                  </span>
                </div>
              )
            })}
          </div>
        </motion.section>

        {/* ── Back ─────────────────────────────────────────────────── */}
        <div className="text-center">
          <Link to="/login" className="inline-flex items-center gap-1.5 text-sm text-[#9aa3b2] hover:text-[#4a5568]">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to sign in
          </Link>
        </div>
      </div>
    </div>
  )
}
