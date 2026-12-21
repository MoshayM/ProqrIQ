import { useQuery } from '@tanstack/react-query'
import { ShieldCheck, AlertTriangle, Activity, Clock, User, Globe } from 'lucide-react'
import { api } from '../../lib/api'
import { Card, CardContent, CardHeader } from '../../components/ui/card'
import { Badge } from '../../components/ui/badge'

// ─── Types ────────────────────────────────────────────────────────────────────

interface ShieldStats {
  total_violations: number
  by_type: Record<string, number>
  by_severity: Record<string, number>
  last_24h: number
}

interface ShieldViolation {
  id: string
  timestamp: string
  user_id: string | null
  ip: string
  violation_type: string
  details: string
  severity: 'low' | 'medium' | 'high'
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const SEVERITY_STYLES: Record<string, string> = {
  high:   'bg-red-100 text-red-800 border-red-200',
  medium: 'bg-amber-100 text-amber-800 border-amber-200',
  low:    'bg-gray-100 text-gray-700 border-gray-200',
}

const TYPE_LABELS: Record<string, string> = {
  suspicious_ua:   'Suspicious User-Agent',
  bulk_extraction: 'Bulk Data Extraction',
  rapid_export:    'Rapid Export',
  ai_scraping:     'AI Endpoint Scraping',
  rate_abuse:      'Rate Abuse',
}

function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diffMs / 60_000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

// ─── Stat card ────────────────────────────────────────────────────────────────

function StatCard({ label, value, icon: Icon, color }: {
  label: string
  value: number | string
  icon: React.ComponentType<{ className?: string }>
  color: string
}) {
  return (
    <Card>
      <CardContent className="pt-5 pb-4">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">{label}</p>
            <p className={`text-3xl font-bold mt-1 ${color}`}>{value}</p>
          </div>
          <div className={`p-2 rounded-lg bg-opacity-10 ${color.replace('text-', 'bg-').replace('-700', '-100')}`}>
            <Icon className={`w-5 h-5 ${color}`} />
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

// ─── Violations table ─────────────────────────────────────────────────────────

function ViolationsTable({ violations }: { violations: ShieldViolation[] }) {
  if (violations.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-gray-400">
        <ShieldCheck className="w-12 h-12 mb-3 text-green-400" />
        <p className="font-medium text-gray-600">No violations detected</p>
        <p className="text-sm mt-1">The shield is active and all systems are clean.</p>
      </div>
    )
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-gray-200 bg-gray-50">
            <th className="text-left px-4 py-2.5 font-medium text-gray-600">Time</th>
            <th className="text-left px-4 py-2.5 font-medium text-gray-600">Type</th>
            <th className="text-left px-4 py-2.5 font-medium text-gray-600">Severity</th>
            <th className="text-left px-4 py-2.5 font-medium text-gray-600">User / IP</th>
            <th className="text-left px-4 py-2.5 font-medium text-gray-600">Details</th>
          </tr>
        </thead>
        <tbody>
          {violations.map(v => (
            <tr key={v.id} className="border-t border-gray-100 hover:bg-gray-50/50">
              <td className="px-4 py-2.5 text-gray-500 whitespace-nowrap">
                <div className="flex items-center gap-1.5">
                  <Clock className="w-3 h-3 flex-shrink-0" />
                  {timeAgo(v.timestamp)}
                </div>
              </td>
              <td className="px-4 py-2.5 font-medium text-gray-800">
                {TYPE_LABELS[v.violation_type] ?? v.violation_type}
              </td>
              <td className="px-4 py-2.5">
                <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${SEVERITY_STYLES[v.severity] ?? SEVERITY_STYLES.low}`}>
                  {v.severity}
                </span>
              </td>
              <td className="px-4 py-2.5 text-gray-600">
                <div className="flex flex-col gap-0.5">
                  {v.user_id && (
                    <span className="flex items-center gap-1 text-xs">
                      <User className="w-3 h-3" />
                      {v.user_id.slice(0, 8)}…
                    </span>
                  )}
                  <span className="flex items-center gap-1 text-xs text-gray-400">
                    <Globe className="w-3 h-3" />
                    {v.ip}
                  </span>
                </div>
              </td>
              <td className="px-4 py-2.5 text-gray-500 text-xs max-w-xs truncate" title={v.details}>
                {v.details}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function AdminShield() {
  const { data: stats, isLoading: statsLoading } = useQuery<ShieldStats>({
    queryKey: ['shield', 'stats'],
    queryFn:  () => api.shield.stats(),
    refetchInterval: 30_000,
    staleTime: 15_000,
  })

  const { data: violations = [], isLoading: violationsLoading } = useQuery<ShieldViolation[]>({
    queryKey: ['shield', 'violations'],
    queryFn:  () => api.shield.violations(100),
    refetchInterval: 30_000,
    staleTime: 15_000,
  })

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">

      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="p-2 rounded-xl bg-indigo-50">
          <ShieldCheck className="w-6 h-6 text-indigo-600" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-gray-900">App Shield</h1>
          <p className="text-sm text-gray-500">Anomaly detection, rate limiting, and PDF fingerprinting</p>
        </div>
        <Badge className="ml-auto bg-green-100 text-green-800 border-green-200">Active</Badge>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {statsLoading ? (
          Array.from({ length: 4 }).map((_, i) => (
            <Card key={i}>
              <CardContent className="pt-5 pb-4">
                <div className="animate-pulse space-y-2">
                  <div className="h-3 bg-gray-200 rounded w-24" />
                  <div className="h-8 bg-gray-200 rounded w-12" />
                </div>
              </CardContent>
            </Card>
          ))
        ) : stats ? (
          <>
            <StatCard label="Total violations" value={stats.total_violations} icon={AlertTriangle} color="text-red-700" />
            <StatCard label="Last 24 hours" value={stats.last_24h} icon={Activity} color="text-amber-700" />
            <StatCard label="High severity" value={stats.by_severity?.high ?? 0} icon={AlertTriangle} color="text-red-600" />
            <StatCard label="Suspicious UAs" value={stats.by_type?.suspicious_ua ?? 0} icon={Globe} color="text-indigo-700" />
          </>
        ) : null}
      </div>

      {/* Protection modules status */}
      <Card>
        <CardHeader>
          <h2 className="font-semibold text-gray-900">Protection Modules</h2>
        </CardHeader>
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
                <th className="text-left px-4 py-2.5 font-medium text-gray-600">Module</th>
                <th className="text-left px-4 py-2.5 font-medium text-gray-600">Description</th>
                <th className="px-4 py-2.5 font-medium text-gray-600">Status</th>
                <th className="text-right px-4 py-2.5 font-medium text-gray-600">Threshold</th>
              </tr>
            </thead>
            <tbody>
              {[
                { name: 'Tiered Rate Limiting', desc: 'AI: 20/15m · Exports: 15/15m · Bulk: 10/15m · Auth: 10/15m', status: 'Active', threshold: 'Per-IP' },
                { name: 'Anomaly Detection', desc: 'Sliding-window in-memory detection for suspicious access patterns', status: 'Active', threshold: '15 min window' },
                { name: 'Suspicious UA Detection', desc: 'Flags headless browsers, scrapers, and programmatic clients', status: 'Log only', threshold: 'UA pattern match' },
                { name: 'Bulk Extraction Guard', desc: 'Tracks resource fetches per user; triggers above 60/15m', status: 'Active', threshold: '60 hits/15m' },
                { name: 'Rapid Export Guard', desc: 'Blocks excessive PDF/Excel exports per user', status: 'Block', threshold: '20 exports/15m' },
                { name: 'AI Scraping Detection', desc: 'Logs users making >60 AI calls in 15 minutes', status: 'Log only', threshold: '60 calls/15m' },
                { name: 'PDF Fingerprinting', desc: 'Embeds report ID, user email, timestamp in every exported PDF', status: 'Active', threshold: 'All exports' },
                { name: 'PDF Watermark', desc: 'Diagonal "VERIFY BEFORE USE" watermark for free-tier PDFs', status: 'Active', threshold: 'Free plan only' },
              ].map(m => (
                <tr key={m.name} className="border-t border-gray-100 hover:bg-gray-50/50">
                  <td className="px-4 py-2.5 font-medium text-gray-800">{m.name}</td>
                  <td className="px-4 py-2.5 text-gray-500 text-xs">{m.desc}</td>
                  <td className="px-4 py-2.5 text-center">
                    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold border ${
                      m.status === 'Active' || m.status === 'Block'
                        ? 'bg-green-100 text-green-800 border-green-200'
                        : 'bg-amber-100 text-amber-700 border-amber-200'
                    }`}>{m.status}</span>
                  </td>
                  <td className="px-4 py-2.5 text-right text-xs text-gray-500 font-mono">{m.threshold}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Violations feed */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-gray-900">Recent Violations</h2>
            <span className="text-xs text-gray-400">Auto-refreshes every 30s</span>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {violationsLoading ? (
            <div className="flex items-center justify-center py-12">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-indigo-600" />
            </div>
          ) : (
            <ViolationsTable violations={violations} />
          )}
        </CardContent>
      </Card>

      {/* IP guide */}
      <Card>
        <CardHeader>
          <h2 className="font-semibold text-gray-900">IP Investigation Guide</h2>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 text-sm text-gray-600">
            <li><span className="font-medium text-gray-800">High-frequency IP:</span> Block via Vercel Firewall Rules → Project → Security → Firewall.</li>
            <li><span className="font-medium text-gray-800">Suspicious UA pattern:</span> Add to <code className="bg-gray-100 px-1 rounded text-xs">SCRAPER_UA_PATTERNS</code> in <code className="bg-gray-100 px-1 rounded text-xs">server/src/middleware/shield.ts</code>.</li>
            <li><span className="font-medium text-gray-800">Persistent bulk extraction:</span> Revoke user's JWT (rotate <code className="bg-gray-100 px-1 rounded text-xs">JWT_SECRET</code>) or update their role to <code className="bg-gray-100 px-1 rounded text-xs">suspended</code>.</li>
            <li><span className="font-medium text-gray-800">PDF leaked externally:</span> Match watermark Report ID against the violations log to identify the exporting user.</li>
          </ul>
        </CardContent>
      </Card>

    </div>
  )
}
