import { Request, Response, NextFunction } from 'express'

// ─── Types ────────────────────────────────────────────────────────────────────

export type ViolationType =
  | 'suspicious_ua'
  | 'bulk_extraction'
  | 'rapid_export'
  | 'ai_scraping'
  | 'rate_abuse'

export interface ShieldViolation {
  id:            string
  timestamp:     string
  user_id:       string | null
  ip:            string
  violation_type: ViolationType
  details:       string
  severity:      'low' | 'medium' | 'high'
}

// ─── In-memory sliding window stores ─────────────────────────────────────────

// userId → sorted list of timestamps (ms)
const exportWindows   = new Map<string, number[]>()
const bulkWindows     = new Map<string, number[]>()
const aiCallWindows   = new Map<string, number[]>()
const violations:       ShieldViolation[] = []

const WINDOW_MS       = 15 * 60 * 1000 // 15 min
const EXPORT_LIMIT    = 20              // exports per window
const BULK_EXT_LIMIT  = 60             // resource fetches per window (bulk extraction heuristic)
const AI_CALL_LIMIT   = 60             // AI calls per window for anomaly alert

// ─── Sliding-window helper ────────────────────────────────────────────────────

function countInWindow(store: Map<string, number[]>, key: string, nowMs: number): number {
  const times = store.get(key) ?? []
  const fresh = times.filter(t => nowMs - t < WINDOW_MS)
  store.set(key, fresh)
  return fresh.length
}

function recordHit(store: Map<string, number[]>, key: string, nowMs: number): void {
  const times = store.get(key) ?? []
  times.push(nowMs)
  store.set(key, times)
}

// ─── Suspicious user-agent detection ─────────────────────────────────────────

const SCRAPER_UA_PATTERNS = [
  /python-requests/i,
  /scrapy/i,
  /curl\//i,
  /wget\//i,
  /httpx/i,
  /go-http-client/i,
  /java\/\d/i,
  /libwww/i,
  /okhttp/i,
  /axios\/\d/i,  // programmatic axios (not browser)
]

export function detectSuspiciousUA(req: Request): boolean {
  const ua = req.headers['user-agent'] ?? ''
  // Exclude legitimate browser UA strings (contain Mozilla)
  if (ua.includes('Mozilla/')) return false
  return SCRAPER_UA_PATTERNS.some(p => p.test(ua))
}

// ─── Bulk extraction heuristic ────────────────────────────────────────────────

export function detectBulkExtraction(userId: string, nowMs = Date.now()): boolean {
  recordHit(bulkWindows, userId, nowMs)
  return countInWindow(bulkWindows, userId, nowMs) > BULK_EXT_LIMIT
}

// ─── Rapid export detection ────────────────────────────────────────────────────

export function detectRapidExport(userId: string, nowMs = Date.now()): boolean {
  recordHit(exportWindows, userId, nowMs)
  return countInWindow(exportWindows, userId, nowMs) > EXPORT_LIMIT
}

// ─── AI call anomaly detection ─────────────────────────────────────────────────

export function detectAiScraping(userId: string, nowMs = Date.now()): boolean {
  recordHit(aiCallWindows, userId, nowMs)
  return countInWindow(aiCallWindows, userId, nowMs) > AI_CALL_LIMIT
}

// ─── Violation logger ─────────────────────────────────────────────────────────

export async function logShieldViolation(
  req: Request,
  violation_type: ViolationType,
  details: string,
  severity: ShieldViolation['severity'] = 'medium',
): Promise<void> {
  const userId = req.user?.id ?? null
  const ip     = (req.ip ?? req.socket?.remoteAddress ?? 'unknown').replace('::ffff:', '')

  const violation: ShieldViolation = {
    id:             crypto.randomUUID(),
    timestamp:      new Date().toISOString(),
    user_id:        userId,
    ip,
    violation_type,
    details,
    severity,
  }

  violations.unshift(violation)
  if (violations.length > 2000) violations.length = 2000 // cap memory

  // Persist to audit_log asynchronously — never block the request
  try {
    const { db }       = await import('../db')
    const { auditLog } = await import('../db/schema')
    await db.insert(auditLog).values({
      id:          violation.id,
      user_id:     userId ?? 'anonymous',
      action:      `shield_violation:${violation_type}`,
      entity_type: 'shield',
      entity_id:   violation.id,
      details:     JSON.stringify({ ip, severity, details }),
      created_at:  violation.timestamp,
    })
  } catch {
    // audit persistence failing must not crash the app
  }
}

// ─── Shield middleware (applied to sensitive routes) ─────────────────────────

export function shieldMiddleware(req: Request, res: Response, next: NextFunction): void {
  const userId = req.user?.id

  // 1. Suspicious user-agent
  if (detectSuspiciousUA(req)) {
    logShieldViolation(req, 'suspicious_ua', `UA: ${req.headers['user-agent'] ?? 'none'}`, 'high')
    // Log only — do not block; prevents false positives on legitimate API integrations
  }

  // 2. Rapid export detection (apply to export paths)
  if (userId && (req.path.includes('export') || req.path.includes('pdf'))) {
    if (detectRapidExport(userId)) {
      logShieldViolation(req, 'rapid_export', `${countInWindow(exportWindows, userId, Date.now())} exports in 15 min`, 'high')
      res.status(429).json({
        success:    false,
        error:      'Export rate limit exceeded. Please wait before exporting again.',
        error_code: 'EXPORT_RATE_LIMITED',
      })
      return
    }
  }

  // 3. AI scraping detection (apply to AI routes)
  if (userId && req.path.startsWith('/ai/')) {
    if (detectAiScraping(userId)) {
      logShieldViolation(req, 'ai_scraping', `${countInWindow(aiCallWindows, userId, Date.now())} AI calls in 15 min`, 'high')
      // Log only for now — hard block after further calibration
    }
  }

  next()
}

// ─── Stats / violations accessors (used by shield route) ─────────────────────

export function getShieldViolations(limit = 50): ShieldViolation[] {
  return violations.slice(0, limit)
}

export function getShieldStats(): {
  total_violations: number
  by_type: Record<ViolationType, number>
  by_severity: Record<string, number>
  last_24h: number
} {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000

  const by_type = violations.reduce((acc, v) => {
    acc[v.violation_type] = (acc[v.violation_type] ?? 0) + 1
    return acc
  }, {} as Record<ViolationType, number>)

  const by_severity = violations.reduce((acc, v) => {
    acc[v.severity] = (acc[v.severity] ?? 0) + 1
    return acc
  }, {} as Record<string, number>)

  const last_24h = violations.filter(v => new Date(v.timestamp).getTime() > cutoff).length

  return {
    total_violations: violations.length,
    by_type,
    by_severity,
    last_24h,
  }
}
