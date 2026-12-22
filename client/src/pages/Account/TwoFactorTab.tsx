import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { motion, AnimatePresence } from 'framer-motion'
import { ShieldCheck, ShieldOff, KeyRound, Copy, Check, X } from 'lucide-react'
import { toast } from 'sonner'
import { api, extractApiError } from '../../lib/api'
import { useAuth } from '../../contexts/AuthContext'
import { Button } from '../../components/ui/button'

function BackupCodesModal({ codes, onClose }: { codes: string[]; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    navigator.clipboard.writeText(codes.join('\n'))
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="bg-white rounded-2xl shadow-xl border border-[#e5e8ef] max-w-sm w-full p-6"
      >
        <div className="flex items-start justify-between mb-4">
          <div>
            <h2 className="text-base font-bold text-[#0f1729]">Save your backup codes</h2>
            <p className="text-xs text-[#9aa3b2] mt-0.5">Each code can only be used once. Store them safely.</p>
          </div>
          <button onClick={onClose} className="p-1 text-[#9aa3b2] hover:text-[#4a5568]"><X className="w-4 h-4" /></button>
        </div>

        <div className="grid grid-cols-2 gap-2 mb-5">
          {codes.map(c => (
            <div key={c} className="font-mono text-sm bg-[#f4f6fb] border border-[#e5e8ef] rounded-lg px-3 py-2 text-center text-[#0f1729]">
              {c}
            </div>
          ))}
        </div>

        <div className="flex gap-2">
          <button
            onClick={copy}
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 border border-[#e5e8ef] rounded-xl text-sm font-medium text-[#4a5568] hover:bg-[#f4f6fb] transition-colors"
          >
            {copied ? <><Check className="w-3.5 h-3.5 text-green-600" /> Copied</> : <><Copy className="w-3.5 h-3.5" /> Copy all</>}
          </button>
          <button
            onClick={onClose}
            className="flex-1 py-2.5 bg-[#1e2d4e] text-white text-sm font-semibold rounded-xl hover:bg-[#162244] transition-colors"
          >
            Done
          </button>
        </div>
      </motion.div>
    </div>
  )
}

export default function TwoFactorTab() {
  const { user }   = useAuth()
  const qc         = useQueryClient()
  const isEnabled  = !!(user as any)?.totp_enabled

  const [step, setStep]           = useState<'idle' | 'setup' | 'backup_regen'>('idle')
  const [setupData, setSetupData] = useState<{ secret: string; qr_code: string } | null>(null)
  const [verifyCode, setVerifyCode] = useState('')
  const [disablePass, setDisablePass] = useState('')
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null)
  const [regenCode, setRegenCode]   = useState('')

  const setupMut = useMutation({
    mutationFn: () => api.auth.totp.setup(),
    onSuccess: (data: any) => { setSetupData(data); setStep('setup') },
    onError: (err) => toast.error(extractApiError(err)),
  })

  const enableMut = useMutation({
    mutationFn: (code: string) => api.auth.totp.enable(code),
    onSuccess: (data: any) => {
      setBackupCodes(data.backup_codes)
      setStep('idle')
      setVerifyCode('')
      qc.invalidateQueries({ queryKey: ['me'] })
      toast.success('2FA enabled successfully')
    },
    onError: (err) => { toast.error(extractApiError(err)); setVerifyCode('') },
  })

  const disableMut = useMutation({
    mutationFn: (password: string) => api.auth.totp.disable(password),
    onSuccess: () => {
      setDisablePass('')
      qc.invalidateQueries({ queryKey: ['me'] })
      toast.success('2FA disabled')
    },
    onError: (err) => { toast.error(extractApiError(err)); setDisablePass('') },
  })

  const regenMut = useMutation({
    mutationFn: (code: string) => api.auth.totp.regenBackup(code),
    onSuccess: (data: any) => {
      setBackupCodes(data.backup_codes)
      setStep('idle')
      setRegenCode('')
      toast.success('New backup codes generated')
    },
    onError: (err) => { toast.error(extractApiError(err)); setRegenCode('') },
  })

  return (
    <div className="max-w-lg space-y-6">
      {backupCodes && <BackupCodesModal codes={backupCodes} onClose={() => setBackupCodes(null)} />}

      {/* Status card */}
      <div className={`rounded-xl border p-5 flex items-start gap-4 ${isEnabled ? 'bg-green-50 border-green-200' : 'bg-[#f4f6fb] border-[#e5e8ef]'}`}>
        <div className={`w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 ${isEnabled ? 'bg-green-100' : 'bg-[#e8ebf2]'}`}>
          {isEnabled ? <ShieldCheck className="w-5 h-5 text-green-600" /> : <ShieldOff className="w-5 h-5 text-[#9aa3b2]" />}
        </div>
        <div className="flex-1">
          <p className="text-sm font-semibold text-[#0f1729]">{isEnabled ? 'Two-factor authentication is enabled' : 'Two-factor authentication is disabled'}</p>
          <p className="text-xs text-[#9aa3b2] mt-0.5">
            {isEnabled
              ? 'Your account is protected with TOTP. You\'ll be asked for a code on each login.'
              : 'Add an extra layer of security. Requires an authenticator app (Google Authenticator, Authy, 1Password).'}
          </p>
        </div>
      </div>

      {/* Setup flow */}
      <AnimatePresence mode="wait">
        {!isEnabled && step === 'idle' && (
          <motion.div key="enable-btn" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Button onClick={() => setupMut.mutate()} disabled={setupMut.isPending} className="w-full">
              {setupMut.isPending ? 'Generating…' : 'Set up two-factor authentication'}
            </Button>
          </motion.div>
        )}

        {!isEnabled && step === 'setup' && setupData && (
          <motion.div key="setup-step" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="space-y-5">
            <div className="rounded-xl border border-[#e5e8ef] p-5">
              <p className="text-sm font-semibold text-[#0f1729] mb-3">1. Scan this QR code with your authenticator app</p>
              <div className="flex justify-center mb-3">
                <img src={setupData.qr_code} alt="QR code" className="w-40 h-40 rounded-lg border border-[#e5e8ef]" />
              </div>
              <p className="text-xs text-center text-[#9aa3b2]">Or enter this key manually:</p>
              <p className="text-xs text-center font-mono bg-[#f4f6fb] rounded-lg px-3 py-2 mt-1 text-[#0f1729] break-all">{setupData.secret}</p>
            </div>

            <div className="rounded-xl border border-[#e5e8ef] p-5 space-y-3">
              <p className="text-sm font-semibold text-[#0f1729]">2. Enter the 6-digit code to confirm</p>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={verifyCode}
                onChange={e => setVerifyCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
                className="w-full text-center text-xl font-mono tracking-[0.3em] px-4 py-2.5 border border-[#e5e8ef] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1e2d4e]/30 bg-[#f4f6fb]"
                autoComplete="off"
              />
              <div className="flex gap-2">
                <button onClick={() => setStep('idle')} className="flex-1 py-2.5 border border-[#e5e8ef] rounded-xl text-sm text-[#4a5568] hover:bg-[#f4f6fb]">Cancel</button>
                <button
                  onClick={() => enableMut.mutate(verifyCode)}
                  disabled={verifyCode.length < 6 || enableMut.isPending}
                  className="flex-1 py-2.5 bg-[#1e2d4e] text-white text-sm font-semibold rounded-xl hover:bg-[#162244] disabled:opacity-40"
                >
                  {enableMut.isPending ? 'Verifying…' : 'Enable 2FA'}
                </button>
              </div>
            </div>
          </motion.div>
        )}

        {isEnabled && step === 'idle' && (
          <motion.div key="enabled-actions" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-3">
            {/* Regenerate backup codes */}
            <details className="rounded-xl border border-[#e5e8ef] overflow-hidden">
              <summary className="flex items-center gap-2 px-5 py-4 cursor-pointer text-sm font-medium text-[#0f1729] select-none">
                <KeyRound className="w-4 h-4 text-[#9aa3b2]" /> Generate new backup codes
              </summary>
              <div className="px-5 pb-5 space-y-3 border-t border-[#e5e8ef] pt-4">
                <p className="text-xs text-[#9aa3b2]">Enter your authenticator code to generate 8 new backup codes. Old codes will be invalidated.</p>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={regenCode}
                  onChange={e => setRegenCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-full text-center text-xl font-mono tracking-[0.3em] px-4 py-2.5 border border-[#e5e8ef] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1e2d4e]/30 bg-[#f4f6fb]"
                />
                <button
                  onClick={() => regenMut.mutate(regenCode)}
                  disabled={regenCode.length < 6 || regenMut.isPending}
                  className="w-full py-2.5 bg-[#1e2d4e] text-white text-sm font-semibold rounded-xl hover:bg-[#162244] disabled:opacity-40"
                >
                  {regenMut.isPending ? 'Generating…' : 'Generate new codes'}
                </button>
              </div>
            </details>

            {/* Disable 2FA */}
            <details className="rounded-xl border border-red-200 overflow-hidden">
              <summary className="flex items-center gap-2 px-5 py-4 cursor-pointer text-sm font-medium text-red-600 select-none">
                <ShieldOff className="w-4 h-4" /> Disable two-factor authentication
              </summary>
              <div className="px-5 pb-5 space-y-3 border-t border-red-100 pt-4">
                <p className="text-xs text-[#9aa3b2]">Enter your password to confirm. 2FA will be removed from your account.</p>
                <input
                  type="password"
                  value={disablePass}
                  onChange={e => setDisablePass(e.target.value)}
                  placeholder="Your current password"
                  className="w-full px-3 py-2.5 border border-[#e5e8ef] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-300 bg-[#f4f6fb]"
                />
                <button
                  onClick={() => disableMut.mutate(disablePass)}
                  disabled={!disablePass || disableMut.isPending}
                  className="w-full py-2.5 bg-red-600 text-white text-sm font-semibold rounded-xl hover:bg-red-700 disabled:opacity-40"
                >
                  {disableMut.isPending ? 'Disabling…' : 'Disable 2FA'}
                </button>
              </div>
            </details>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
