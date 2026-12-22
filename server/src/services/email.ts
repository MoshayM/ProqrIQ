import { Resend } from 'resend'

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null
const FROM = process.env.EMAIL_FROM ?? 'ProqrIQ <noreply@proqriq.com>'
const APP_URL = process.env.APP_URL ?? 'https://proqriq.vercel.app'

function base(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${title}</title>
</head>
<body style="margin:0;padding:0;background:#f4f6fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fb;padding:32px 16px;">
  <tr><td align="center">
    <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">
      <!-- Header -->
      <tr>
        <td style="background:#1e2d4e;border-radius:12px 12px 0 0;padding:24px 32px;">
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td>
                <span style="font-size:18px;font-weight:700;color:#ffffff;letter-spacing:-0.3px;">ProqrIQ</span>
                <span style="font-size:12px;color:rgba(255,255,255,0.5);margin-left:8px;">Cost Engineering Platform</span>
              </td>
            </tr>
          </table>
        </td>
      </tr>
      <!-- Body -->
      <tr>
        <td style="background:#ffffff;padding:32px;border-left:1px solid #e5e8ef;border-right:1px solid #e5e8ef;">
          ${body}
        </td>
      </tr>
      <!-- Footer -->
      <tr>
        <td style="background:#f4f6fb;border:1px solid #e5e8ef;border-top:none;border-radius:0 0 12px 12px;padding:16px 32px;">
          <p style="margin:0;font-size:11px;color:#9aa3b2;line-height:1.5;">
            This is an automated notification from ProqrIQ. If you have questions, contact your system administrator.
            <br/>© ${new Date().getFullYear()} ProqrIQ. All rights reserved.
          </p>
        </td>
      </tr>
    </table>
  </td></tr>
</table>
</body>
</html>`
}

function quoteLink(quoteId: string) {
  return `${APP_URL}/quotes/${quoteId}`
}

function statusBadge(label: string, color: string) {
  return `<span style="display:inline-block;padding:3px 10px;border-radius:20px;font-size:11px;font-weight:600;background:${color};color:#fff;">${label}</span>`
}

function ctaButton(label: string, href: string) {
  return `<a href="${href}" style="display:inline-block;margin-top:20px;padding:12px 24px;background:#1e2d4e;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">${label}</a>`
}

function metaRow(label: string, value: string) {
  return `<tr>
    <td style="padding:6px 0;font-size:12px;color:#9aa3b2;width:140px;vertical-align:top;">${label}</td>
    <td style="padding:6px 0;font-size:13px;color:#0f1729;font-weight:500;">${value}</td>
  </tr>`
}

async function send(to: string | string[], subject: string, html: string): Promise<void> {
  if (!resend) {
    console.log(`[email] RESEND_API_KEY not set — skipping email to ${to}: "${subject}"`)
    return
  }
  try {
    await resend.emails.send({ from: FROM, to: Array.isArray(to) ? to : [to], subject, html })
  } catch (err) {
    console.error('[email] send failed:', err)
  }
}

// ── Password reset (to user) ──────────────────────────────────────────────────

export async function sendPasswordResetEmail(
  recipientEmail: string,
  opts: { full_name: string; reset_url: string },
): Promise<void> {
  const firstName = opts.full_name.split(' ')[0]
  const body = `
    <h2 style="margin:0 0 4px;font-size:20px;color:#0f1729;">Reset your password</h2>
    <p style="margin:0 0 20px;font-size:14px;color:#9aa3b2;">Hi ${firstName}, we received a request to reset your ProqrIQ password.</p>
    <div style="padding:16px;background:#f0f4ff;border:1px solid #c7d2fe;border-radius:8px;margin-bottom:20px;">
      <p style="margin:0;font-size:13px;color:#1e2d4e;">
        Click the button below to set a new password. This link expires in <strong>1 hour</strong>.
        <br/><br/>
        If you didn't request a password reset, you can safely ignore this email — your password won't change.
      </p>
    </div>
    ${ctaButton('Reset Password →', opts.reset_url)}
    <p style="margin-top:20px;font-size:11px;color:#9aa3b2;">
      For security, this link can only be used once and expires in 1 hour.<br/>
      If the button doesn't work, copy this URL: <span style="color:#2563eb;">${opts.reset_url}</span>
    </p>
  `
  await send(recipientEmail, 'Reset your ProqrIQ password', base('Password Reset', body))
}

// ── Quote submitted (to CEO / admin) ─────────────────────────────────────────

export async function sendQuoteSubmittedEmail(
  recipients: string[],
  quote: { id: string; part_name?: string | null; created_by_name?: string | null; quote_type?: string | null },
): Promise<void> {
  if (!recipients.length) return
  const partName = quote.part_name ?? 'Unknown Part'
  const submitter = quote.created_by_name ?? 'An engineer'
  const shortId = quote.id.slice(0, 8).toUpperCase()

  const body = `
    <h2 style="margin:0 0 4px;font-size:20px;color:#0f1729;">Quotation Awaiting Your Approval</h2>
    <p style="margin:0 0 20px;font-size:14px;color:#9aa3b2;">${submitter} has submitted a quotation for CEO approval.</p>
    ${statusBadge('Pending Approval', '#d97706')}
    <table cellpadding="0" cellspacing="0" style="margin-top:20px;width:100%;">
      ${metaRow('Quote ID', shortId)}
      ${metaRow('Part', partName)}
      ${metaRow('Type', (quote.quote_type ?? 'individual').replace(/_/g, ' '))}
      ${metaRow('Submitted by', submitter)}
      ${metaRow('Date', new Date().toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric' }))}
    </table>
    ${ctaButton('Review & Approve →', quoteLink(quote.id))}
  `
  await send(recipients, `[ProqrIQ] Quotation ${shortId} needs your approval`, base('Quotation Submitted', body))
}

// ── Quote approved (to engineer) ─────────────────────────────────────────────

export async function sendQuoteApprovedEmail(
  recipientEmail: string,
  quote: { id: string; part_name?: string | null; ceo_notes?: string | null },
): Promise<void> {
  const partName = quote.part_name ?? 'Unknown Part'
  const shortId = quote.id.slice(0, 8).toUpperCase()

  const body = `
    <h2 style="margin:0 0 4px;font-size:20px;color:#0f1729;">Your Quotation Has Been Approved</h2>
    <p style="margin:0 0 20px;font-size:14px;color:#9aa3b2;">Great news — a CEO has approved your quotation.</p>
    ${statusBadge('Approved', '#16a34a')}
    <table cellpadding="0" cellspacing="0" style="margin-top:20px;width:100%;">
      ${metaRow('Quote ID', shortId)}
      ${metaRow('Part', partName)}
      ${metaRow('Date', new Date().toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric' }))}
      ${quote.ceo_notes ? metaRow('CEO Notes', quote.ceo_notes) : ''}
    </table>
    ${ctaButton('View Approved Quotation →', quoteLink(quote.id))}
  `
  await send(recipientEmail, `[ProqrIQ] Quotation ${shortId} approved ✓`, base('Quotation Approved', body))
}

// ── Quote rejected (to engineer) ─────────────────────────────────────────────

export async function sendQuoteRejectedEmail(
  recipientEmail: string,
  quote: { id: string; part_name?: string | null },
  notes: string,
): Promise<void> {
  const partName = quote.part_name ?? 'Unknown Part'
  const shortId = quote.id.slice(0, 8).toUpperCase()

  const body = `
    <h2 style="margin:0 0 4px;font-size:20px;color:#0f1729;">Quotation Returned for Review</h2>
    <p style="margin:0 0 20px;font-size:14px;color:#9aa3b2;">Your quotation has been returned with feedback. Please review the notes and resubmit.</p>
    ${statusBadge('Needs Revision', '#dc2626')}
    <table cellpadding="0" cellspacing="0" style="margin-top:20px;width:100%;">
      ${metaRow('Quote ID', shortId)}
      ${metaRow('Part', partName)}
      ${metaRow('Date', new Date().toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric' }))}
    </table>
    ${notes ? `<div style="margin-top:20px;padding:16px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;">
      <p style="margin:0 0 4px;font-size:11px;font-weight:700;color:#9aa3b2;text-transform:uppercase;letter-spacing:.05em;">CEO Feedback</p>
      <p style="margin:0;font-size:14px;color:#0f1729;">${notes}</p>
    </div>` : ''}
    ${ctaButton('Revise Quotation →', quoteLink(quote.id))}
  `
  await send(recipientEmail, `[ProqrIQ] Quotation ${shortId} needs revision`, base('Quotation Returned', body))
}

// ── Batch complete (to submitter) ─────────────────────────────────────────────

export async function sendBatchCompleteEmail(
  recipientEmail: string,
  batch: { id: string; name?: string | null; total_items?: number | null; completed_items?: number | null; failed_items?: number | null },
): Promise<void> {
  const name = batch.name ?? batch.id.slice(0, 8).toUpperCase()
  const total = batch.total_items ?? 0
  const completed = batch.completed_items ?? 0
  const failed = batch.failed_items ?? 0
  const passed = completed - failed

  const body = `
    <h2 style="margin:0 0 4px;font-size:20px;color:#0f1729;">Bulk Costing Batch Complete</h2>
    <p style="margin:0 0 20px;font-size:14px;color:#9aa3b2;">Your batch "<strong>${name}</strong>" has finished processing.</p>
    ${statusBadge(failed > 0 ? 'Completed with errors' : 'All items costed', failed > 0 ? '#d97706' : '#16a34a')}
    <table cellpadding="0" cellspacing="0" style="margin-top:20px;width:100%;">
      ${metaRow('Batch', name)}
      ${metaRow('Total items', String(total))}
      ${metaRow('Succeeded', String(passed))}
      ${failed > 0 ? metaRow('Failed', String(failed)) : ''}
      ${metaRow('Date', new Date().toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric' }))}
    </table>
    ${ctaButton('View Batch Results →', `${APP_URL}/bulk/${batch.id}`)}
  `
  await send(recipientEmail, `[ProqrIQ] Batch "${name}" complete — ${passed}/${total} costed`, base('Batch Complete', body))
}

// ── Welcome (to new registrant) ──────────────────────────────────────────────

export async function sendWelcomeEmail(
  recipientEmail: string,
  fullName: string,
): Promise<void> {
  const body = `
    <h2 style="margin:0 0 4px;font-size:20px;color:#0f1729;">Welcome to ProqrIQ, ${fullName.split(' ')[0]}!</h2>
    <p style="margin:0 0 20px;font-size:14px;color:#9aa3b2;">Your account is ready. Here's how to get started.</p>
    <div style="space-y:12px;">
      ${[
        ['1. Upload a part drawing', 'Start a new quote (press N), upload your engineering drawing, and let AI analyse it.'],
        ['2. Review the cost estimate', 'Check the AI-generated breakdown — material, labour, cycle time, overheads.'],
        ['3. Submit for approval', 'Once confident, submit the quote to your CEO for sign-off.'],
        ['4. Explore bulk & assembly', 'Cost up to 50 parts at once, or build a full BOM assembly with roll-up.'],
      ].map(([title, desc]) => `
        <div style="display:flex;gap:12px;margin-bottom:12px;padding:12px;background:#f8f9fc;border-radius:8px;">
          <div style="flex:1;">
            <p style="margin:0 0 2px;font-size:13px;font-weight:600;color:#0f1729;">${title}</p>
            <p style="margin:0;font-size:12px;color:#9aa3b2;">${desc}</p>
          </div>
        </div>`).join('')}
    </div>
    ${ctaButton('Open ProqrIQ →', APP_URL)}
    <p style="margin-top:16px;font-size:11px;color:#9aa3b2;">
      Need help? Use the Help Assistant (? button) inside the app, or reply to this email.
    </p>
  `
  await send(recipientEmail, 'Welcome to ProqrIQ — here\'s how to get started', base('Welcome to ProqrIQ', body))
}

// ── Organisation invite (to invitee) ─────────────────────────────────────────

export async function sendOrgInviteEmail(
  recipientEmail: string,
  opts: { orgName: string; inviterName: string; role: string },
): Promise<void> {
  const { orgName, inviterName, role } = opts
  const roleLabel = role.replace('_', ' ')

  const body = `
    <h2 style="margin:0 0 4px;font-size:20px;color:#0f1729;">You've been invited to join ${orgName}</h2>
    <p style="margin:0 0 20px;font-size:14px;color:#9aa3b2;">${inviterName} has added you as a <strong>${roleLabel}</strong> on ProqrIQ.</p>
    <table cellpadding="0" cellspacing="0" style="margin-bottom:20px;width:100%;">
      ${metaRow('Organisation', orgName)}
      ${metaRow('Your role', roleLabel)}
      ${metaRow('Invited by', inviterName)}
    </table>
    <div style="padding:16px;background:#f0f4ff;border:1px solid #c7d2fe;border-radius:8px;margin-bottom:20px;">
      <p style="margin:0;font-size:13px;color:#1e2d4e;">
        <strong>Already have a ProqrIQ account?</strong> Sign in with this email address and you'll automatically be linked to the organisation.
        <br/><br/>
        <strong>New to ProqrIQ?</strong> Register with this email address to join.
      </p>
    </div>
    ${ctaButton('Accept Invitation →', `${APP_URL}/register`)}
  `
  await send(recipientEmail, `${inviterName} invited you to ${orgName} on ProqrIQ`, base('Organisation Invitation', body))
}

// ── Quote expiry reminder (to creator) ───────────────────────────────────────

export async function sendQuoteExpiryReminderEmail(
  recipientEmail: string,
  quote: { id: string; part_name?: string | null; expires_in_days: number },
): Promise<void> {
  const partName = quote.part_name ?? 'Unknown Part'
  const shortId = quote.id.slice(0, 8).toUpperCase()
  const urgent = quote.expires_in_days <= 3

  const body = `
    <h2 style="margin:0 0 4px;font-size:20px;color:#0f1729;">Your quotation expires ${urgent ? 'very soon' : `in ${quote.expires_in_days} days`}</h2>
    <p style="margin:0 0 20px;font-size:14px;color:#9aa3b2;">ProqrIQ quotations are valid for 30 days. This one is approaching its expiry.</p>
    ${statusBadge(urgent ? `Expires in ${quote.expires_in_days} day${quote.expires_in_days !== 1 ? 's' : ''}` : `${quote.expires_in_days} days remaining`, urgent ? '#dc2626' : '#d97706')}
    <table cellpadding="0" cellspacing="0" style="margin-top:20px;width:100%;">
      ${metaRow('Quote ID', shortId)}
      ${metaRow('Part', partName)}
      ${metaRow('Expires in', `${quote.expires_in_days} day${quote.expires_in_days !== 1 ? 's' : ''}`)}
    </table>
    <p style="margin-top:16px;font-size:13px;color:#4a5568;">
      If this quotation is still active, consider refreshing or submitting it before expiry.
      Expired quotes can still be viewed but should be treated as indicative only.
    </p>
    ${ctaButton('View Quotation →', quoteLink(quote.id))}
  `
  await send(recipientEmail, `[ProqrIQ] Quotation ${shortId} expires in ${quote.expires_in_days} day${quote.expires_in_days !== 1 ? 's' : ''}`, base('Quotation Expiry Reminder', body))
}

// ── Batch failed (to submitter) ───────────────────────────────────────────────

export async function sendBatchFailedEmail(
  recipientEmail: string,
  batch: { id: string; name?: string | null },
  reason: string,
): Promise<void> {
  const name = batch.name ?? batch.id.slice(0, 8).toUpperCase()

  const body = `
    <h2 style="margin:0 0 4px;font-size:20px;color:#0f1729;">Batch Processing Failed</h2>
    <p style="margin:0 0 20px;font-size:14px;color:#9aa3b2;">Your batch "<strong>${name}</strong>" encountered a fatal error and could not complete.</p>
    ${statusBadge('Failed', '#dc2626')}
    <div style="margin-top:20px;padding:16px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;">
      <p style="margin:0 0 4px;font-size:11px;font-weight:700;color:#9aa3b2;text-transform:uppercase;letter-spacing:.05em;">Error</p>
      <p style="margin:0;font-size:13px;color:#0f1729;font-family:monospace;">${reason}</p>
    </div>
    ${ctaButton('View Batch →', `${APP_URL}/bulk/${batch.id}`)}
  `
  await send(recipientEmail, `[ProqrIQ] Batch "${name}" failed`, base('Batch Failed', body))
}

// ── Weekly digest (to admins/managers every Monday 07:00 UTC) ─────────────────

export interface WeeklyDigestData {
  pendingApprovals: number
  erroredBatches:   number
  expiringQuotes:   number
  newQuotesThisWeek: number
  totalCostEur:     number
  topItems: Array<{ part_name: string; cost_eur: number }>
}

export async function sendWeeklyDigestEmail(
  recipientEmail: string,
  data: WeeklyDigestData,
): Promise<void> {
  const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  const alertRow = (count: number, label: string, href: string, color: string) =>
    count > 0
      ? `<tr>
          <td style="padding:10px 0;border-bottom:1px solid #e5e8ef;">
            <span style="display:inline-block;min-width:32px;text-align:center;padding:2px 8px;background:${color};color:white;border-radius:9999px;font-size:12px;font-weight:700;">${count}</span>
            &nbsp;<a href="${APP_URL}${href}" style="color:#1e2d4e;font-size:14px;text-decoration:none;">${label}</a>
          </td>
        </tr>`
      : ''

  const topItemsHtml = data.topItems.length
    ? `<h3 style="margin:24px 0 8px;font-size:14px;color:#0f1729;">Top quotes this week</h3>
       <table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;">
         ${data.topItems.map(i => `<tr>
           <td style="padding:7px 0;border-bottom:1px solid #e5e8ef;font-size:13px;color:#4a5568;">${i.part_name}</td>
           <td style="padding:7px 0;border-bottom:1px solid #e5e8ef;font-size:13px;color:#0f1729;font-family:monospace;text-align:right;">€${fmt(i.cost_eur)}</td>
         </tr>`).join('')}
       </table>`
    : ''

  const body = `
    <h2 style="margin:0 0 4px;font-size:20px;color:#0f1729;">Your weekly ProqrIQ summary</h2>
    <p style="margin:0 0 20px;font-size:14px;color:#9aa3b2;">Here's what needs your attention this week.</p>

    <table cellpadding="0" cellspacing="0" style="width:100%;margin-bottom:4px;">
      ${alertRow(data.pendingApprovals, `quote${data.pendingApprovals !== 1 ? 's' : ''} pending CEO approval`, '/quotes', '#d97706')}
      ${alertRow(data.erroredBatches,   `batch${data.erroredBatches !== 1 ? 'es' : ''} with errors`, '/bulk', '#dc2626')}
      ${alertRow(data.expiringQuotes,   `quote${data.expiringQuotes !== 1 ? 's' : ''} expiring in 7 days`, '/quotes', '#7c3aed')}
    </table>

    <table cellpadding="0" cellspacing="0" style="width:100%;margin-top:20px;">
      ${metaRow('New quotes this week', String(data.newQuotesThisWeek))}
      ${metaRow('Total costed value', `€${fmt(data.totalCostEur)}`)}
    </table>

    ${topItemsHtml}

    ${ctaButton('Go to Dashboard →', `${APP_URL}/dashboard`)}
  `
  await send(recipientEmail, '[ProqrIQ] Your weekly summary', base('Weekly Summary', body))
}
