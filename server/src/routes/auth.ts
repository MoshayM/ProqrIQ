import { Router, Request, Response } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import QRCode from 'qrcode'
import crypto from 'crypto'

// ─── TOTP helpers (RFC 6238 / RFC 4226, no external lib needed) ──────────────
function base32Encode(buf: Buffer): string {
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = 0, val = 0, out = ''
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += alpha[(val >>> (bits - 5)) & 31]; bits -= 5 } }
  if (bits > 0) out += alpha[(val << (5 - bits)) & 31]
  return out
}
function base32Decode(str: string): Buffer {
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  str = str.toUpperCase().replace(/=+$/, '')
  let bits = 0, val = 0
  const out: number[] = []
  for (const ch of str) { const idx = alpha.indexOf(ch); if (idx < 0) continue; val = (val << 5) | idx; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 0xff); bits -= 8 } }
  return Buffer.from(out)
}
function hotpToken(secret: string, counter: bigint): string {
  const key = base32Decode(secret)
  const msg = Buffer.alloc(8)
  msg.writeBigUInt64BE(counter)
  const hmac = crypto.createHmac('sha1', key).update(msg).digest()
  const offset = hmac[hmac.length - 1] & 0x0f
  const code = ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3]
  return String(code % 1_000_000).padStart(6, '0')
}
const totp = {
  generateSecret: () => base32Encode(crypto.randomBytes(20)),
  generate: (secret: string) => hotpToken(secret, BigInt(Math.floor(Date.now() / 30_000))),
  verify: (secret: string, token: string) => {
    const t = BigInt(Math.floor(Date.now() / 30_000))
    return [t - 1n, t, t + 1n].some(c => hotpToken(secret, c) === token.replace(/\s/g, ''))
  },
  keyuri: (email: string, issuer: string, secret: string) =>
    `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`,
}
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server'
import { requireAuth } from '../middleware/auth'
import { avatarUpload, saveUploadedFile } from '../middleware/upload'
import { db, users, auditLog, passkeyCredentials, passkeyChallenges, subscriptions } from '../db/index'
import { eq, lt, and } from 'drizzle-orm'
import { JWT_SECRET, RP_ID, RP_ORIGINS, RP_NAME, NODE_ENV } from '../config'
import { sendWelcomeEmail, sendPasswordResetEmail } from '../services/email'
import { passwordResetTokens } from '../db/index'

const router = Router()

// ─── helpers ─────────────────────────────────────────────────────────────────

const toBase64Url = (buf: Uint8Array) => Buffer.from(buf).toString('base64url')
const fromBase64Url = (s: string): Buffer => Buffer.from(s, 'base64url')

function issueToken(user: { id: string; email: string; role: string; full_name: string }) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role, full_name: user.full_name },
    JWT_SECRET,
    { expiresIn: '24h' },
  )
}

function setAuthCookie(res: Response, token: string) {
  res.cookie('aq_token', token, {
    httpOnly: true,
    secure:   NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge:   24 * 60 * 60 * 1000, // 24 h — matches token expiry
    path:     '/',
  })
}

async function purgeExpiredChallenges() {
  await db.delete(passkeyChallenges).where(lt(passkeyChallenges.expires_at, new Date().toISOString()))
}

// ─── password auth ────────────────────────────────────────────────────────────

// POST /auth/register — public self-service registration
router.post('/register', async (req: Request, res: Response) => {
  try {
    const { email, password, full_name, plan = 'free', billing = 'monthly' } = req.body
    if (!email || !password || !full_name) {
      return res.status(400).json({ success: false, error: 'email, password, and full_name are required', error_code: 'MISSING_FIELDS' })
    }
    if (password.length < 12) {
      return res.status(400).json({ success: false, error: 'Password must be at least 12 characters', error_code: 'WEAK_PASSWORD' })
    }

    const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email))
    if (existing) {
      return res.status(409).json({ success: false, error: 'An account with this email already exists', error_code: 'EMAIL_CONFLICT' })
    }

    const password_hash = await bcrypt.hash(password, 12)
    const id = crypto.randomUUID()
    const now = new Date().toISOString()

    await db.insert(users).values({
      id,
      email,
      full_name,
      password_hash,
      role: 'engineer',
      is_active: true,
      created_at: now,
      updated_at: now,
    })

    const needsPayment = plan === 'pro' || plan === 'organization'
    if (needsPayment) {
      await db.insert(subscriptions).values({
        user_id: id,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        plan: plan as any,
        status: 'pending_payment',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        billing_cycle: (billing === 'annual' ? 'annual' : 'monthly') as any,
        created_at: now,
      })
    }

    await db.insert(auditLog).values({
      id: crypto.randomUUID(),
      user_id: id,
      action: 'user_self_registered',
      entity_type: 'user',
      entity_id: id,
      details: JSON.stringify({ email, plan: needsPayment ? plan : 'free' }),
      created_at: now,
    })

    sendWelcomeEmail(email, full_name).catch((e) => console.error('[email] welcome failed:', e))

    const token = issueToken({ id, email, role: 'engineer', full_name })
    setAuthCookie(res, token)
    return res.status(201).json({
      success: true,
      data: {
        token,
        user: { id, email, role: 'engineer', full_name },
        needs_payment: needsPayment,
        pending_plan:    needsPayment ? plan    : undefined,
        pending_billing: needsPayment ? billing : undefined,
      },
    })
  } catch (err) {
    console.error('Register error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error', error_code: 'INTERNAL_ERROR' })
  }
})

// POST /auth/login
router.post('/login', async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body
    if (!email || !password) {
      return res.status(422).json({ success: false, error: 'Email and password are required', error_code: 'VALIDATION_FAILED' })
    }
    const [user] = await db.select().from(users).where(eq(users.email, email))
    if (!user) return res.status(401).json({ success: false, error: 'Invalid email or password', error_code: 'AUTH_INVALID' })

    // Account scheduled for deletion — allow login (so they can restore), but flag it
    const pendingDeletion = (user as any).deletion_scheduled_at as string | null | undefined
    const isPastDeletion  = pendingDeletion && new Date(pendingDeletion) < new Date()

    // Accounts past their deletion date or deactivated by admin
    if (!user.is_active && !pendingDeletion) {
      return res.status(403).json({ success: false, error: 'Account is deactivated', error_code: 'AUTH_DEACTIVATED' })
    }
    if (isPastDeletion) {
      return res.status(410).json({ success: false, error: 'This account has been permanently deleted.', error_code: 'AUTH_DELETED' })
    }

    const valid = await bcrypt.compare(password, user.password_hash)
    if (!valid) return res.status(401).json({ success: false, error: 'Invalid email or password', error_code: 'AUTH_INVALID' })

    // If TOTP is enabled, return a short-lived temp token and require 2FA step
    if ((user as any).totp_enabled) {
      const tempToken = jwt.sign({ id: user.id, totp_pending: true }, JWT_SECRET, { expiresIn: '5m' })
      return res.json({ success: true, data: { requires_2fa: true, temp_token: tempToken } })
    }

    await db.update(users).set({ last_login: new Date().toISOString() }).where(eq(users.id, user.id))
    const token = issueToken(user)
    setAuthCookie(res, token)
    const { password_hash: _ph, ...profile } = user
    return res.json({
      success: true,
      data: {
        token,
        user: profile,
        deletion_scheduled_at: pendingDeletion ?? null,
      },
    })
  } catch (err) {
    console.error('Login error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error', error_code: 'INTERNAL_ERROR' })
  }
})

// GET /auth/me
router.get('/me', requireAuth, async (req: Request, res: Response) => {
  try {
    const [user] = await db.select().from(users).where(eq(users.id, (req as any).user.id))
    if (!user) return res.status(401).json({ success: false, error: 'User not found', error_code: 'AUTH_INVALID' })
    const { password_hash: _ph, ...profile } = user
    return res.json({ success: true, data: { user: profile } })
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Internal server error', error_code: 'INTERNAL_ERROR' })
  }
})

// POST /auth/logout
router.post('/logout', requireAuth, (_req: Request, res: Response) => {
  res.clearCookie('aq_token', { path: '/' })
  return res.json({ success: true })
})

// ─── profile management (requireAuth) ────────────────────────────────────────

// PATCH /auth/profile — update display name
router.patch('/profile', requireAuth, async (req: Request, res: Response) => {
  try {
    const { id: userId } = (req as any).user
    const { full_name } = req.body
    if (!full_name || typeof full_name !== 'string' || !full_name.trim()) {
      return res.status(422).json({ success: false, error: 'full_name is required', error_code: 'VALIDATION_FAILED' })
    }
    await db.update(users).set({ full_name: full_name.trim(), updated_at: new Date().toISOString() }).where(eq(users.id, userId))
    const [updated] = await db.select().from(users).where(eq(users.id, userId))
    const { password_hash: _ph, ...profile } = updated
    await db.insert(auditLog).values({ user_id: userId, action: 'profile_updated', entity_type: 'user', entity_id: userId })
    return res.json({ success: true, data: { user: profile } })
  } catch (err) {
    console.error('Profile update error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error', error_code: 'INTERNAL_ERROR' })
  }
})

// PATCH /auth/password — change own password
router.patch('/password', requireAuth, async (req: Request, res: Response) => {
  try {
    const { id: userId } = (req as any).user
    const { old_password, new_password } = req.body
    if (!old_password || !new_password) {
      return res.status(422).json({ success: false, error: 'old_password and new_password are required', error_code: 'VALIDATION_FAILED' })
    }
    if (new_password.length < 8) {
      return res.status(422).json({ success: false, error: 'New password must be at least 8 characters', error_code: 'VALIDATION_FAILED' })
    }
    const [user] = await db.select().from(users).where(eq(users.id, userId))
    const valid = await bcrypt.compare(old_password, user.password_hash)
    if (!valid) return res.status(401).json({ success: false, error: 'Current password is incorrect', error_code: 'AUTH_INVALID' })
    const hash = await bcrypt.hash(new_password, 12)
    await db.update(users).set({ password_hash: hash, updated_at: new Date().toISOString() }).where(eq(users.id, userId))
    await db.insert(auditLog).values({ user_id: userId, action: 'password_changed', entity_type: 'user', entity_id: userId })
    return res.json({ success: true })
  } catch (err) {
    console.error('Password change error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error', error_code: 'INTERNAL_ERROR' })
  }
})

// POST /auth/avatar — upload profile picture
router.post('/avatar', requireAuth, avatarUpload, async (req: Request, res: Response) => {
  try {
    const { id: userId } = (req as any).user
    const file = req.file
    if (!file) return res.status(400).json({ success: false, error: 'No file provided', error_code: 'VALIDATION_FAILED' })
    const avatarUrl = await saveUploadedFile(file, 'avatars')
    await db.update(users).set({ avatar_url: avatarUrl, updated_at: new Date().toISOString() }).where(eq(users.id, userId))
    const [updated] = await db.select().from(users).where(eq(users.id, userId))
    const { password_hash: _ph, ...profile } = updated
    await db.insert(auditLog).values({ user_id: userId, action: 'avatar_updated', entity_type: 'user', entity_id: userId })
    return res.json({ success: true, data: { user: profile } })
  } catch (err) {
    console.error('Avatar upload error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error', error_code: 'INTERNAL_ERROR' })
  }
})

// ─── passkey — registration (requireAuth) ─────────────────────────────────────

// GET /auth/passkey/credentials
router.get('/passkey/credentials', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.id
    const creds = await db.select({ id: passkeyCredentials.id, device_type: passkeyCredentials.device_type, created_at: passkeyCredentials.created_at, last_used_at: passkeyCredentials.last_used_at })
      .from(passkeyCredentials)
      .where(eq(passkeyCredentials.user_id, userId))
    return res.json({ success: true, data: { credentials: creds, count: creds.length } })
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Internal server error', error_code: 'INTERNAL_ERROR' })
  }
})

// POST /auth/passkey/register/options
router.post('/passkey/register/options', requireAuth, async (req: Request, res: Response) => {
  try {
    const { id: userId, email, full_name } = (req as any).user
    await purgeExpiredChallenges()
    const existing = await db.select({ id: passkeyCredentials.id, transports: passkeyCredentials.transports })
      .from(passkeyCredentials).where(eq(passkeyCredentials.user_id, userId))
    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: RP_ID,
      userID: userId,
      userName: email,
      userDisplayName: full_name,
      attestationType: 'none',
      excludeCredentials: existing.map(c => ({
        id: fromBase64Url(c.id),
        type: 'public-key' as const,
        transports: c.transports ? JSON.parse(c.transports) : [],
      })),
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
    })
    await db.delete(passkeyChallenges).where(eq(passkeyChallenges.user_id, userId))
    const challengeId = crypto.randomUUID()
    await db.insert(passkeyChallenges).values({
      id: challengeId,
      challenge: options.challenge,
      user_id: userId,
      expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    })
    return res.json({ success: true, data: { options, challengeId } })
  } catch (err) {
    console.error('Passkey register options error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error', error_code: 'INTERNAL_ERROR' })
  }
})

// POST /auth/passkey/register/verify
router.post('/passkey/register/verify', requireAuth, async (req: Request, res: Response) => {
  try {
    const { id: userId } = (req as any).user
    const { response, challengeId } = req.body
    const [challengeRow] = await db.select().from(passkeyChallenges)
      .where(and(eq(passkeyChallenges.id, challengeId), eq(passkeyChallenges.user_id, userId)))
    if (!challengeRow || new Date(challengeRow.expires_at) < new Date()) {
      return res.status(400).json({ success: false, error: 'Challenge expired or not found', error_code: 'PASSKEY_CHALLENGE_INVALID' })
    }
    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: challengeRow.challenge,
      expectedOrigin: RP_ORIGINS,
      expectedRPID: RP_ID,
    })
    if (!verification.verified || !verification.registrationInfo) {
      return res.status(400).json({ success: false, error: 'Passkey verification failed', error_code: 'PASSKEY_VERIFY_FAILED' })
    }
    const { credentialID, credentialPublicKey, counter, credentialDeviceType, credentialBackedUp } = verification.registrationInfo
    await db.insert(passkeyCredentials).values({
      id: toBase64Url(credentialID),
      user_id: userId,
      public_key: toBase64Url(credentialPublicKey),
      counter,
      device_type: credentialDeviceType,
      backed_up: credentialBackedUp,
      transports: JSON.stringify(response.response?.transports ?? []),
    })
    await db.delete(passkeyChallenges).where(eq(passkeyChallenges.id, challengeId))
    await db.insert(auditLog).values({ user_id: userId, action: 'passkey_registered', entity_type: 'user', entity_id: userId })
    return res.json({ success: true })
  } catch (err) {
    console.error('Passkey register verify error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error', error_code: 'INTERNAL_ERROR' })
  }
})

// ─── passkey — authentication (public) ────────────────────────────────────────

// POST /auth/passkey/auth/options
router.post('/passkey/auth/options', async (req: Request, res: Response) => {
  try {
    await purgeExpiredChallenges()
    const { email } = req.body
    let allowCredentials: { id: Buffer; type: 'public-key' }[] = []
    let userId: string | null = null
    if (email) {
      const [user] = await db.select().from(users).where(eq(users.email, email))
      if (user) {
        userId = user.id
        const creds = await db.select({ id: passkeyCredentials.id }).from(passkeyCredentials).where(eq(passkeyCredentials.user_id, user.id))
        allowCredentials = creds.map(c => ({ id: fromBase64Url(c.id), type: 'public-key' as const }))
      }
    }
    const options = await generateAuthenticationOptions({
      rpID: RP_ID,
      userVerification: 'preferred',
      ...(allowCredentials.length > 0 ? { allowCredentials } : {}),
    })
    const challengeId = crypto.randomUUID()
    await db.insert(passkeyChallenges).values({
      id: challengeId,
      challenge: options.challenge,
      user_id: userId,
      expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    })
    return res.json({ success: true, data: { options, challengeId } })
  } catch (err) {
    console.error('Passkey auth options error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error', error_code: 'INTERNAL_ERROR' })
  }
})

// POST /auth/passkey/auth/verify
router.post('/passkey/auth/verify', async (req: Request, res: Response) => {
  try {
    const { response, challengeId } = req.body
    if (!response?.id || !challengeId) {
      return res.status(400).json({ success: false, error: 'Missing response or challengeId', error_code: 'VALIDATION_FAILED' })
    }
    const [challengeRow] = await db.select().from(passkeyChallenges).where(eq(passkeyChallenges.id, challengeId))
    if (!challengeRow || new Date(challengeRow.expires_at) < new Date()) {
      return res.status(400).json({ success: false, error: 'Challenge expired', error_code: 'PASSKEY_CHALLENGE_INVALID' })
    }
    const [cred] = await db.select().from(passkeyCredentials).where(eq(passkeyCredentials.id, response.id))
    if (!cred) return res.status(401).json({ success: false, error: 'Passkey not registered', error_code: 'AUTH_INVALID' })
    const [user] = await db.select().from(users).where(eq(users.id, cred.user_id))
    if (!user || !user.is_active) return res.status(401).json({ success: false, error: 'User not found or inactive', error_code: 'AUTH_INVALID' })
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challengeRow.challenge,
      expectedOrigin: RP_ORIGINS,
      expectedRPID: RP_ID,
      authenticator: {
        credentialID: fromBase64Url(cred.id),
        credentialPublicKey: fromBase64Url(cred.public_key),
        counter: cred.counter,
        transports: cred.transports ? JSON.parse(cred.transports) : undefined,
      },
    })
    if (!verification.verified) {
      return res.status(401).json({ success: false, error: 'Passkey authentication failed', error_code: 'AUTH_INVALID' })
    }
    await db.update(passkeyCredentials)
      .set({ counter: verification.authenticationInfo.newCounter, last_used_at: new Date().toISOString() })
      .where(eq(passkeyCredentials.id, cred.id))
    await db.delete(passkeyChallenges).where(eq(passkeyChallenges.id, challengeId))
    await db.update(users).set({ last_login: new Date().toISOString() }).where(eq(users.id, user.id))
    const token = issueToken(user)
    const { password_hash: _ph, ...profile } = user
    return res.json({ success: true, data: { token, user: profile } })
  } catch (err) {
    console.error('Passkey auth verify error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error', error_code: 'INTERNAL_ERROR' })
  }
})

// ─── Account self-deletion ────────────────────────────────────────────────────

// POST /auth/delete-account — schedule deletion in 7 days
router.post('/delete-account', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId   = (req as any).user!.id as string
    const { password } = req.body
    if (!password) {
      return res.status(422).json({ success: false, error: 'Password confirmation is required', error_code: 'MISSING_PASSWORD' })
    }
    const [user] = await db.select().from(users).where(eq(users.id, userId))
    if (!user) return res.status(404).json({ success: false, error: 'User not found' })
    if (['admin', 'developer'].includes(user.role)) {
      return res.status(403).json({ success: false, error: 'Admin and developer accounts cannot be deleted', error_code: 'ROLE_PROTECTED' })
    }
    const valid = await bcrypt.compare(password, user.password_hash)
    if (!valid) return res.status(401).json({ success: false, error: 'Incorrect password', error_code: 'AUTH_INVALID' })

    const scheduledAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
    await db.update(users)
      .set({ deletion_scheduled_at: scheduledAt, updated_at: new Date().toISOString() } as any)
      .where(eq(users.id, userId))

    await db.insert(auditLog).values({
      id: crypto.randomUUID(), user_id: userId, action: 'account_deletion_scheduled',
      entity_type: 'user', entity_id: userId,
      details: JSON.stringify({ scheduled_at: scheduledAt }),
      created_at: new Date().toISOString(),
    })

    return res.json({ success: true, data: { deletion_scheduled_at: scheduledAt } })
  } catch (err) {
    console.error('Delete account error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

// POST /auth/delete-account/immediate — permanent immediate deletion
router.post('/delete-account/immediate', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId   = (req as any).user!.id as string
    const { password } = req.body
    if (!password) {
      return res.status(422).json({ success: false, error: 'Password confirmation is required', error_code: 'MISSING_PASSWORD' })
    }
    const [user] = await db.select().from(users).where(eq(users.id, userId))
    if (!user) return res.status(404).json({ success: false, error: 'User not found' })
    if (['admin', 'developer'].includes(user.role)) {
      return res.status(403).json({ success: false, error: 'Admin and developer accounts cannot be deleted', error_code: 'ROLE_PROTECTED' })
    }
    const valid = await bcrypt.compare(password, user.password_hash)
    if (!valid) return res.status(401).json({ success: false, error: 'Incorrect password', error_code: 'AUTH_INVALID' })

    // Anonymise personal data but keep the row so FK references don't break
    const now = new Date().toISOString()
    await db.update(users).set({
      email:         `deleted_${userId}@removed.invalid`,
      full_name:     'Deleted User',
      password_hash: '',
      avatar_url:    null,
      is_active:     false,
      deletion_scheduled_at: now,
      updated_at:    now,
    } as any).where(eq(users.id, userId))

    await db.insert(auditLog).values({
      id: crypto.randomUUID(), user_id: userId, action: 'account_deleted_immediate',
      entity_type: 'user', entity_id: userId,
      details: JSON.stringify({ deleted_at: now }),
      created_at: now,
    })

    return res.json({ success: true })
  } catch (err) {
    console.error('Immediate delete error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

// POST /auth/restore-account — cancel a scheduled deletion (within the 7-day window)
router.post('/restore-account', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user!.id as string
    const [user] = await db.select().from(users).where(eq(users.id, userId))
    if (!user) return res.status(404).json({ success: false, error: 'User not found' })
    const pendingDeletion = (user as any).deletion_scheduled_at as string | null
    if (!pendingDeletion) {
      return res.status(400).json({ success: false, error: 'No deletion is scheduled for this account' })
    }
    if (new Date(pendingDeletion) < new Date()) {
      return res.status(410).json({ success: false, error: 'The deletion window has passed and cannot be restored' })
    }
    await db.update(users)
      .set({ deletion_scheduled_at: null, is_active: true, updated_at: new Date().toISOString() } as any)
      .where(eq(users.id, userId))
    await db.insert(auditLog).values({
      id: crypto.randomUUID(), user_id: userId, action: 'account_deletion_restored',
      entity_type: 'user', entity_id: userId,
      details: JSON.stringify({ restored_at: new Date().toISOString() }),
      created_at: new Date().toISOString(),
    })
    return res.json({ success: true })
  } catch (err) {
    console.error('Restore account error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

// ─── POST /auth/forgot-password ──────────────────────────────────────────────
router.post('/forgot-password', async (req: Request, res: Response) => {
  try {
    const { email } = req.body as { email?: string }
    if (!email) return res.status(400).json({ success: false, error: 'Email is required' })

    // Always return 200 — never reveal whether the email exists
    const [user] = await db.select({ id: users.id, full_name: users.full_name, email: users.email })
      .from(users).where(eq(users.email, email.trim().toLowerCase())).limit(1)

    if (user) {
      const rawToken    = Buffer.from(crypto.randomUUID() + crypto.randomUUID()).toString('hex')
      const tokenHash   = require('crypto').createHash('sha256').update(rawToken).digest('hex')
      const expiresAt   = new Date(Date.now() + 60 * 60 * 1000).toISOString() // 1 hour

      // Invalidate any prior unused tokens for this user
      await db.delete(passwordResetTokens).where(eq(passwordResetTokens.user_id, user.id))

      await db.insert(passwordResetTokens).values({
        user_id:    user.id,
        token_hash: tokenHash,
        expires_at: expiresAt,
      })

      const appUrl   = process.env.APP_URL ?? 'https://proqriq.vercel.app'
      const resetUrl = `${appUrl}/reset-password?token=${rawToken}`

      sendPasswordResetEmail(user.email, { full_name: user.full_name, reset_url: resetUrl })
        .catch(e => console.error('[email] reset failed:', e))
    }

    return res.json({ success: true })
  } catch (err) {
    console.error('Forgot-password error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

// ─── POST /auth/reset-password ───────────────────────────────────────────────
router.post('/reset-password', async (req: Request, res: Response) => {
  try {
    const { token, password } = req.body as { token?: string; password?: string }
    if (!token || !password) {
      return res.status(400).json({ success: false, error: 'token and password are required' })
    }
    if (password.length < 12) {
      return res.status(400).json({ success: false, error: 'Password must be at least 12 characters', error_code: 'WEAK_PASSWORD' })
    }

    const tokenHash = require('crypto').createHash('sha256').update(token).digest('hex')
    const [row] = await db.select().from(passwordResetTokens)
      .where(eq(passwordResetTokens.token_hash, tokenHash)).limit(1)

    if (!row || row.used_at || new Date(row.expires_at) < new Date()) {
      return res.status(400).json({ success: false, error: 'Reset link is invalid or has expired', error_code: 'TOKEN_INVALID' })
    }

    const password_hash = await bcrypt.hash(password, 12)
    const now = new Date().toISOString()

    await db.update(users)
      .set({ password_hash, updated_at: now })
      .where(eq(users.id, row.user_id))

    await db.update(passwordResetTokens)
      .set({ used_at: now })
      .where(eq(passwordResetTokens.id, row.id))

    return res.json({ success: true })
  } catch (err) {
    console.error('Reset-password error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

// ─── TOTP 2FA routes ──────────────────────────────────────────────────────────

// POST /auth/2fa/verify — complete login with TOTP code (uses temp_token)
router.post('/2fa/verify', async (req: Request, res: Response) => {
  try {
    const { temp_token, code, backup_code } = req.body
    if (!temp_token) return res.status(422).json({ success: false, error: 'temp_token required' })

    let payload: any
    try { payload = jwt.verify(temp_token, JWT_SECRET) } catch {
      return res.status(401).json({ success: false, error: 'Invalid or expired temp token', error_code: 'AUTH_INVALID' })
    }
    if (!payload.totp_pending) return res.status(401).json({ success: false, error: 'Invalid temp token', error_code: 'AUTH_INVALID' })

    const [user] = await db.select().from(users).where(eq(users.id, payload.id))
    if (!user || !(user as any).totp_enabled) return res.status(401).json({ success: false, error: 'User not found', error_code: 'AUTH_INVALID' })

    // Verify TOTP or backup code
    let verified = false
    if (code) {
      verified = totp.verify((user as any).totp_secret, String(code).replace(/\s/g, ''))
    } else if (backup_code) {
      const stored: string[] = JSON.parse((user as any).totp_backup_codes ?? '[]')
      const hash = crypto.createHash('sha256').update(backup_code.trim().toUpperCase()).digest('hex')
      const idx = stored.indexOf(hash)
      if (idx !== -1) {
        verified = true
        stored.splice(idx, 1)
        await db.update(users).set({ totp_backup_codes: JSON.stringify(stored) } as any).where(eq(users.id, user.id))
      }
    }
    if (!verified) return res.status(401).json({ success: false, error: 'Invalid code', error_code: 'TOTP_INVALID' })

    await db.update(users).set({ last_login: new Date().toISOString() }).where(eq(users.id, user.id))
    const token = issueToken(user)
    setAuthCookie(res, token)
    const { password_hash: _ph, ...profile } = user
    return res.json({ success: true, data: { token, user: profile } })
  } catch (err) {
    console.error('2fa/verify error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

// POST /auth/2fa/setup — generate TOTP secret + QR code (requireAuth, not yet enabled)
router.post('/2fa/setup', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.id
    const [user] = await db.select().from(users).where(eq(users.id, userId))
    if (!user) return res.status(404).json({ success: false, error: 'User not found' })

    const secret = totp.generateSecret()
    const otpauthUrl = totp.keyuri(user.email, 'ProqrIQ', secret)
    const qrCodeDataUrl = await QRCode.toDataURL(otpauthUrl)

    // Store secret temporarily (not enabled yet — enabled on verify)
    await db.update(users).set({ totp_secret: secret } as any).where(eq(users.id, userId))

    return res.json({ success: true, data: { secret, qr_code: qrCodeDataUrl, otpauth_url: otpauthUrl } })
  } catch (err) {
    console.error('2fa/setup error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

// POST /auth/2fa/enable — verify token and activate TOTP
router.post('/2fa/enable', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.id
    const { code } = req.body
    if (!code) return res.status(422).json({ success: false, error: 'code required' })

    const [user] = await db.select().from(users).where(eq(users.id, userId))
    if (!user || !(user as any).totp_secret) return res.status(400).json({ success: false, error: 'Run /2fa/setup first' })

    const verified = totp.verify((user as any).totp_secret, String(code).replace(/\s/g, ''))
    if (!verified) return res.status(401).json({ success: false, error: 'Invalid code — check your authenticator app', error_code: 'TOTP_INVALID' })

    // Generate 8 single-use backup codes
    const rawCodes = Array.from({ length: 8 }, () =>
      crypto.randomBytes(4).toString('hex').toUpperCase().match(/.{4}/g)!.join('-'),
    )
    const hashed = rawCodes.map(c => crypto.createHash('sha256').update(c).digest('hex'))

    await db.update(users).set({
      totp_enabled: true as any,
      totp_backup_codes: JSON.stringify(hashed),
    } as any).where(eq(users.id, userId))

    await db.insert(auditLog).values({ user_id: userId, action: '2fa_enabled', entity_type: 'user', entity_id: userId })

    return res.json({ success: true, data: { backup_codes: rawCodes } })
  } catch (err) {
    console.error('2fa/enable error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

// POST /auth/2fa/disable — disable TOTP (requires password confirmation)
router.post('/2fa/disable', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.id
    const { password } = req.body
    if (!password) return res.status(422).json({ success: false, error: 'password required' })

    const [user] = await db.select().from(users).where(eq(users.id, userId))
    if (!user) return res.status(404).json({ success: false, error: 'User not found' })

    const valid = await bcrypt.compare(password, user.password_hash)
    if (!valid) return res.status(401).json({ success: false, error: 'Incorrect password', error_code: 'AUTH_INVALID' })

    await db.update(users).set({ totp_enabled: false as any, totp_secret: null, totp_backup_codes: null } as any).where(eq(users.id, userId))
    await db.insert(auditLog).values({ user_id: userId, action: '2fa_disabled', entity_type: 'user', entity_id: userId })

    return res.json({ success: true })
  } catch (err) {
    console.error('2fa/disable error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

// POST /auth/2fa/regenerate-backup — generate new backup codes (requires TOTP code)
router.post('/2fa/regenerate-backup', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.id
    const { code } = req.body
    if (!code) return res.status(422).json({ success: false, error: 'code required' })

    const [user] = await db.select().from(users).where(eq(users.id, userId))
    if (!user || !(user as any).totp_enabled) return res.status(400).json({ success: false, error: '2FA not enabled' })

    const verified = totp.verify((user as any).totp_secret, String(code).replace(/\s/g, ''))
    if (!verified) return res.status(401).json({ success: false, error: 'Invalid code', error_code: 'TOTP_INVALID' })

    const rawCodes = Array.from({ length: 8 }, () =>
      crypto.randomBytes(4).toString('hex').toUpperCase().match(/.{4}/g)!.join('-'),
    )
    const hashed = rawCodes.map(c => crypto.createHash('sha256').update(c).digest('hex'))
    await db.update(users).set({ totp_backup_codes: JSON.stringify(hashed) } as any).where(eq(users.id, userId))

    return res.json({ success: true, data: { backup_codes: rawCodes } })
  } catch (err) {
    console.error('2fa/regenerate-backup error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

export { router }
