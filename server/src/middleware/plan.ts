import { Request, Response, NextFunction } from 'express'
import { db } from '../db'
import { subscriptions, usageCounters, users } from '../db/schema'
import { eq, and } from 'drizzle-orm'

// Plan hierarchy: free (0) < pro (1) < organization (2)
const PLAN_RANK: Record<string, number> = {
  free: 0,
  pro: 1,
  organization: 2,
}

// New plan limits (quotes = monthly tokens)
const MONTHLY_QUOTA: Record<string, number | null> = {
  free: 5,
  pro: 50,
  organization: null, // unlimited
}

async function getUserPlanAndCredits(userId: string): Promise<{ plan: string; payg_credits: number }> {
  const rows = await db
    .select({ plan: subscriptions.plan, status: subscriptions.status })
    .from(subscriptions)
    .where(eq(subscriptions.user_id, userId))
    .limit(1)

  const row = rows[0]
  const plan = (!row || !['active', 'trialing'].includes(row.status ?? '')) ? 'free' : (row.plan ?? 'free')

  const userRows = await db
    .select({ payg_credits: users.payg_credits })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)

  const payg_credits = userRows[0]?.payg_credits ?? 0

  return { plan, payg_credits }
}

function getPeriodStart(): string {
  const now = new Date()
  const y = now.getUTCFullYear()
  const m = String(now.getUTCMonth() + 1).padStart(2, '0')
  return `${y}-${m}-01`
}

export function requirePlan(minPlan: 'pro' | 'organization') {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ success: false, error: 'Not authenticated', error_code: 'AUTH_MISSING' })
      return
    }
    if (['admin', 'developer', 'ceo', 'owner'].includes((req as any).user?.role)) return next()
    try {
      const { plan } = await getUserPlanAndCredits(req.user.id)
      if ((PLAN_RANK[plan] ?? 0) < (PLAN_RANK[minPlan] ?? 0)) {
        res.status(402).json({
          success: false,
          error_code: 'PLAN_REQUIRED',
          required_plan: minPlan,
          upgrade_url: '/billing',
        })
        return
      }
      next()
    } catch (err) {
      next(err)
    }
  }
}

// Primary quota check for quotes — deducts PAYG credits first, then monthly quota
export function requireQuotaCheck() {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ success: false, error: 'Not authenticated', error_code: 'AUTH_MISSING' })
      return
    }
    if (['admin', 'developer', 'ceo', 'owner'].includes((req as any).user?.role)) { next(); return }

    try {
      const userId = req.user.id
      const { plan, payg_credits } = await getUserPlanAndCredits(userId)
      const monthlyLimit = MONTHLY_QUOTA[plan] ?? 5

      // PAYG credits deduct first (they never expire)
      if (payg_credits > 0) {
        await db
          .update(users)
          .set({ payg_credits: payg_credits - 1 })
          .where(eq(users.id, userId))
        next()
        return
      }

      // Unlimited plan — no quota
      if (monthlyLimit === null) { next(); return }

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
      }

      const current = await db
        .select()
        .from(usageCounters)
        .where(and(eq(usageCounters.user_id, userId), eq(usageCounters.period_start, periodStart)))
        .limit(1)

      const used = current[0]?.quotes_used ?? 0

      if (used >= monthlyLimit) {
        res.status(402).json({
          success: false,
          error_code: 'QUOTA_EXCEEDED',
          used,
          limit: monthlyLimit,
          payg_credits: 0,
          upgrade_url: '/billing',
        })
        return
      }

      await db
        .update(usageCounters)
        .set({ quotes_used: used + 1 })
        .where(and(eq(usageCounters.user_id, userId), eq(usageCounters.period_start, periodStart)))

      next()
    } catch (err) {
      next(err)
    }
  }
}

// Legacy quota check for bulk/supplier_searches (still limit-based)
export function requireQuotaCheckLegacy(
  quotaType: 'bulk' | 'supplier_searches',
  limit: number | null,
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ success: false, error: 'Not authenticated', error_code: 'AUTH_MISSING' })
      return
    }
    if (['admin', 'developer', 'ceo', 'owner'].includes((req as any).user?.role)) { next(); return }
    if (limit === null) { next(); return }

    try {
      const userId = req.user.id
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
      }

      const current = await db
        .select()
        .from(usageCounters)
        .where(and(eq(usageCounters.user_id, userId), eq(usageCounters.period_start, periodStart)))
        .limit(1)

      const row = current[0]
      const fieldMap: Record<string, number> = {
        bulk: row?.bulk_used ?? 0,
        supplier_searches: row?.supplier_searches_used ?? 0,
      }
      const used = fieldMap[quotaType] ?? 0

      if (used >= limit) {
        res.status(402).json({
          success: false,
          error_code: 'QUOTA_EXCEEDED',
          used,
          limit,
          upgrade_url: '/billing',
        })
        return
      }

      const updateMap: Record<string, Partial<typeof usageCounters.$inferInsert>> = {
        bulk: { bulk_used: used + 1 },
        supplier_searches: { supplier_searches_used: used + 1 },
      }

      await db
        .update(usageCounters)
        .set(updateMap[quotaType])
        .where(and(eq(usageCounters.user_id, userId), eq(usageCounters.period_start, periodStart)))

      next()
    } catch (err) {
      next(err)
    }
  }
}
