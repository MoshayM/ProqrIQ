import { Router, Request, Response } from 'express'
import Stripe from 'stripe'
import { requireAuth } from '../middleware/auth'
import { requirePlan } from '../middleware/plan'
import { db } from '../db'
import {
  subscriptions,
  usageCounters,
  users,
  organizations,
  organizationMembers,
  auditLog,
  billingTransactions,
} from '../db/schema'
import { eq, and, isNull, desc } from 'drizzle-orm'
import {
  getRazorpayClient,
  isRazorpayConfigured,
  verifyPaymentSignature,
  verifyOrderSignature,
} from '../services/razorpay'
import { sendOrgInviteEmail } from '../services/email'

export const router = Router()

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getPeriodStart(): string {
  const now = new Date()
  const y = now.getUTCFullYear()
  const m = String(now.getUTCMonth() + 1).padStart(2, '0')
  return `${y}-${m}-01`
}

const PLAN_LIMITS: Record<string, { quotes_per_month: number | null; bulk_batch_items: number; supplier_searches_per_month: number | null }> = {
  free:         { quotes_per_month: 5,    bulk_batch_items: 10, supplier_searches_per_month: 0 },
  pro:          { quotes_per_month: 50,   bulk_batch_items: 50, supplier_searches_per_month: null },
  organization: { quotes_per_month: null, bulk_batch_items: 50, supplier_searches_per_month: null },
}

// PAYG credit packs (USD cents)
const PAYG_PACKS: Record<number, number> = {
  1:  200,   // $2.00
  5:  900,   // $9.00
  10: 1700,  // $17.00
  25: 4000,  // $40.00
}

async function getOrCreateUsage(userId: string) {
  const periodStart = getPeriodStart()
  const existing = await db
    .select()
    .from(usageCounters)
    .where(and(eq(usageCounters.user_id, userId), eq(usageCounters.period_start, periodStart)))
    .limit(1)

  if (existing.length === 0) {
    await db.insert(usageCounters).values({
      user_id: userId,
      period_start: periodStart,
      quotes_used: 0,
      bulk_used: 0,
      supplier_searches_used: 0,
      ai_tokens_used: 0,
    })
    return { quotes_used: 0, bulk_used: 0, supplier_searches_used: 0, ai_tokens_used: 0 }
  }
  return {
    quotes_used: existing[0].quotes_used ?? 0,
    bulk_used: existing[0].bulk_used ?? 0,
    supplier_searches_used: existing[0].supplier_searches_used ?? 0,
    ai_tokens_used: existing[0].ai_tokens_used ?? 0,
  }
}

// ─── GET /api/subscription ────────────────────────────────────────────────────

router.get('/subscription', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id

    const subRows = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.user_id, userId))
      .limit(1)

    const sub = subRows[0]
    // Admin and developer roles always get organization-level access
    const isPrivileged = ['admin', 'developer'].includes(req.user!.role)
    const rawStatus = sub?.status ?? 'active'
    const needsPayment = rawStatus === 'pending_payment'
    // pending_payment → treat as free until confirmed
    const plan = isPrivileged ? 'organization' : (needsPayment ? 'free' : (sub?.plan ?? 'free'))
    const status = rawStatus

    const usage = await getOrCreateUsage(userId)
    const limits = PLAN_LIMITS[plan] ?? PLAN_LIMITS.free

    const userRow = await db.select({ payg_credits: users.payg_credits }).from(users).where(eq(users.id, userId)).limit(1)
    const payg_credits = userRow[0]?.payg_credits ?? 0

    res.json({
      success: true,
      data: {
        plan,
        status,
        needs_payment:  needsPayment,
        pending_plan:   needsPayment ? sub?.plan : undefined,
        pending_billing: needsPayment ? sub?.billing_cycle : undefined,
        billing_cycle: sub?.billing_cycle ?? null,
        trial_ends_at: sub?.trial_ends_at ?? null,
        current_period_end: sub?.current_period_end ?? null,
        usage,
        limits,
        payg_credits,
      },
    })
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message })
  }
})

// ─── GET /api/subscription/payment-methods ────────────────────────────────────
// Returns which payment providers are configured (used by checkout page)

router.get('/subscription/payment-methods', requireAuth, (_req: Request, res: Response) => {
  res.json({
    success: true,
    data: {
      razorpay: isRazorpayConfigured(),
      stripe:   !!(process.env.STRIPE_SECRET_KEY),
    },
  })
})

// ─── POST /api/subscription/checkout (Stripe) ────────────────────────────────

router.post('/subscription/checkout', requireAuth, async (req: Request, res: Response) => {
  try {
    const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY
    if (!STRIPE_SECRET_KEY) {
      res.status(503).json({ success: false, error: 'Stripe not configured' })
      return
    }

    const { plan, billing } = req.body as { plan: 'pro' | 'organization'; billing: 'monthly' | 'annual' }
    const CLIENT_URL = process.env.CLIENT_URL ?? 'http://localhost:5173'
    const stripe     = new Stripe(STRIPE_SECRET_KEY)
    const priceId    = process.env[`STRIPE_PRICE_${plan.toUpperCase()}_${billing.toUpperCase()}`] ?? ''

    const session = await stripe.checkout.sessions.create({
      mode:         'subscription',
      line_items:   priceId ? [{ price: priceId, quantity: 1 }] : [],
      success_url:  `${CLIENT_URL}/billing?success=1`,
      cancel_url:   `${CLIENT_URL}/billing?canceled=1`,
      metadata:     { user_id: req.user!.id, plan, billing },
    })

    res.json({ success: true, data: { url: session.url } })
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message })
  }
})

// ─── POST /api/subscription/portal (Stripe) ──────────────────────────────────

router.post('/subscription/portal', requireAuth, async (req: Request, res: Response) => {
  try {
    const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY
    if (!STRIPE_SECRET_KEY) {
      res.status(503).json({ success: false, error: 'Stripe not configured' })
      return
    }

    const userId  = req.user!.id
    const subRows = await db.select().from(subscriptions).where(eq(subscriptions.user_id, userId)).limit(1)
    const sub     = subRows[0]

    if (!sub?.stripe_customer_id) {
      res.status(400).json({ success: false, error: 'No Stripe customer found' })
      return
    }

    const stripe     = new Stripe(STRIPE_SECRET_KEY)
    const CLIENT_URL = process.env.CLIENT_URL ?? 'http://localhost:5173'
    const session    = await stripe.billingPortal.sessions.create({
      customer:   sub.stripe_customer_id,
      return_url: `${CLIENT_URL}/billing`,
    })

    res.json({ success: true, data: { url: session.url } })
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message })
  }
})

// ─── POST /api/subscription/razorpay/checkout ────────────────────────────────
// Legacy subscription-plan flow (requires RAZORPAY_PLAN_* env vars)

router.post('/subscription/razorpay/checkout', requireAuth, async (req: Request, res: Response) => {
  try {
    if (!isRazorpayConfigured()) {
      res.status(503).json({ success: false, error: 'Razorpay not configured' })
      return
    }

    const { plan, billing } = req.body as { plan: 'pro' | 'organization'; billing: 'monthly' | 'annual' }
    const planId = process.env[`RAZORPAY_PLAN_${plan.toUpperCase()}_${billing.toUpperCase()}`]
    if (!planId) {
      res.status(400).json({ success: false, error: 'Razorpay plan not configured — run npm run razorpay:setup' })
      return
    }

    const rzp          = getRazorpayClient()
    const total_count  = billing === 'annual' ? 12 : 120
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const subscription = await (rzp.subscriptions as any).create({
      plan_id:        planId,
      customer_notify: 1,
      total_count,
      notes: { user_id: req.user!.id, plan, billing },
    })

    res.json({
      success: true,
      data: {
        subscription_id: subscription.id,
        key_id:          process.env.RAZORPAY_KEY_ID,
      },
    })
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message })
  }
})

// ─── POST /api/subscription/razorpay/verify ──────────────────────────────────
// Called by the client after Razorpay popup succeeds

router.post('/subscription/razorpay/verify', requireAuth, async (req: Request, res: Response) => {
  try {
    const {
      razorpay_payment_id,
      razorpay_subscription_id,
      razorpay_signature,
    } = req.body as {
      razorpay_payment_id:      string
      razorpay_subscription_id: string
      razorpay_signature:       string
    }

    if (!verifyPaymentSignature(razorpay_payment_id, razorpay_subscription_id, razorpay_signature)) {
      res.status(400).json({ success: false, error: 'Invalid payment signature' })
      return
    }

    // Fetch plan/billing from the subscription record server-side — never trust client body
    const rzp  = getRazorpayClient()
    const sub  = await rzp.subscriptions.fetch(razorpay_subscription_id) as { notes?: Record<string, string> }
    const plan    = sub.notes?.plan
    const billing = sub.notes?.billing
    if (!plan || !billing) {
      res.status(400).json({ success: false, error: 'Subscription metadata missing plan or billing' })
      return
    }

    const userId    = req.user!.id
    const now       = new Date().toISOString()
    const periodEnd = new Date(Date.now() + (billing === 'annual' ? 365 : 30) * 86_400_000).toISOString()

    const existing = await db.select().from(subscriptions).where(eq(subscriptions.user_id, userId)).limit(1)

    if (existing.length > 0) {
      await db.update(subscriptions).set({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        plan:                   plan as any,
        status:                 'active',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        billing_cycle:          billing as any,
        razorpay_subscription_id,
        current_period_start:   now,
        current_period_end:     periodEnd,
      }).where(eq(subscriptions.user_id, userId))
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (db.insert(subscriptions) as any).values({
        user_id:                userId,
        plan,
        status:                 'active',
        billing_cycle:          billing,
        razorpay_subscription_id,
        current_period_start:   now,
        current_period_end:     periodEnd,
      })
    }

    await db.insert(auditLog).values({
      user_id:     userId,
      action:      'subscription_activated',
      entity_type: 'subscription',
      entity_id:   userId,
      details:     JSON.stringify({ plan, billing, gateway: 'razorpay', razorpay_payment_id }),
    })

    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message })
  }
})

// ─── Plan prices in paise (INR) for Order-based flow ─────────────────────────
// No pre-created plan IDs needed — just RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET

// $29/mo · $290/yr (Pro) | $99/mo · $990/yr (Unlimited)  — inc. GST
// Stored as paise (INR); also used as USD cents in Stripe (amount field differs by gateway)
const ORDER_PRICES_PAISE: Record<string, Record<string, number>> = {
  pro:          { monthly: 249000,  annual: 2490000  }, // ₹2,490/mo · ₹24,900/yr  (~$29/$290)
  organization: { monthly: 829000,  annual: 8290000  }, // ₹8,290/mo · ₹82,900/yr  (~$99/$990)
}

// USD cents for Stripe
const ORDER_PRICES_USD_CENTS: Record<string, Record<string, number>> = {
  pro:          { monthly: 2900,  annual: 29000  }, // $29/mo · $290/yr
  organization: { monthly: 9900,  annual: 99000  }, // $99/mo · $990/yr
}

// ─── POST /api/subscription/razorpay/create-order ────────────────────────────
// Simpler order flow — no plan setup required, just key_id + key_secret

router.post('/subscription/razorpay/create-order', requireAuth, async (req: Request, res: Response) => {
  try {
    if (!isRazorpayConfigured()) {
      res.status(503).json({ success: false, error: 'Razorpay not configured — set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET' })
      return
    }

    const { plan, billing } = req.body as { plan: 'pro' | 'organization'; billing: 'monthly' | 'annual' }
    const amountPaise = ORDER_PRICES_PAISE[plan]?.[billing]
    if (!amountPaise) {
      res.status(400).json({ success: false, error: 'Invalid plan or billing cycle' })
      return
    }

    const rzp = getRazorpayClient()
    const receipt = `${req.user!.id.slice(0, 8)}_${plan}_${billing}_${Date.now()}`
    const order = await rzp.orders.create({
      amount:   amountPaise,
      currency: 'INR',
      receipt:  receipt.slice(0, 40),
      notes:    { user_id: req.user!.id, plan, billing } as Record<string, string>,
    })

    res.json({
      success: true,
      data: {
        order_id: order.id,
        amount:   order.amount,
        currency: order.currency,
        key_id:   process.env.RAZORPAY_KEY_ID,
      },
    })
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message })
  }
})

// ─── POST /api/subscription/razorpay/verify-order ────────────────────────────
// Verify Order payment and activate subscription

router.post('/subscription/razorpay/verify-order', requireAuth, async (req: Request, res: Response) => {
  try {
    const {
      razorpay_payment_id,
      razorpay_order_id,
      razorpay_signature,
    } = req.body as {
      razorpay_payment_id: string
      razorpay_order_id:   string
      razorpay_signature:  string
    }

    if (!verifyOrderSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
      res.status(400).json({ success: false, error: 'Invalid payment signature' })
      return
    }

    // Fetch plan/billing from the order record server-side — never trust client body
    const rzp   = getRazorpayClient()
    const order = await rzp.orders.fetch(razorpay_order_id) as { notes?: Record<string, string> }
    const plan    = order.notes?.plan
    const billing = order.notes?.billing
    if (!plan || !billing) {
      res.status(400).json({ success: false, error: 'Order metadata missing plan or billing' })
      return
    }

    const userId    = req.user!.id
    const now       = new Date().toISOString()
    const periodEnd = new Date(Date.now() + (billing === 'annual' ? 365 : 30) * 86_400_000).toISOString()

    const existing = await db.select().from(subscriptions).where(eq(subscriptions.user_id, userId)).limit(1)

    if (existing.length > 0) {
      await db.update(subscriptions).set({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        plan:                 plan as any,
        status:               'active',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        billing_cycle:        billing as any,
        current_period_start: now,
        current_period_end:   periodEnd,
      }).where(eq(subscriptions.user_id, userId))
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (db.insert(subscriptions) as any).values({
        user_id:              userId,
        plan,
        status:               'active',
        billing_cycle:        billing,
        current_period_start: now,
        current_period_end:   periodEnd,
      })
    }

    await db.insert(auditLog).values({
      user_id:     userId,
      action:      'subscription_activated',
      entity_type: 'subscription',
      entity_id:   userId,
      details:     JSON.stringify({ plan, billing, gateway: 'razorpay_order', razorpay_payment_id, razorpay_order_id }),
    })

    const amount = ORDER_PRICES_PAISE[plan]?.[billing] ?? 0
    await db.insert(billingTransactions).values({
      user_id:            userId,
      amount_inr:         amount,
      currency:           'INR',
      type:               'payment',
      status:             'succeeded',
      gateway:            'razorpay',
      gateway_payment_id: razorpay_payment_id,
      plan,
      billing_cycle:      billing as 'monthly' | 'annual',
      period_start:       now,
      period_end:         periodEnd,
      notes:              `Razorpay order ${razorpay_order_id}`,
    })

    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message })
  }
})

// ─── GET /api/subscription/invoices ──────────────────────────────────────────

router.get('/subscription/invoices', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id
    const rows = await db
      .select()
      .from(billingTransactions)
      .where(eq(billingTransactions.user_id, userId))
      .orderBy(desc(billingTransactions.created_at))
      .limit(50)
    res.json({ success: true, data: rows })
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message })
  }
})

// ─── POST /api/subscription/cancel ───────────────────────────────────────────

router.post('/subscription/cancel', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id

    await db
      .update(subscriptions)
      .set({ status: 'canceled', canceled_at: new Date().toISOString() })
      .where(eq(subscriptions.user_id, userId))

    await db.insert(auditLog).values({
      user_id: userId,
      action: 'subscription_canceled',
      entity_type: 'subscription',
      entity_id: userId,
      details: JSON.stringify({ canceled_at: new Date().toISOString() }),
    })

    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message })
  }
})

// ─── POST /api/subscription/payg/checkout (Stripe one-time payment) ──────────

router.post('/subscription/payg/checkout', requireAuth, async (req: Request, res: Response) => {
  try {
    const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY
    if (!STRIPE_SECRET_KEY) {
      res.status(503).json({ success: false, error: 'Stripe not configured' })
      return
    }

    const { qty } = req.body as { qty: number }
    if (!qty || !PAYG_PACKS[qty]) {
      res.status(400).json({ success: false, error: 'Invalid PAYG pack. Choose 1, 5, 10, or 25 credits.' })
      return
    }

    const amountCents = PAYG_PACKS[qty]
    const stripe     = new Stripe(STRIPE_SECRET_KEY)
    const CLIENT_URL = process.env.CLIENT_URL ?? 'http://localhost:5173'

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [{
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: amountCents,
          product_data: { name: `ProqrIQ PAYG Credits — ${qty} quote${qty > 1 ? 's' : ''}` },
        },
      }],
      success_url: `${CLIENT_URL}/billing?payg_success=1`,
      cancel_url:  `${CLIENT_URL}/billing?payg_canceled=1`,
      metadata: { user_id: req.user!.id, payg_qty: String(qty) },
    })

    res.json({ success: true, data: { url: session.url } })
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message })
  }
})

// ─── POST /api/subscription/payg/razorpay ────────────────────────────────────

router.post('/subscription/payg/razorpay', requireAuth, async (req: Request, res: Response) => {
  try {
    if (!isRazorpayConfigured()) {
      res.status(503).json({ success: false, error: 'Razorpay not configured' })
      return
    }

    const { qty } = req.body as { qty: number }
    if (!qty || !PAYG_PACKS[qty]) {
      res.status(400).json({ success: false, error: 'Invalid PAYG pack. Choose 1, 5, 10, or 25 credits.' })
      return
    }

    // Convert USD cents to INR paise approx (1 USD ≈ 83 INR)
    const amountPaise = Math.round(PAYG_PACKS[qty] * 83)
    const rzp     = getRazorpayClient()
    const receipt = `payg_${req.user!.id.slice(0, 8)}_${qty}_${Date.now()}`.slice(0, 40)

    const order = await rzp.orders.create({
      amount:   amountPaise,
      currency: 'INR',
      receipt,
      notes: { user_id: req.user!.id, payg_qty: String(qty) } as Record<string, string>,
    })

    res.json({
      success: true,
      data: {
        order_id: order.id,
        amount:   order.amount,
        currency: order.currency,
        key_id:   process.env.RAZORPAY_KEY_ID,
      },
    })
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message })
  }
})

// ─── POST /api/subscription/payg/razorpay/verify ─────────────────────────────

router.post('/subscription/payg/razorpay/verify', requireAuth, async (req: Request, res: Response) => {
  try {
    const {
      razorpay_payment_id,
      razorpay_order_id,
      razorpay_signature,
    } = req.body as {
      razorpay_payment_id: string
      razorpay_order_id:   string
      razorpay_signature:  string
    }

    if (!verifyOrderSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
      res.status(400).json({ success: false, error: 'Invalid payment signature' })
      return
    }

    const rzp   = getRazorpayClient()
    const order = await rzp.orders.fetch(razorpay_order_id) as { notes?: Record<string, string> }
    const qty   = parseInt(order.notes?.payg_qty ?? '0', 10)

    if (!qty || !PAYG_PACKS[qty]) {
      res.status(400).json({ success: false, error: 'Invalid PAYG quantity in order' })
      return
    }

    const userId = req.user!.id

    // Add credits
    const userRow = await db.select({ payg_credits: users.payg_credits }).from(users).where(eq(users.id, userId)).limit(1)
    const current = userRow[0]?.payg_credits ?? 0
    await db.update(users).set({ payg_credits: current + qty }).where(eq(users.id, userId))

    await db.insert(auditLog).values({
      user_id:     userId,
      action:      'payg_credits_added',
      entity_type: 'user',
      entity_id:   userId,
      details:     JSON.stringify({ qty, gateway: 'razorpay_order', razorpay_payment_id, razorpay_order_id }),
    })

    res.json({ success: true, data: { credits_added: qty, new_balance: current + qty } })
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message })
  }
})

// ─── GET /api/organization ────────────────────────────────────────────────────

router.get('/organization', requireAuth, requirePlan('organization'), async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id

    // Find the org where this user is a member
    const memberRows = await db
      .select()
      .from(organizationMembers)
      .where(eq(organizationMembers.user_id, userId))
      .limit(1)

    let orgId: string | null = null

    if (memberRows.length > 0) {
      orgId = memberRows[0].org_id ?? null
    } else {
      // Check if owner
      const ownedOrg = await db
        .select()
        .from(organizations)
        .where(and(eq(organizations.owner_id, userId), isNull(organizations.deleted_at)))
        .limit(1)
      orgId = ownedOrg[0]?.id ?? null
    }

    if (!orgId) {
      res.status(404).json({ success: false, error: 'Organization not found' })
      return
    }

    const orgRows = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1)
    const org = orgRows[0]

    const members = await db
      .select()
      .from(organizationMembers)
      .where(eq(organizationMembers.org_id, orgId))

    res.json({ success: true, data: { org, members } })
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message })
  }
})

// ─── POST /api/organization/invite ───────────────────────────────────────────

router.post('/organization/invite', requireAuth, requirePlan('organization'), async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id
    const { email, role } = req.body as { email: string; role: string }

    if (!email || !role) {
      res.status(400).json({ success: false, error: 'email and role are required' })
      return
    }

    // Get org for this owner
    const ownedOrg = await db
      .select()
      .from(organizations)
      .where(eq(organizations.owner_id, userId))
      .limit(1)

    if (!ownedOrg[0]) {
      res.status(404).json({ success: false, error: 'Organization not found' })
      return
    }

    // Insert without specifying id — schema default generates it
    await db.insert(organizationMembers).values({
      org_id: ownedOrg[0].id,
      user_id: null,
      email,
      role,
      joined_at: null,
    })

    // Fetch the newly created member to get its id
    const newMemberRows = await db
      .select()
      .from(organizationMembers)
      .where(and(eq(organizationMembers.org_id, ownedOrg[0].id), eq(organizationMembers.email, email)))
      .limit(1)

    const memberId = newMemberRows[0]?.id ?? 'unknown'

    await db.insert(auditLog).values({
      user_id: userId,
      action: 'org_member_invited',
      entity_type: 'organization_member',
      entity_id: memberId,
      details: JSON.stringify({ email, role, org_id: ownedOrg[0].id }),
    })

    const [inviter] = await db.select({ full_name: users.full_name }).from(users).where(eq(users.id, userId)).limit(1)
    sendOrgInviteEmail(email, {
      orgName: ownedOrg[0].name,
      inviterName: inviter?.full_name ?? 'Your admin',
      role,
    }).catch((e) => console.error('[email] org invite failed:', e))

    res.json({ success: true, data: { member_id: memberId } })
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message })
  }
})

// ─── DELETE /api/organization/members/:id ─────────────────────────────────────

router.delete('/organization/members/:id', requireAuth, requirePlan('organization'), async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id
    const memberId = req.params.id

    const memberRows = await db
      .select()
      .from(organizationMembers)
      .where(eq(organizationMembers.id, memberId))
      .limit(1)

    if (!memberRows[0]) {
      res.status(404).json({ success: false, error: 'Member not found' })
      return
    }

    // Verify caller owns the organization this member belongs to
    const orgRows = await db
      .select({ owner_id: organizations.owner_id })
      .from(organizations)
      .where(eq(organizations.id, memberRows[0].org_id!))
      .limit(1)
    if (!orgRows[0] || orgRows[0].owner_id !== userId) {
      res.status(403).json({ success: false, error: 'Forbidden', error_code: 'FORBIDDEN' })
      return
    }

    await db.delete(organizationMembers).where(eq(organizationMembers.id, memberId))

    await db.insert(auditLog).values({
      user_id: userId,
      action: 'org_member_removed',
      entity_type: 'organization_member',
      entity_id: memberId,
      details: JSON.stringify({ removed_email: memberRows[0].email }),
    })

    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message })
  }
})
