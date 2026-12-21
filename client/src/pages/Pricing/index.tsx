import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { Check, X, Zap, Building2, Star, ChevronDown, ChevronUp, CreditCard, Coins } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Card, CardContent } from '../../components/ui/card'
import { cn } from '../../lib/utils'
import { LogoMark } from '../../components/ui/logo'
import { usePageTitle } from '../../hooks/usePageTitle'

// ─── Plan data ────────────────────────────────────────────────────────────────

interface Plan {
  id: string
  name: string
  monthlyPrice: number
  annualPrice: number
  gstNote?: string
  description: string
  icon: React.ComponentType<{ className?: string }>
  color: string
  accent: string
  highlights: string[]
  cta: string
  popular?: boolean
}

const PLANS: Plan[] = [
  {
    id: 'free',
    name: 'Free',
    monthlyPrice: 0,
    annualPrice: 0,
    description: 'For engineers who want to explore AI-assisted cost estimation.',
    icon: Star,
    color: 'text-[#9aa3b2]',
    accent: 'border-[#e5e8ef]',
    highlights: ['5 quote tokens/month', 'Haiku AI model', 'PDF export', '5 KB documents'],
    cta: 'Get Started Free',
  },
  {
    id: 'pro',
    name: 'Pro',
    monthlyPrice: 29,
    annualPrice: 24,
    gstNote: 'inc. GST',
    description: 'For professional cost engineers who need full capability.',
    icon: Zap,
    color: 'text-[#e85c1a]',
    accent: 'border-[#e85c1a]',
    highlights: ['50 quote tokens/month', 'Sonnet AI model', 'Excel + PDF export', 'Supplier discovery', 'Bulk costing (50 parts)'],
    cta: 'Start Pro',
    popular: true,
  },
  {
    id: 'organization',
    name: 'Unlimited',
    monthlyPrice: 99,
    annualPrice: 83,
    gstNote: 'inc. GST',
    description: 'For engineering teams that need unlimited scale and governance.',
    icon: Building2,
    color: 'text-[#1e2d4e]',
    accent: 'border-[#1e2d4e]',
    highlights: ['Unlimited quote tokens', 'Up to 25 users', 'KB management', 'AI Cost Control', 'SSO / SAML', 'Audit log export'],
    cta: 'Get Unlimited',
  },
]

const FEATURES = [
  { label: 'Quote tokens / month',  free: '5',         pro: '50',        org: 'Unlimited' },
  { label: 'PAYG top-up',           free: '$2/token',  pro: '$2/token',  org: '$2/token'  },
  { label: 'Bulk costing',          free: '—',         pro: '50 parts',  org: '50 parts'  },
  { label: 'Assembly depth',        free: '2 levels',  pro: '3 levels',  org: '3 levels'  },
  { label: 'Supplier discovery',    free: false,       pro: true,        org: true },
  { label: 'Negotiation reports',   free: false,       pro: true,        org: true },
  { label: 'Excel / PDF export',    free: 'PDF only',  pro: true,        org: true },
  { label: 'KB documents',          free: '5',         pro: '50',        org: 'Unlimited' },
  { label: 'AI model',              free: 'Haiku',     pro: 'Sonnet',    org: 'Sonnet + Opus' },
  { label: 'AI Cost Control',       free: false,       pro: false,       org: true },
  { label: 'User management',       free: false,       pro: false,       org: true },
  { label: 'SSO / SAML',           free: false,       pro: false,       org: true },
  { label: 'Audit log export',      free: false,       pro: false,       org: true },
  { label: 'Priority support',      free: false,       pro: true,        org: true },
]

const PAYG_PACKS = [
  { qty: 1,  price: 2,  perUnit: 2.00 },
  { qty: 5,  price: 9,  perUnit: 1.80 },
  { qty: 10, price: 17, perUnit: 1.70 },
  { qty: 25, price: 40, perUnit: 1.60, badge: 'Best value' },
]

const FAQS = [
  { q: 'What is a quote token?', a: 'Each quote token lets you run one AI-powered cost estimation — single part, one slot in a bulk batch, or one assembly child. PAYG credits are deducted first; your monthly tokens refill on each billing date.' },
  { q: 'Do unused monthly tokens roll over?', a: 'Monthly tokens reset at each billing date and do not roll over. PAYG credits never expire and are always spent first.' },
  { q: 'Can I top up mid-month?', a: 'Yes. Buy PAYG credit packs any time from your Billing page. They are deducted before your monthly allowance and never expire.' },
  { q: 'Is my data stored locally?', a: 'Yes. ProqrIQ runs entirely on your machine. All data stays in a local SQLite database. Anthropic receives only the AI prompts you send — no drawings or business data are stored externally.' },
  { q: 'Can I cancel anytime?', a: 'Yes. Cancel from your Billing page at any time. Your plan stays active until the end of the current billing period, then reverts to Free.' },
  { q: 'Can I switch plans?', a: 'Yes. Upgrades take effect immediately with prorated billing. Downgrades take effect at the next renewal date.' },
]

// ─── Quiz ─────────────────────────────────────────────────────────────────────

const QUIZ_STEPS = [
  { q: 'How many quotes do you generate per month?', key: 'volume', options: ['Fewer than 5', '5–50', '50–200', 'More than 200'] },
  { q: 'Do you work alone or with a team?', key: 'team', options: ['Solo', '2–5 people', '5–25 people', 'More than 25'] },
  { q: 'Do you need supplier sourcing & negotiation?', key: 'supplier', options: ['Yes, essential', 'Maybe later', 'Not needed', 'Not sure'] },
]

function recommendPlan(quiz: { volume: string; team: string; supplier: string }): 'free' | 'pro' | 'organization' {
  if (quiz.team === '5–25 people' || quiz.team === 'More than 25') return 'organization'
  if (quiz.volume === '50–200' || quiz.volume === 'More than 200') return 'organization'
  if (quiz.supplier === 'Yes, essential' || quiz.volume === '5–50' || quiz.supplier === 'Maybe later') return 'pro'
  return 'free'
}

function PricingQuiz({ onRecommend }: { onRecommend: (plan: string) => void }) {
  const [step, setStep] = useState(0)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [result, setResult] = useState<string | null>(null)

  function pick(value: string) {
    const key = QUIZ_STEPS[step].key
    const next = { ...answers, [key]: value }
    if (step < QUIZ_STEPS.length - 1) {
      setAnswers(next)
      setStep(step + 1)
    } else {
      const rec = recommendPlan({ volume: next.volume ?? '', team: next.team ?? '', supplier: next.supplier ?? '' })
      setResult(rec)
      onRecommend(rec)
    }
  }

  if (result) {
    const plan = PLANS.find(p => p.id === result)!
    return (
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="text-center space-y-3">
        <p className="text-sm text-[#9aa3b2]">Based on your answers, we recommend:</p>
        <p className="text-2xl font-bold text-[#1e2d4e]">{plan.name} Plan</p>
        <p className="text-sm text-[#4a5568]">{plan.description}</p>
        <Button size="sm" variant="ghost" onClick={() => { setStep(0); setAnswers({}); setResult(null) }}>
          Retake quiz
        </Button>
      </motion.div>
    )
  }

  const current = QUIZ_STEPS[step]
  return (
    <div className="space-y-4">
      <div className="flex gap-1 justify-center">
        {QUIZ_STEPS.map((_, i) => (
          <div key={i} className={cn('h-1 rounded-full flex-1 max-w-[60px] transition-colors', i <= step ? 'bg-[#e85c1a]' : 'bg-[#e5e8ef]')} />
        ))}
      </div>
      <p className="text-sm font-medium text-[#1e2d4e] text-center">{current.q}</p>
      <div className="grid grid-cols-2 gap-2">
        {current.options.map(opt => (
          <button
            key={opt}
            onClick={() => pick(opt)}
            className="px-3 py-2.5 rounded-lg border border-[#e5e8ef] text-sm text-[#1e2d4e] hover:border-[#e85c1a] hover:bg-[#e85c1a]/5 transition-all text-left font-medium"
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  )
}

function Cell({ value }: { value: boolean | string }) {
  if (value === false) return <X className="w-4 h-4 text-[#c8cdd8] mx-auto" />
  if (value === true) return <Check className="w-4 h-4 text-green-600 mx-auto" />
  return <span className="text-xs text-[#4a5568]">{value}</span>
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function Pricing() {
  usePageTitle('Pricing')
  const navigate = useNavigate()
  const [annual, setAnnual] = useState(false)
  const [openFaq, setOpenFaq] = useState<number | null>(null)
  const [highlightPlan, setHighlightPlan] = useState<string | null>(null)

  function handleCta(planId: string) {
    if (planId === 'free') navigate('/login')
    else navigate(`/checkout?plan=${planId}`)
  }

  return (
    <div className="min-h-screen bg-[#f8f9fb]">
      {/* Navbar */}
      <nav className="bg-white border-b border-[#e5e8ef] px-6 py-3 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2">
          <LogoMark size={28} />
          <span className="font-bold text-[#1e2d4e] text-base">ProqrIQ</span>
        </Link>
        <div className="flex items-center gap-3">
          <Link to="/login" className="text-sm text-[#4a5568] hover:text-[#1e2d4e]">Sign in</Link>
          <Button size="sm" onClick={() => navigate('/login')}>Get started</Button>
        </div>
      </nav>

      <div className="max-w-6xl mx-auto px-4 py-16 space-y-20">

        {/* Hero */}
        <div className="text-center space-y-4">
          <h1 className="text-4xl sm:text-5xl font-bold text-[#1e2d4e]">Pay per quote. Or subscribe.</h1>
          <p className="text-lg text-[#4a5568] max-w-xl mx-auto">
            Start free, top up with credits as you go, or save with a monthly subscription.
            <span className="font-semibold text-[#1e2d4e]"> Every quote token = one AI cost estimation.</span>
          </p>
          {/* Monthly / Annual toggle */}
          <div className="flex items-center justify-center gap-3 pt-2">
            <span className={cn('text-sm font-medium', !annual ? 'text-[#1e2d4e]' : 'text-[#9aa3b2]')}>Monthly</span>
            <button
              onClick={() => setAnnual(v => !v)}
              className={cn('relative w-11 h-6 rounded-full transition-colors', annual ? 'bg-[#e85c1a]' : 'bg-[#c8cdd8]')}
            >
              <span className={cn('absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform', annual ? 'translate-x-6' : 'translate-x-1')} />
            </button>
            <span className={cn('text-sm font-medium', annual ? 'text-[#1e2d4e]' : 'text-[#9aa3b2]')}>Annual</span>
            {annual && <span className="text-xs font-medium bg-green-100 text-green-700 px-2 py-0.5 rounded-full">Save ~17%</span>}
          </div>
        </div>

        {/* Plan cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {PLANS.map((plan) => {
            const price = annual ? plan.annualPrice : plan.monthlyPrice
            const isHighlighted = highlightPlan === plan.id
            return (
              <motion.div
                key={plan.id}
                animate={{ scale: isHighlighted ? 1.02 : 1 }}
                transition={{ type: 'spring', stiffness: 400, damping: 30 }}
              >
                <Card className={cn('relative overflow-hidden border-2 h-full flex flex-col', plan.popular ? 'border-[#e85c1a] shadow-lg' : 'border-[#e5e8ef]', isHighlighted && 'ring-2 ring-[#6366f1] ring-offset-2')}>
                  {plan.popular && (
                    <div className="bg-[#e85c1a] text-white text-xs font-semibold text-center py-1.5 tracking-wide">
                      MOST POPULAR
                    </div>
                  )}
                  {isHighlighted && !plan.popular && (
                    <div className="bg-[#6366f1] text-white text-xs font-semibold text-center py-1.5 tracking-wide">
                      RECOMMENDED FOR YOU
                    </div>
                  )}
                  <CardContent className="p-6 flex flex-col flex-1">
                    <div className="flex items-center gap-2 mb-3">
                      <plan.icon className={cn('w-5 h-5', plan.color)} />
                      <span className="font-bold text-[#1e2d4e] text-lg">{plan.name}</span>
                    </div>
                    <div className="mb-1">
                      {price === 0 ? (
                        <p className="text-3xl font-bold text-[#1e2d4e]">Free</p>
                      ) : (
                        <div className="flex items-end gap-1">
                          <p className="text-3xl font-bold text-[#1e2d4e]">${price}</p>
                          <p className="text-sm text-[#9aa3b2] mb-1">/ mo{annual ? ' billed annually' : ''}</p>
                        </div>
                      )}
                    </div>
                    {plan.gstNote && (
                      <p className="text-xs text-[#9aa3b2] mb-3">{plan.gstNote}</p>
                    )}
                    <p className="text-sm text-[#4a5568] mb-5">{plan.description}</p>
                    <ul className="space-y-2 mb-6 flex-1">
                      {plan.highlights.map((h) => (
                        <li key={h} className="flex items-start gap-2 text-sm text-[#1e2d4e]">
                          <Check className="w-4 h-4 text-green-600 flex-shrink-0 mt-0.5" />
                          {h}
                        </li>
                      ))}
                    </ul>
                    <Button
                      variant={plan.popular ? 'primary' : 'outline'}
                      className={cn('w-full', plan.popular && 'bg-[#e85c1a] hover:bg-[#d14e0f] text-white')}
                      onClick={() => handleCta(plan.id)}
                    >
                      {plan.cta}
                    </Button>
                  </CardContent>
                </Card>
              </motion.div>
            )
          })}
        </div>

        {/* PAYG section */}
        <div className="bg-white border border-[#e5e8ef] rounded-2xl p-8">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-[#e85c1a]/10 flex items-center justify-center">
              <Coins className="w-5 h-5 text-[#e85c1a]" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-[#1e2d4e]">Pay-As-You-Go Credits</h2>
              <p className="text-sm text-[#9aa3b2]">No subscription needed. Buy quote tokens à la carte — they never expire.</p>
            </div>
          </div>
          <p className="text-sm text-[#4a5568] mb-6 mt-2">
            PAYG credits work on <strong>any plan</strong> — including Free. Credits are always spent before your monthly allowance.
          </p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {PAYG_PACKS.map((pack) => (
              <div key={pack.qty} className={cn('relative border-2 rounded-xl p-5 text-center cursor-pointer hover:border-[#e85c1a] transition-all', pack.badge ? 'border-[#e85c1a] bg-[#e85c1a]/5' : 'border-[#e5e8ef]')}
                onClick={() => navigate('/billing')}>
                {pack.badge && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-[#e85c1a] text-white text-[10px] font-bold px-3 py-0.5 rounded-full whitespace-nowrap">
                    {pack.badge}
                  </div>
                )}
                <p className="text-3xl font-bold text-[#1e2d4e]">{pack.qty}</p>
                <p className="text-xs text-[#9aa3b2] mb-3">quote{pack.qty > 1 ? 's' : ''}</p>
                <p className="text-xl font-bold text-[#e85c1a]">${pack.price}</p>
                <p className="text-[10px] text-[#9aa3b2]">${pack.perUnit.toFixed(2)} / quote</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-[#9aa3b2] mt-4 text-center">
            <CreditCard className="w-3 h-3 inline mr-1" />
            Available via Stripe or Razorpay · No subscription required
          </p>
        </div>

        {/* Feature comparison */}
        <div>
          <h2 className="text-2xl font-bold text-[#1e2d4e] mb-6 text-center">Full feature comparison</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#e5e8ef]">
                  <th className="text-left py-3 px-4 font-medium text-[#9aa3b2] w-1/2">Feature</th>
                  <th className="py-3 px-4 font-semibold text-[#1e2d4e] text-center">Free</th>
                  <th className="py-3 px-4 font-semibold text-[#e85c1a] text-center">Pro</th>
                  <th className="py-3 px-4 font-semibold text-[#1e2d4e] text-center">Unlimited</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f3f7]">
                {FEATURES.map((f) => (
                  <tr key={f.label} className="hover:bg-white/60">
                    <td className="py-2.5 px-4 text-[#4a5568]">{f.label}</td>
                    <td className="py-2.5 px-4 text-center"><Cell value={f.free} /></td>
                    <td className="py-2.5 px-4 text-center"><Cell value={f.pro} /></td>
                    <td className="py-2.5 px-4 text-center"><Cell value={f.org} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Pricing quiz */}
        <Card className="max-w-lg mx-auto">
          <CardContent className="p-8">
            <h2 className="text-xl font-bold text-[#1e2d4e] mb-1 text-center">Not sure which plan?</h2>
            <p className="text-sm text-[#9aa3b2] text-center mb-6">Answer 3 quick questions — we'll recommend the best fit.</p>
            <PricingQuiz onRecommend={(plan) => setHighlightPlan(plan)} />
          </CardContent>
        </Card>

        {/* FAQ */}
        <div className="max-w-2xl mx-auto">
          <h2 className="text-2xl font-bold text-[#1e2d4e] mb-6 text-center">Frequently asked questions</h2>
          <div className="space-y-2">
            {FAQS.map((faq, i) => (
              <div key={i} className="border border-[#e5e8ef] rounded-xl overflow-hidden bg-white">
                <button
                  className="w-full flex items-center justify-between px-5 py-4 text-left"
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                >
                  <span className="font-medium text-[#1e2d4e] text-sm">{faq.q}</span>
                  {openFaq === i ? <ChevronUp className="w-4 h-4 text-[#9aa3b2] flex-shrink-0" /> : <ChevronDown className="w-4 h-4 text-[#9aa3b2] flex-shrink-0" />}
                </button>
                <AnimatePresence>
                  {openFaq === i && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden"
                    >
                      <p className="px-5 pb-4 text-sm text-[#4a5568] leading-relaxed">{faq.a}</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            ))}
          </div>
        </div>

        {/* Bottom CTA */}
        <div className="text-center space-y-4 py-8">
          <h2 className="text-3xl font-bold text-[#1e2d4e]">Ready to get started?</h2>
          <p className="text-[#4a5568]">Start free, buy credits as you need, or subscribe for the best value.</p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <Button className="bg-[#e85c1a] hover:bg-[#d14e0f] text-white px-8" onClick={() => navigate('/login')}>
              Get Started Free
            </Button>
            <Button variant="outline" className="px-8" onClick={() => navigate('/checkout?plan=pro')}>
              Start Pro — $29/mo
            </Button>
          </div>
        </div>

      </div>
    </div>
  )
}
