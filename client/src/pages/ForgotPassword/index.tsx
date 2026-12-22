import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { motion } from 'framer-motion'
import { Mail, ArrowLeft, CheckCircle2 } from 'lucide-react'
import { api } from '../../lib/api'
import { Button } from '../../components/ui/button'
import { Logo } from '../../components/ui/logo'

const schema = z.object({
  email: z.string().email('Please enter a valid email address'),
})
type FormData = z.infer<typeof schema>

export default function ForgotPassword() {
  const [sent, setSent] = useState(false)
  const [sentEmail, setSentEmail] = useState('')

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema),
  })

  async function onSubmit(data: FormData) {
    await api.auth.forgotPassword(data.email)
    setSentEmail(data.email)
    setSent(true)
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
          {sent ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="text-center space-y-4"
            >
              <div className="w-14 h-14 rounded-full bg-green-50 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7 text-green-500" />
              </div>
              <div>
                <h1 className="text-xl font-semibold text-[#0f1729] mb-1">Check your inbox</h1>
                <p className="text-sm text-[#9aa3b2]">
                  If an account exists for <span className="font-medium text-[#4a5568]">{sentEmail}</span>,
                  we've sent a password reset link. It expires in 1 hour.
                </p>
              </div>
              <p className="text-xs text-[#9aa3b2] pt-2">
                Didn't receive it? Check your spam folder or{' '}
                <button
                  onClick={() => setSent(false)}
                  className="text-brand font-medium hover:underline"
                >
                  try again
                </button>
                .
              </p>
            </motion.div>
          ) : (
            <>
              <div className="mb-6">
                <h1 className="text-xl font-semibold text-[#0f1729] mb-1">Forgot your password?</h1>
                <p className="text-sm text-[#9aa3b2]">
                  Enter your email and we'll send you a reset link.
                </p>
              </div>

              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#4a5568] mb-1.5">
                    Email address
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#9aa3b2]" />
                    <input
                      {...register('email')}
                      type="email"
                      autoComplete="email"
                      placeholder="you@company.com"
                      className="w-full pl-9 pr-4 py-2.5 text-sm border border-[#e5e8ef] rounded-lg bg-[#f8f9fc] focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand transition-colors"
                    />
                  </div>
                  {errors.email && (
                    <p className="mt-1 text-xs text-red-500">{errors.email.message}</p>
                  )}
                </div>

                <Button type="submit" className="w-full" loading={isSubmitting}>
                  Send reset link
                </Button>
              </form>
            </>
          )}

          <div className="mt-6 pt-4 border-t border-[#f0f2f7] flex justify-center">
            <Link
              to="/login"
              className="flex items-center gap-1.5 text-xs text-[#9aa3b2] hover:text-[#4a5568] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to sign in
            </Link>
          </div>
        </div>
      </motion.div>
    </div>
  )
}
