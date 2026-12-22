import React, { useState, useRef, useEffect } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ShieldCheck, KeyRound, ArrowLeft } from 'lucide-react'
import { toast } from 'sonner'
import { api, extractApiError } from '../../lib/api'
import { useAuth } from '../../contexts/AuthContext'
import { Logo } from '../../components/ui/logo'

export default function TwoFactorVerify() {
  const navigate  = useNavigate()
  const location  = useLocation()
  const { loginWithToken } = useAuth()

  const tempToken = (location.state as any)?.temp_token as string | undefined
  const [code, setCode]           = useState('')
  const [backupCode, setBackupCode] = useState('')
  const [useBackup, setUseBackup] = useState(false)
  const [loading, setLoading]     = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!tempToken) navigate('/login', { replace: true })
    inputRef.current?.focus()
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!tempToken) return
    setLoading(true)
    try {
      const data = await api.auth.totp.verify(
        tempToken,
        useBackup ? undefined : code.replace(/\s/g, ''),
        useBackup ? backupCode.trim().toUpperCase() : undefined,
      )
      loginWithToken(data.token, data.user)
      navigate('/dashboard', { replace: true })
    } catch (err) {
      toast.error(extractApiError(err, 'Invalid code — try again'))
      setCode('')
      setBackupCode('')
      inputRef.current?.focus()
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#f4f6fb] flex items-center justify-center px-4">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="w-full max-w-sm"
      >
        <div className="flex justify-center mb-8">
          <Logo size="md" />
        </div>

        <div className="bg-white rounded-2xl border border-[#e5e8ef] shadow-sm p-8">
          <div className="flex flex-col items-center mb-6">
            <div className="w-12 h-12 rounded-xl bg-[#e8f0fe] flex items-center justify-center mb-3">
              <ShieldCheck className="w-6 h-6 text-[#1a56db]" />
            </div>
            <h1 className="text-xl font-bold text-[#0f1729]">Two-factor authentication</h1>
            <p className="text-sm text-[#9aa3b2] text-center mt-1">
              {useBackup ? 'Enter one of your 8-character backup codes' : 'Enter the 6-digit code from your authenticator app'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {!useBackup ? (
              <input
                ref={inputRef}
                type="text"
                inputMode="numeric"
                pattern="[0-9 ]*"
                maxLength={7}
                value={code}
                onChange={e => setCode(e.target.value.replace(/[^0-9]/g, ''))}
                placeholder="000000"
                className="w-full text-center text-2xl font-mono tracking-[0.3em] px-4 py-3 border border-[#e5e8ef] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1e2d4e]/30 bg-[#f4f6fb]"
                autoComplete="one-time-code"
                disabled={loading}
              />
            ) : (
              <input
                ref={inputRef}
                type="text"
                value={backupCode}
                onChange={e => setBackupCode(e.target.value.toUpperCase())}
                placeholder="XXXX-XXXX"
                className="w-full text-center text-lg font-mono tracking-[0.15em] px-4 py-3 border border-[#e5e8ef] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1e2d4e]/30 bg-[#f4f6fb]"
                disabled={loading}
              />
            )}

            <button
              type="submit"
              disabled={loading || (!useBackup && code.length < 6) || (useBackup && backupCode.length < 9)}
              className="w-full py-3 bg-[#1e2d4e] text-white text-sm font-semibold rounded-xl hover:bg-[#162244] disabled:opacity-40 transition-colors"
            >
              {loading ? 'Verifying…' : 'Verify'}
            </button>
          </form>

          <div className="mt-5 flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={() => { setUseBackup(!useBackup); setCode(''); setBackupCode(''); setTimeout(() => inputRef.current?.focus(), 50) }}
              className="flex items-center gap-1.5 text-xs text-[#9aa3b2] hover:text-[#4a5568] transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {useBackup ? 'Use authenticator app instead' : 'Use a backup code instead'}
            </button>
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="flex items-center gap-1 text-xs text-[#9aa3b2] hover:text-[#4a5568] transition-colors"
            >
              <ArrowLeft className="w-3 h-3" /> Back to sign in
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  )
}
