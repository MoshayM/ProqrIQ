import React, { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { motion } from 'framer-motion'
import { Eye, EyeOff, Lock, CheckCircle2, AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { api, extractApiError } from '../../lib/api'
import { Button } from '../../components/ui/button'
import { Logo } from '../../components/ui/logo'

const schema = z.object({
  password:        z.string().min(12, 'Password must be at least 12 characters'),
  confirmPassword: z.string(),
}).refine(d => d.password === d.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
})
type FormData = z.infer<typeof schema>

export default function ResetPassword() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const token = searchParams.get('token')

  const [showPw, setShowPw]       = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [done, setDone]           = useState(false)

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema),
  })

  if (!token) {
    return (
      <div className="min-h-screen bg-[#f4f6fb] flex items-center justify-center px-4">
        <div className="text-center space-y-4">
          <div className="w-14 h-14 rounded-full bg-red-50 flex items-center justify-center mx-auto">
            <AlertCircle className="w-7 h-7 text-red-500" />
          </div>
          <h1 className="text-xl font-semibold text-[#0f1729]">Invalid reset link</h1>
          <p className="text-sm text-[#9aa3b2]">This link is missing a reset token.</p>
          <Link to="/forgot-password" className="text-sm text-brand font-medium hover:underline">
            Request a new link
          </Link>
        </div>
      </div>
    )
  }

  async function onSubmit(data: FormData) {
    try {
      await api.auth.resetPassword(token!, data.password)
      setDone(true)
      setTimeout(() => navigate('/login', { replace: true }), 3000)
    } catch (err) {
      toast.error(extractApiError(err, 'Reset link is invalid or has expired.'))
    }
  }

  return (
    <div className="min-h-screen bg-[#f4f6fb] flex items-center justify-center px-4">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-md"
      >
        <div className="mb-8 flex flex-col items-center gap-3">
          <Logo size="md" />
        </div>

        <div className="bg-white rounded-2xl border border-[#e5e8ef] shadow-sm p-8">
          {done ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="text-center space-y-4"
            >
              <div className="w-14 h-14 rounded-full bg-green-50 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7 text-green-500" />
              </div>
              <h1 className="text-xl font-semibold text-[#0f1729]">Password updated</h1>
              <p className="text-sm text-[#9aa3b2]">
                Your password has been reset. Redirecting you to sign in…
              </p>
            </motion.div>
          ) : (
            <>
              <div className="mb-6">
                <h1 className="text-xl font-semibold text-[#0f1729] mb-1">Set a new password</h1>
                <p className="text-sm text-[#9aa3b2]">Must be at least 12 characters.</p>
              </div>

              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#4a5568] mb-1.5">New password</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#9aa3b2]" />
                    <input
                      {...register('password')}
                      type={showPw ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Min. 12 characters"
                      className="w-full pl-9 pr-10 py-2.5 text-sm border border-[#e5e8ef] rounded-lg bg-[#f8f9fc] focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand transition-colors"
                    />
                    <button type="button" onClick={() => setShowPw(v => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9aa3b2] hover:text-[#4a5568]">
                      {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {errors.password && <p className="mt-1 text-xs text-red-500">{errors.password.message}</p>}
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#4a5568] mb-1.5">Confirm password</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#9aa3b2]" />
                    <input
                      {...register('confirmPassword')}
                      type={showConfirm ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Repeat your password"
                      className="w-full pl-9 pr-10 py-2.5 text-sm border border-[#e5e8ef] rounded-lg bg-[#f8f9fc] focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand transition-colors"
                    />
                    <button type="button" onClick={() => setShowConfirm(v => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9aa3b2] hover:text-[#4a5568]">
                      {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {errors.confirmPassword && <p className="mt-1 text-xs text-red-500">{errors.confirmPassword.message}</p>}
                </div>

                <Button type="submit" className="w-full" loading={isSubmitting}>
                  Reset password
                </Button>
              </form>
            </>
          )}

          {!done && (
            <div className="mt-6 pt-4 border-t border-[#f0f2f7] flex justify-center">
              <Link to="/login" className="text-xs text-[#9aa3b2] hover:text-[#4a5568] transition-colors">
                Back to sign in
              </Link>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  )
}
