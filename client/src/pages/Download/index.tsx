import React, { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  Smartphone, Apple, Download as DownloadIcon, CheckCircle2, ExternalLink,
  Shield, Zap, Wifi, Bell, ChevronRight, ArrowLeft,
} from 'lucide-react'
import { Logo } from '../../components/ui/logo'

const GITHUB_RELEASES = 'https://github.com/MoshayM/ProqrIQ/releases'
const ANDROID_LATEST  = `${GITHUB_RELEASES}/latest`
const IOS_LATEST      = `${GITHUB_RELEASES}/latest`

function PlatformCard({
  icon, title, subtitle, steps, badge, cta, ctaHref, note, delay,
}: {
  icon: React.ReactNode
  title: string
  subtitle: string
  steps: string[]
  badge: string
  cta: string
  ctaHref: string
  note?: string
  delay: number
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay, ease: [0.16, 1, 0.3, 1] }}
      className="bg-white rounded-2xl border border-[#e5e8ef] overflow-hidden shadow-sm hover:shadow-md transition-shadow"
    >
      <div className="p-7">
        {/* Header */}
        <div className="flex items-start gap-4 mb-6">
          <div className="w-12 h-12 rounded-xl bg-[#f0f4ff] flex items-center justify-center flex-shrink-0">
            {icon}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-0.5">
              <h2 className="text-lg font-bold text-[#0f1729]">{title}</h2>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#e8f5e9] text-green-700">
                {badge}
              </span>
            </div>
            <p className="text-sm text-[#9aa3b2]">{subtitle}</p>
          </div>
        </div>

        {/* Steps */}
        <ol className="space-y-3 mb-6">
          {steps.map((step, i) => (
            <li key={i} className="flex items-start gap-3">
              <span className="flex-shrink-0 w-5 h-5 rounded-full bg-[#1e2d4e] text-white text-[10px] font-bold flex items-center justify-center mt-0.5">
                {i + 1}
              </span>
              <span className="text-sm text-[#4a5568] leading-relaxed">{step}</span>
            </li>
          ))}
        </ol>

        {/* CTA */}
        <a
          href={ctaHref}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-2 w-full py-3 px-5 bg-[#1e2d4e] text-white text-sm font-semibold rounded-xl hover:bg-[#162244] transition-colors"
        >
          <DownloadIcon className="w-4 h-4" />
          {cta}
          <ExternalLink className="w-3.5 h-3.5 opacity-60" />
        </a>

        {note && (
          <p className="mt-3 text-xs text-[#9aa3b2] text-center">{note}</p>
        )}
      </div>
    </motion.div>
  )
}

const FEATURES = [
  { icon: Zap,    label: 'Always up-to-date',  desc: 'App loads the live version automatically — no updates needed' },
  { icon: Shield, label: 'Secure & private',    desc: 'All data stays on your Vercel backend — nothing stored locally' },
  { icon: Wifi,   label: 'Offline-aware',       desc: 'Shows a clear message when connectivity is lost' },
  { icon: Bell,   label: 'Native notifications', desc: 'Quote approvals and batch completions land as push alerts' },
]

export default function Download() {
  const [userAgent, setUserAgent] = useState('')
  useEffect(() => { setUserAgent(navigator.userAgent) }, [])

  const isAndroid = /android/i.test(userAgent)
  const isIOS     = /ipad|iphone|ipod/i.test(userAgent)

  return (
    <div className="min-h-screen bg-[#f4f6fb]">
      {/* Nav */}
      <nav className="sticky top-0 z-30 bg-white/80 backdrop-blur border-b border-[#e5e8ef]">
        <div className="max-w-5xl mx-auto px-6 h-14 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5">
            <Logo size="sm" />
          </Link>
          <Link to="/login" className="text-sm font-medium text-[#0f1729] hover:text-brand transition-colors flex items-center gap-1">
            Sign in <ChevronRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </nav>

      <div className="max-w-5xl mx-auto px-6 py-16">
        {/* Hero */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="text-center mb-14"
        >
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-[#e8f0fe] text-[#1a56db] mb-5">
            <Smartphone className="w-3.5 h-3.5" />
            Native mobile apps available
          </span>
          <h1 className="text-4xl font-extrabold text-[#0f1729] tracking-tight mb-3">
            ProqrIQ on your phone
          </h1>
          <p className="text-lg text-[#9aa3b2] max-w-xl mx-auto">
            Install the native app for a full-screen experience with native gestures,
            status bar integration, and hardware back-button support.
          </p>

          {(isAndroid || isIOS) && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.3 }}
              className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 bg-green-50 border border-green-200 rounded-xl text-sm text-green-700 font-medium"
            >
              <CheckCircle2 className="w-4 h-4" />
              {isAndroid ? 'Android device detected — download the APK below' : 'iOS device detected — see iOS instructions below'}
            </motion.div>
          )}
        </motion.div>

        {/* Platform cards */}
        <div className="grid md:grid-cols-2 gap-6 mb-16">
          <PlatformCard
            icon={<Smartphone className="w-6 h-6 text-[#1e2d4e]" />}
            title="Android"
            subtitle="APK — direct install, no Play Store needed"
            badge="Free download"
            delay={0.1}
            steps={[
              'Tap the button below to open the GitHub release page',
              'Download the file ending in -debug.apk',
              'On your device: Settings → Security → Install unknown apps → enable for your browser',
              'Open the downloaded APK from your notifications or Downloads folder and tap Install',
              'Open ProqrIQ and sign in with your existing account',
            ]}
            cta="Download Android APK"
            ctaHref={ANDROID_LATEST}
            note="Minimum Android 8.0 (API 26) · ~8 MB download"
          />

          <PlatformCard
            icon={<Apple className="w-6 h-6 text-[#1e2d4e]" />}
            title="iOS"
            subtitle="IPA — side-load via AltStore or Sideloadly"
            badge="Free download"
            delay={0.2}
            steps={[
              'Download the .ipa file from the GitHub release below',
              'Install AltStore (altstore.io) or Sideloadly (sideloadly.io) on your Mac or PC',
              'Connect your iPhone/iPad via USB and trust the computer',
              'Drag the .ipa into AltStore or Sideloadly and sign with your free Apple ID',
              'On your device: Settings → General → VPN & Device Management → trust the certificate',
            ]}
            cta="Download iOS IPA"
            ctaHref={IOS_LATEST}
            note="Requires iOS 14+ · Free Apple ID works (re-sign every 7 days). Apple Developer account removes that limit."
          />
        </div>

        {/* Feature highlights */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35 }}
          className="bg-white rounded-2xl border border-[#e5e8ef] p-8 mb-12"
        >
          <h2 className="text-base font-bold text-[#0f1729] mb-6 text-center">What makes the native app different</h2>
          <div className="grid sm:grid-cols-2 gap-5">
            {FEATURES.map(({ icon: Icon, label, desc }) => (
              <div key={label} className="flex gap-3">
                <div className="w-9 h-9 rounded-lg bg-[#f0f4ff] flex items-center justify-center flex-shrink-0">
                  <Icon className="w-4.5 h-4.5 text-[#1e2d4e]" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#0f1729]">{label}</p>
                  <p className="text-xs text-[#9aa3b2] mt-0.5">{desc}</p>
                </div>
              </div>
            ))}
          </div>
        </motion.div>

        {/* PWA fallback */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
          className="text-center bg-[#fafbff] border border-[#e5e8ef] rounded-2xl p-8"
        >
          <p className="text-sm font-semibold text-[#0f1729] mb-1">Prefer not to install anything?</p>
          <p className="text-sm text-[#9aa3b2] mb-4">
            ProqrIQ is also a Progressive Web App. Open it in your mobile browser,
            then tap <strong>Add to Home Screen</strong> for a near-native experience — no APK needed.
          </p>
          <a
            href="https://proqriq.vercel.app"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1e2d4e] hover:underline"
          >
            Open in browser <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </motion.div>

        {/* Back link */}
        <div className="mt-10 text-center">
          <Link to="/login" className="inline-flex items-center gap-1.5 text-sm text-[#9aa3b2] hover:text-[#4a5568]">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to sign in
          </Link>
        </div>
      </div>
    </div>
  )
}
