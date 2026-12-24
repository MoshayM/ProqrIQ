import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { formatCost, formatDate } from '../lib/utils'

// ─── PDF fingerprinting helpers ───────────────────────────────────────────────

function buildReportId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
}

interface UserInfo { email?: string; id?: string; plan?: string }

function applyFingerprint(doc: jsPDF, reportId: string, userInfo?: UserInfo): void {
  doc.setProperties({
    title:    `ProqrIQ Cost Engineering Report — ${reportId}`,
    subject:  'AI-Assisted Cost Estimate',
    author:   userInfo?.email ? `ProqrIQ / ${userInfo.email}` : 'ProqrIQ',
    keywords: `proqriq,cost-engineering,${reportId}`,
    creator:  'ProqrIQ Platform — proqriq.vercel.app',
  })
}

function addPageFooters(doc: jsPDF, reportId: string, userInfo?: UserInfo): void {
  const totalPages = (doc as any).internal.getNumberOfPages()
  const pageHeight = doc.internal.pageSize.getHeight()
  const pageWidth  = doc.internal.pageSize.getWidth()
  const stamp      = `Report: ${reportId}${userInfo?.email ? ` | ${userInfo.email}` : ''} | ${new Date().toISOString().slice(0, 10)}`

  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p)
    doc.setFontSize(7)
    doc.setTextColor(180, 180, 180)
    doc.text(stamp, pageWidth / 2, pageHeight - 4, { align: 'center' })
  }
}

function addWatermark(doc: jsPDF, text: string): void {
  const totalPages = (doc as any).internal.getNumberOfPages()
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p)
    // Save graphics state, rotate, draw faint diagonal text, restore
    const w = doc.internal.pageSize.getWidth()
    const h = doc.internal.pageSize.getHeight()
    doc.saveGraphicsState()
    doc.setTextColor(220, 220, 220)
    doc.setFontSize(28)
    doc.setFont('helvetica', 'bold')
    // jsPDF text rotation via options
    const cx = w / 2
    const cy = h / 2
    doc.text(text, cx, cy, { align: 'center', angle: 45 })
    doc.restoreGraphicsState()
    doc.setTextColor(0, 0, 0) // reset
  }
}

type PdfCostingOverrides = {
  mat_edits?: Array<{ quantity_kg: number; scrap_pct: number; price_per_kg_eur: number; scrap_recovery_eur_kg: number }>
  step_edits?: Array<{ machine_rate_eur_hr: number; labour_rate_eur_hr: number; cycle_time_min: number; setup_time_min: number; tooling_cost_eur: number }>
  oh_edit?: { overhead_pct: number; burden_pct: number; qc_pct: number }
  margin_pct?: number
  final_total_eur?: number
  final_price_eur?: number
} | null | undefined

export function exportQuoteToPDF(
  quote: any,
  part: any,
  costLines: any[],
  cycleTimeSteps: any[],
  materialBreakdowns: any[],
  userInfo?: UserInfo,
  overrides?: PdfCostingOverrides,
) {
  const effectiveDirectTotal = overrides?.final_total_eur ?? quote.overall_cost_eur ?? 0
  const effectiveMarginPct   = overrides?.margin_pct ?? 16
  const effectiveFinalPrice  = overrides?.final_price_eur ?? (effectiveDirectTotal * (1 + effectiveMarginPct / 100))
  const isAdjusted           = !!(overrides?.final_total_eur)

  const reportId = buildReportId('QT')
  const doc = new jsPDF()
  applyFingerprint(doc, reportId, userInfo)

  // ─── Page 1: Header (navy banner) ────────────────────────────────────────
  doc.setFillColor(30, 45, 78) // navy #1e2d4e
  doc.rect(0, 0, 210, 30, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(18)
  doc.setFont('helvetica', 'bold')
  doc.text('ProqrIQ', 14, 14)
  doc.setFontSize(10)
  doc.setFont('helvetica', 'normal')
  doc.text('Cost Engineering Report', 14, 22)
  doc.text(`Generated: ${formatDate(new Date().toISOString())}`, 120, 14)
  doc.text('Valid for 30 days', 120, 22)

  // ─── Summary block ───────────────────────────────────────────────────────
  doc.setTextColor(0, 0, 0)
  doc.setFontSize(12)
  doc.setFont('helvetica', 'bold')
  doc.text('Part Details', 14, 40)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text(`Part Name:`, 14, 48)
  doc.text(part?.part_name ?? 'N/A', 55, 48)
  doc.text(`Part Number:`, 14, 55)
  doc.text(part?.part_number ?? '—', 55, 55)
  doc.text(`Material:`, 14, 62)
  doc.text(part?.material_grade ?? '—', 55, 62)
  doc.text(`Process:`, 14, 69)
  doc.text(part?.manufacturing_process ?? '—', 55, 69)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.text('Pricing Summary', 120, 40)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text(`Confidence Score:`, 120, 48)
  doc.text(`${quote.confidence_score?.toFixed(1) ?? '—'}%`, 170, 48)
  doc.text(isAdjusted ? `Direct Cost (adj.):` : `Overall Cost:`, 120, 55)
  doc.text(formatCost(effectiveDirectTotal), 170, 55)
  doc.text(isAdjusted ? `Margin:` : `One-Time Cost:`, 120, 62)
  doc.text(isAdjusted ? `${effectiveMarginPct}%` : formatCost(quote.one_time_cost_eur), 170, 62)
  doc.text(isAdjusted ? `Final Price (adj.):` : `Final Price:`, 120, 69)
  doc.setFont('helvetica', 'bold')
  doc.text(formatCost(effectiveFinalPrice), 170, 69)

  // Divider
  doc.setDrawColor(200, 200, 200)
  doc.line(14, 74, 196, 74)

  // ─── Cost Breakdown Table ─────────────────────────────────────────────────
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(0, 0, 0)
  doc.text('Cost Breakdown', 14, 82)

  autoTable(doc, {
    startY: 86,
    head: [['Category', 'Item', 'Cost (EUR)', 'Source Tier']],
    body: costLines.map((l) => [
      l.category ?? '—',
      l.sub_item ?? l.label ?? '—',
      formatCost(l.cost_eur ?? l.value_eur),
      l.source_tier ? `T${l.source_tier}` : '—',
    ]),
    headStyles: {
      fillColor: [30, 45, 78],
      textColor: 255,
      fontStyle: 'bold',
      fontSize: 9,
    },
    bodyStyles: { fontSize: 9 },
    alternateRowStyles: { fillColor: [248, 249, 250] },
    foot: [['', isAdjusted ? 'TOTAL (Adjusted)' : 'TOTAL', formatCost(effectiveDirectTotal), '']],
    footStyles: {
      fillColor: [232, 92, 26],
      textColor: 255,
      fontStyle: 'bold',
      fontSize: 9,
    },
    margin: { left: 14, right: 14 },
  })

  // ─── Material Breakdown Table ─────────────────────────────────────────────
  if (materialBreakdowns.length > 0) {
    const afterCostTable = (doc as any).lastAutoTable.finalY + 10

    // Add a new page if not enough space
    const remainingSpace = doc.internal.pageSize.getHeight() - afterCostTable
    if (remainingSpace < 50) {
      doc.addPage()
      // Reprint navy header on new page
      doc.setFillColor(30, 45, 78)
      doc.rect(0, 0, 210, 12, 'F')
      doc.setTextColor(255, 255, 255)
      doc.setFontSize(8)
      doc.text('ProqrIQ — Cost Engineering Report (continued)', 14, 8)
      doc.setTextColor(0, 0, 0)
    }

    const matStartY =
      remainingSpace < 50 ? 20 : (doc as any).lastAutoTable.finalY + 10

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11)
    doc.setTextColor(0, 0, 0)
    doc.text('Material Breakdown', 14, matStartY)

    autoTable(doc, {
      startY: matStartY + 4,
      head: [['Material', 'Grade', 'Weight (kg)', 'Price/kg (EUR)', 'Cost/Part (EUR)']],
      body: materialBreakdowns.map((m) => [
        m.material_name ?? '—',
        m.grade ?? m.material_grade ?? '—',
        m.weight_per_part_kg != null
          ? m.weight_per_part_kg.toFixed(3)
          : m.quantity_kg != null
            ? m.quantity_kg.toFixed(3)
            : '—',
        formatCost(m.price_per_kg_eur),
        formatCost(m.final_cost_per_part_eur ?? m.total_cost_eur),
      ]),
      headStyles: {
        fillColor: [30, 45, 78],
        textColor: 255,
        fontStyle: 'bold',
        fontSize: 9,
      },
      bodyStyles: { fontSize: 9 },
      alternateRowStyles: { fillColor: [248, 249, 250] },
      margin: { left: 14, right: 14 },
    })
  }

  // ─── Cycle Time Steps Table ───────────────────────────────────────────────
  if (cycleTimeSteps.length > 0) {
    const remainingSpace =
      doc.internal.pageSize.getHeight() - (doc as any).lastAutoTable.finalY

    if (remainingSpace < 50) {
      doc.addPage()
      doc.setFillColor(30, 45, 78)
      doc.rect(0, 0, 210, 12, 'F')
      doc.setTextColor(255, 255, 255)
      doc.setFontSize(8)
      doc.text('ProqrIQ — Cost Engineering Report (continued)', 14, 8)
      doc.setTextColor(0, 0, 0)
    }

    const ctStartY =
      remainingSpace < 50 ? 20 : (doc as any).lastAutoTable.finalY + 10

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11)
    doc.setTextColor(0, 0, 0)
    doc.text('Cycle Time Steps', 14, ctStartY)

    autoTable(doc, {
      startY: ctStartY + 4,
      head: [['#', 'Process', 'Machine', 'Cycle (s)', 'Setup (min)', 'Labour (EUR)', 'Machine (EUR)']],
      body: cycleTimeSteps.map((s) => [
        s.step_number ?? '—',
        s.process_name ?? '—',
        s.machine_model ?? '—',
        s.cycle_time_sec != null ? s.cycle_time_sec.toFixed(1) : '—',
        s.setup_time_min != null ? s.setup_time_min.toFixed(1) : '—',
        formatCost(s.labour_cost_eur),
        formatCost(s.machine_cost_eur),
      ]),
      headStyles: {
        fillColor: [30, 45, 78],
        textColor: 255,
        fontStyle: 'bold',
        fontSize: 8,
      },
      bodyStyles: { fontSize: 8 },
      alternateRowStyles: { fillColor: [248, 249, 250] },
      margin: { left: 14, right: 14 },
    })
  }

  // ─── Override-Adjusted Cost Detail ───────────────────────────────────────
  if (isAdjusted && overrides) {
    doc.addPage()
    doc.setFillColor(30, 45, 78)
    doc.rect(0, 0, 210, 12, 'F')
    doc.setTextColor(255, 255, 255)
    doc.setFontSize(8)
    doc.text('ProqrIQ — Cost Engineering Report (continued)', 14, 8)
    doc.setTextColor(0, 0, 0)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(13)
    doc.text('Adjusted Cost Detail', 14, 24)
    doc.setFontSize(9)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(100, 100, 100)
    doc.text('Values reflect user-confirmed overrides from Cost Calculation Detail', 14, 31)
    doc.setTextColor(0, 0, 0)

    let detailY = 36

    // Material section
    if (overrides.mat_edits?.length) {
      const matRows = overrides.mat_edits.map((m, i) => {
        const name       = materialBreakdowns[i]?.material_name ?? `Material ${i + 1}`
        const grade      = materialBreakdowns[i]?.material_grade ?? ''
        const gross      = m.quantity_kg * (1 + m.scrap_pct / 100)
        const scrapWt    = gross - m.quantity_kg
        const purchase   = gross * m.price_per_kg_eur
        const credit     = scrapWt * m.scrap_recovery_eur_kg
        const net        = purchase - credit
        return [
          `${name}${grade ? ` (${grade})` : ''}`,
          `${m.quantity_kg.toFixed(3)} kg`,
          `${m.scrap_pct}%`,
          formatCost(m.price_per_kg_eur),
          m.scrap_recovery_eur_kg > 0 ? `−${formatCost(credit)}` : '—',
          formatCost(net),
        ]
      })
      const matTotal = overrides.mat_edits.reduce((s, m) => {
        const gross = m.quantity_kg * (1 + m.scrap_pct / 100)
        const scrapWt = gross - m.quantity_kg
        return s + gross * m.price_per_kg_eur - scrapWt * m.scrap_recovery_eur_kg
      }, 0)
      autoTable(doc, {
        startY: detailY,
        head: [['Material', 'Net Wt', 'Scrap %', 'Rate €/kg', 'Scrap Credit', 'Net Cost']],
        body: matRows,
        foot: [['', '', '', 'Material Total', '', formatCost(matTotal)]],
        headStyles: { fillColor: [30, 45, 78], textColor: 255, fontStyle: 'bold', fontSize: 8 },
        footStyles: { fillColor: [232, 92, 26], textColor: 255, fontStyle: 'bold', fontSize: 8 },
        bodyStyles: { fontSize: 8 },
        alternateRowStyles: { fillColor: [248, 249, 250] },
        margin: { left: 14, right: 14 },
      })
      detailY = (doc as any).lastAutoTable.finalY + 8
    }

    // Manufacturing section
    if (overrides.step_edits?.length) {
      const remaining = doc.internal.pageSize.getHeight() - detailY
      if (remaining < 50) { doc.addPage(); detailY = 20 }
      const mfgRows = overrides.step_edits.map((s, i) => {
        const name    = cycleTimeSteps[i]?.process_name ?? `Step ${i + 1}`
        const ctHr    = s.cycle_time_min / 60
        const mach    = s.machine_rate_eur_hr * ctHr
        const lab     = s.labour_rate_eur_hr  * ctHr
        const total   = mach + lab + s.tooling_cost_eur
        return [
          name,
          `${s.cycle_time_min.toFixed(1)} min`,
          `€${s.machine_rate_eur_hr.toFixed(0)}/hr`,
          `€${s.labour_rate_eur_hr.toFixed(0)}/hr`,
          s.tooling_cost_eur > 0 ? formatCost(s.tooling_cost_eur) : '—',
          formatCost(total),
        ]
      })
      const mfgTotal = overrides.step_edits.reduce((s, e) => {
        const ctHr = e.cycle_time_min / 60
        return s + (e.machine_rate_eur_hr + e.labour_rate_eur_hr) * ctHr + e.tooling_cost_eur
      }, 0)
      autoTable(doc, {
        startY: detailY,
        head: [['Process', 'Cycle Time', 'Machine Rate', 'Labour Rate', 'Tooling', 'Step Total']],
        body: mfgRows,
        foot: [['', '', '', '', 'Mfg Total', formatCost(mfgTotal)]],
        headStyles: { fillColor: [30, 45, 78], textColor: 255, fontStyle: 'bold', fontSize: 8 },
        footStyles: { fillColor: [232, 92, 26], textColor: 255, fontStyle: 'bold', fontSize: 8 },
        bodyStyles: { fontSize: 8 },
        alternateRowStyles: { fillColor: [248, 249, 250] },
        margin: { left: 14, right: 14 },
      })
      detailY = (doc as any).lastAutoTable.finalY + 8
    }

    // Overhead + Cost Summary section
    {
      const remaining = doc.internal.pageSize.getHeight() - detailY
      if (remaining < 60) { doc.addPage(); detailY = 20 }

      const matTotal = overrides.mat_edits?.reduce((s, m) => {
        const gross = m.quantity_kg * (1 + m.scrap_pct / 100)
        const scrapWt = gross - m.quantity_kg
        return s + gross * m.price_per_kg_eur - scrapWt * m.scrap_recovery_eur_kg
      }, 0) ?? 0
      const mfgTotal = overrides.step_edits?.reduce((s, e) => {
        const ctHr = e.cycle_time_min / 60
        return s + (e.machine_rate_eur_hr + e.labour_rate_eur_hr) * ctHr + e.tooling_cost_eur
      }, 0) ?? 0
      const oh = overrides.oh_edit
      const ohBase   = mfgTotal
      const ohTotal  = oh ? ohBase * (oh.overhead_pct + oh.burden_pct + oh.qc_pct) / 100 : 0

      autoTable(doc, {
        startY: detailY,
        head: [['Cost Summary', 'Value']],
        body: [
          ['Material',      formatCost(matTotal)],
          ['Manufacturing', formatCost(mfgTotal)],
          ...(oh ? [
            [`  Factory overhead (${oh.overhead_pct}%)`, formatCost(ohBase * oh.overhead_pct / 100)],
            [`  Burden / facility (${oh.burden_pct}%)`,  formatCost(ohBase * oh.burden_pct   / 100)],
            [`  QC / inspection (${oh.qc_pct}%)`,        formatCost(ohBase * oh.qc_pct       / 100)],
          ] : []),
          ['Total overhead', formatCost(ohTotal)],
          ['Direct total',   formatCost(effectiveDirectTotal)],
          [`Margin (${effectiveMarginPct}%)`, formatCost(effectiveDirectTotal * effectiveMarginPct / 100)],
          ['Final Price',    formatCost(effectiveFinalPrice)],
        ],
        headStyles: { fillColor: [30, 45, 78], textColor: 255, fontStyle: 'bold', fontSize: 9 },
        bodyStyles: { fontSize: 9 },
        columnStyles: { 1: { halign: 'right', font: 'courier' } },
        willDrawCell: (data) => {
          const lbl = String(data.cell.raw ?? '')
          if (lbl === 'Direct total' || lbl === 'Final Price') {
            data.cell.styles.fontStyle = 'bold'
            data.cell.styles.fillColor = [240, 243, 250]
          }
          if (lbl === 'Final Price') {
            data.cell.styles.fillColor = [232, 92, 26]
            data.cell.styles.textColor = [255, 255, 255]
          }
        },
        alternateRowStyles: { fillColor: [248, 249, 250] },
        margin: { left: 14, right: 100 },
      })
    }
  }

  // ─── Footer on all pages (page numbers + fingerprint) ────────────────────
  const totalPages = (doc as any).internal.getNumberOfPages()
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i)
    doc.setFontSize(8)
    doc.setTextColor(150, 150, 150)
    doc.text(
      `Page ${i} of ${totalPages}`,
      doc.internal.pageSize.getWidth() / 2,
      doc.internal.pageSize.getHeight() - 8,
      { align: 'center' },
    )
    doc.text(
      'ProqrIQ — Confidential Cost Engineering Report',
      14,
      doc.internal.pageSize.getHeight() - 8,
    )
  }

  addPageFooters(doc, reportId, userInfo)

  if (userInfo?.plan === 'free' || !userInfo?.plan) {
    addWatermark(doc, 'AI ESTIMATE — VERIFY BEFORE USE')
  }

  // ─── Save ─────────────────────────────────────────────────────────────────
  const partNumber = part?.part_number ?? 'quote'
  const dateStamp = new Date().toISOString().slice(0, 10)
  doc.save(`ProqrIQ_${partNumber}_${dateStamp}.pdf`)
}

// ─── Per-part page renderer (shared with batch export) ────────────────────────

function renderPartPages(
  doc: jsPDF,
  quote: any,
  part: any,
  costLines: any[],
  cycleTimeSteps: any[],
  materialBreakdowns: any[],
  partIndex: number,
  totalParts: number,
) {
  // Mini header strip
  doc.setFillColor(30, 45, 78)
  doc.rect(0, 0, 210, 18, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(11)
  doc.setFont('helvetica', 'bold')
  doc.text('ProqrIQ', 14, 11)
  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.text('Cost Engineering Report', 50, 11)
  doc.text(`Part ${partIndex} of ${totalParts}`, 155, 11)

  // Part details + pricing summary
  doc.setTextColor(0, 0, 0)
  doc.setFontSize(12)
  doc.setFont('helvetica', 'bold')
  doc.text('Part Details', 14, 30)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text('Part Name:', 14, 38)
  doc.text(part?.part_name ?? quote?.part_name ?? 'N/A', 55, 38)
  doc.text('Part Number:', 14, 45)
  doc.text(part?.part_number ?? '—', 55, 45)
  doc.text('Material:', 14, 52)
  doc.text(part?.material_grade ?? '—', 55, 52)
  doc.text('Process:', 14, 59)
  doc.text(part?.manufacturing_process ?? '—', 55, 59)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.text('Pricing Summary', 120, 30)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text('Confidence Score:', 120, 38)
  doc.text(`${quote?.confidence_score?.toFixed(1) ?? '—'}%`, 175, 38)
  doc.text('Overall Cost:', 120, 45)
  doc.text(formatCost(quote?.overall_cost_eur), 175, 45)
  doc.text('One-Time Cost:', 120, 52)
  doc.text(formatCost(quote?.one_time_cost_eur), 175, 52)
  doc.text('Final Price:', 120, 59)
  doc.setFont('helvetica', 'bold')
  doc.text(formatCost(quote?.final_price_eur), 175, 59)

  doc.setDrawColor(200, 200, 200)
  doc.line(14, 64, 196, 64)

  // Cost Breakdown
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(0, 0, 0)
  doc.text('Cost Breakdown', 14, 72)

  autoTable(doc, {
    startY: 76,
    head: [['Category', 'Item', 'Cost (EUR)', 'Source Tier']],
    body: costLines.map(l => [
      l.category ?? '—',
      l.sub_item ?? l.label ?? '—',
      formatCost(l.cost_eur ?? l.value_eur),
      l.source_tier ? `T${l.source_tier}` : '—',
    ]),
    headStyles: { fillColor: [30, 45, 78], textColor: 255, fontStyle: 'bold', fontSize: 9 },
    bodyStyles: { fontSize: 9 },
    alternateRowStyles: { fillColor: [248, 249, 250] },
    foot: [['', 'TOTAL', formatCost(quote?.overall_cost_eur), '']],
    footStyles: { fillColor: [232, 92, 26], textColor: 255, fontStyle: 'bold', fontSize: 9 },
    margin: { left: 14, right: 14 },
  })

  // Material Breakdown
  if (materialBreakdowns.length > 0) {
    const afterCost = (doc as any).lastAutoTable.finalY + 10
    const remaining = doc.internal.pageSize.getHeight() - afterCost
    if (remaining < 50) { doc.addPage() }
    const matY = remaining < 50 ? 20 : afterCost
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11)
    doc.setTextColor(0, 0, 0)
    doc.text('Material Breakdown', 14, matY)
    autoTable(doc, {
      startY: matY + 4,
      head: [['Material', 'Grade', 'Weight (kg)', 'Price/kg (EUR)', 'Cost/Part (EUR)']],
      body: materialBreakdowns.map(m => [
        m.material_name ?? '—', m.grade ?? m.material_grade ?? '—',
        (m.weight_per_part_kg ?? m.quantity_kg)?.toFixed(3) ?? '—',
        formatCost(m.price_per_kg_eur),
        formatCost(m.final_cost_per_part_eur ?? m.total_cost_eur),
      ]),
      headStyles: { fillColor: [30, 45, 78], textColor: 255, fontStyle: 'bold', fontSize: 9 },
      bodyStyles: { fontSize: 9 },
      alternateRowStyles: { fillColor: [248, 249, 250] },
      margin: { left: 14, right: 14 },
    })
  }

  // Cycle Time
  if (cycleTimeSteps.length > 0) {
    const remaining = doc.internal.pageSize.getHeight() - (doc as any).lastAutoTable.finalY
    if (remaining < 50) { doc.addPage() }
    const ctY = remaining < 50 ? 20 : (doc as any).lastAutoTable.finalY + 10
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11)
    doc.setTextColor(0, 0, 0)
    doc.text('Cycle Time Steps', 14, ctY)
    autoTable(doc, {
      startY: ctY + 4,
      head: [['#', 'Process', 'Machine', 'Cycle (s)', 'Setup (min)', 'Labour (EUR)', 'Machine (EUR)']],
      body: cycleTimeSteps.map(s => [
        s.step_number ?? '—', s.process_name ?? '—', s.machine_model ?? '—',
        s.cycle_time_sec?.toFixed(1) ?? '—', s.setup_time_min?.toFixed(1) ?? '—',
        formatCost(s.labour_cost_eur), formatCost(s.machine_cost_eur),
      ]),
      headStyles: { fillColor: [30, 45, 78], textColor: 255, fontStyle: 'bold', fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      alternateRowStyles: { fillColor: [248, 249, 250] },
      margin: { left: 14, right: 14 },
    })
  }

}

// ─── Batch PDF export ─────────────────────────────────────────────────────────

export function exportBatchToPDF(
  batchId: string,
  batchCreatedAt: string,
  completedAt: string | null,
  items: Array<{
    partName: string
    quote: any
    part: any
    costLines: any[]
    cycleTimeSteps: any[]
    materialBreakdowns: any[]
  }>,
  userInfo?: UserInfo,
) {
  const doc = new jsPDF()
  applyFingerprint(doc, batchId, userInfo)
  const dateStamp = new Date().toISOString().slice(0, 10)
  const totalCost = items.reduce((s, r) => s + (r.quote?.overall_cost_eur ?? 0), 0)
  const avgConf = items.length > 0
    ? items.reduce((s, r) => s + (r.quote?.confidence_score ?? 0), 0) / items.length
    : 0

  // ─── Cover page ───────────────────────────────────────────────────────────
  doc.setFillColor(30, 45, 78)
  doc.rect(0, 0, 210, 55, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(22)
  doc.setFont('helvetica', 'bold')
  doc.text('ProqrIQ', 14, 22)
  doc.setFontSize(13)
  doc.setFont('helvetica', 'normal')
  doc.text('Bulk Costing Report', 14, 35)
  doc.setFontSize(9)
  doc.text(`Generated: ${formatDate(new Date().toISOString())}`, 14, 47)
  doc.text('Valid for 30 days', 120, 47)

  doc.setTextColor(0, 0, 0)
  doc.setFontSize(12)
  doc.setFont('helvetica', 'bold')
  doc.text('Batch Summary', 14, 72)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text(`Batch ID:`,    14, 82); doc.text(batchId.slice(0, 8).toUpperCase(), 60, 82)
  doc.text(`Parts:`,       14, 89); doc.text(String(items.length), 60, 89)
  doc.text(`Created:`,     14, 96); doc.text(formatDate(batchCreatedAt), 60, 96)
  if (completedAt) {
    doc.text(`Completed:`, 14, 103); doc.text(formatDate(completedAt), 60, 103)
  }
  doc.text(`Total Cost:`,  120, 82); doc.setFont('helvetica', 'bold'); doc.text(formatCost(totalCost), 165, 82); doc.setFont('helvetica', 'normal')
  doc.text(`Avg Confidence:`, 120, 89); doc.text(`${avgConf.toFixed(1)}%`, 165, 89)

  // ─── Parts overview table ─────────────────────────────────────────────────
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(0, 0, 0)
  doc.text('Parts Overview', 14, completedAt ? 118 : 111)

  autoTable(doc, {
    startY: completedAt ? 122 : 115,
    head: [['#', 'Part Name', 'Process', 'Material', 'Conf.', 'Cost/Part (EUR)', 'Final Price (EUR)']],
    body: items.map((r, i) => [
      String(i + 1),
      r.partName,
      r.part?.manufacturing_process ?? '—',
      r.part?.material_grade ?? '—',
      r.quote?.confidence_score ? `${r.quote.confidence_score.toFixed(1)}%` : '—',
      formatCost(r.quote?.overall_cost_eur),
      formatCost(r.quote?.final_price_eur),
    ]),
    headStyles: { fillColor: [30, 45, 78], textColor: 255, fontStyle: 'bold', fontSize: 9 },
    bodyStyles: { fontSize: 9 },
    alternateRowStyles: { fillColor: [248, 249, 250] },
    foot: [['', '', '', '', '', formatCost(totalCost), '']],
    footStyles: { fillColor: [232, 92, 26], textColor: 255, fontStyle: 'bold', fontSize: 9 },
    margin: { left: 14, right: 14 },
    columnStyles: { 1: { cellWidth: 45 } },
  })

  // ─── Per-part detail pages ────────────────────────────────────────────────
  items.forEach((r, i) => {
    doc.addPage()
    renderPartPages(doc, r.quote, r.part, r.costLines, r.cycleTimeSteps, r.materialBreakdowns, i + 1, items.length)
  })

  addPageFooters(doc, batchId, userInfo)

  if (userInfo?.plan === 'free' || !userInfo?.plan) {
    addWatermark(doc, 'AI ESTIMATE — VERIFY BEFORE USE')
  }

  doc.save(`ProqrIQ_Batch_${batchId.slice(0, 8).toUpperCase()}_${dateStamp}.pdf`)
}

// ─── Assembly PDF export ───────────────────────────────────────────────────────

interface AssemblyComponent {
  id: string
  component_type: string
  quantity: number
  notes: string | null
  child_quotation: { id: string; status: string; confidence_score: number | null; cost_eur: number | null; part: { name: string; part_number: string | null } } | null
  child_part: { id: string; name: string; part_number: string | null } | null
}

interface AssemblyRollup {
  total_cost_eur: number
  component_costs: Array<{ part_name: string; cost_eur: number; quantity: number; subtotal_eur: number }>
  assembly_ops_cost_eur: number
  confidence_min: number
  confidence_avg: number
}

interface AssemblyCostLine {
  id: string; category: string; label: string; value_eur: number; source_tier: number; notes: string | null
}

export function exportAssemblyToPDF(
  quotation: any,
  components: AssemblyComponent[],
  rollupData: AssemblyRollup | null,
  assemblyOps: AssemblyCostLine[],
  userInfo?: UserInfo,
): void {
  const doc = new jsPDF()
  const reportId = buildReportId('ASM')
  applyFingerprint(doc, reportId, userInfo)

  const dateStamp  = new Date().toISOString().slice(0, 10)
  const partName   = quotation?.part?.name ?? 'Assembly'
  const partNumber = quotation?.part?.part_number ?? ''
  const totalCost  = rollupData?.total_cost_eur ?? quotation?.cost_eur ?? null
  const confidence = rollupData?.confidence_avg ?? quotation?.confidence_score ?? null

  // ─── Cover header ─────────────────────────────────────────────────────────
  doc.setFillColor(30, 45, 78)
  doc.rect(0, 0, 210, 55, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(22)
  doc.setFont('helvetica', 'bold')
  doc.text('ProqrIQ', 14, 22)
  doc.setFontSize(13)
  doc.setFont('helvetica', 'normal')
  doc.text('Assembly Cost Report', 14, 35)
  doc.setFontSize(9)
  doc.text(`Generated: ${formatDate(new Date().toISOString())}`, 14, 47)
  doc.text('Valid for 30 days · AI-estimated — validate before use', 120, 47)

  // ─── Assembly summary ─────────────────────────────────────────────────────
  doc.setTextColor(0, 0, 0)
  doc.setFontSize(14)
  doc.setFont('helvetica', 'bold')
  doc.text('Assembly Summary', 14, 72)

  autoTable(doc, {
    startY: 78,
    head: [],
    body: [
      ['Assembly Name', partName],
      ['Part Number',   partNumber || '—'],
      ['Status',        quotation?.status ?? '—'],
      ['Confidence',    confidence !== null ? `${Math.round(confidence * 100)}%` : '—'],
      ['Total Cost',    totalCost !== null ? new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(totalCost) : '—'],
      ['Components',    String(components.length)],
      ['Generated',     dateStamp],
    ],
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 50 }, 1: { font: 'courier' } },
    styles: { fontSize: 9, cellPadding: 3 },
    theme: 'plain',
    alternateRowStyles: { fillColor: [248, 249, 252] },
    margin: { left: 14, right: 14 },
  })

  // ─── BOM table ────────────────────────────────────────────────────────────
  doc.addPage()
  doc.setFontSize(13)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(0, 0, 0)
  doc.text('Bill of Materials', 14, 20)

  const bomRows = components.map(comp => {
    const name  = comp.child_quotation?.part?.name ?? comp.child_part?.name ?? '—'
    const pn    = comp.child_quotation?.part?.part_number ?? comp.child_part?.part_number ?? '—'
    const type  = comp.component_type.replace(/_/g, ' ')
    const qty   = String(comp.quantity)
    const cost  = comp.child_quotation?.cost_eur
    const sub   = cost !== null && cost !== undefined ? cost * comp.quantity : null
    const fmtEur = (n: number | null) =>
      n !== null ? new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n) : '—'
    const conf  = comp.child_quotation?.confidence_score
    return [name, pn, type, qty, fmtEur(cost ?? null), fmtEur(sub), conf !== null && conf !== undefined ? `${Math.round(conf * 100)}%` : '—']
  })

  autoTable(doc, {
    startY: 26,
    head: [['Part Name', 'Part #', 'Type', 'Qty', 'Unit Cost', 'Subtotal', 'Conf.']],
    body: bomRows,
    headStyles: { fillColor: [30, 45, 78], textColor: 255, fontSize: 8, fontStyle: 'bold' },
    styles: { fontSize: 8, cellPadding: 2.5 },
    columnStyles: { 4: { font: 'courier', halign: 'right' }, 5: { font: 'courier', halign: 'right', fontStyle: 'bold' }, 6: { halign: 'center' } },
    alternateRowStyles: { fillColor: [248, 249, 252] },
    margin: { left: 14, right: 14 },
  })

  // ─── Rollup summary ───────────────────────────────────────────────────────
  if (rollupData) {
    const finalY = (doc as any).lastAutoTable.finalY ?? 100
    const needsPage = finalY > 220
    if (needsPage) doc.addPage()
    const rollupY = needsPage ? 20 : finalY + 12

    doc.setFontSize(12)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(0, 0, 0)
    doc.text('Cost Rollup', 14, rollupY)

    const fmtEur = (n: number) =>
      new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n)

    autoTable(doc, {
      startY: rollupY + 6,
      head: [['Cost Element', 'Amount (EUR)']],
      body: [
        ...rollupData.component_costs.map(c => [`  ${c.part_name} × ${c.quantity}`, fmtEur(c.subtotal_eur)]),
        ['Assembly Operations', fmtEur(rollupData.assembly_ops_cost_eur)],
        ['TOTAL', fmtEur(rollupData.total_cost_eur)],
      ],
      headStyles: { fillColor: [30, 45, 78], textColor: 255, fontSize: 8, fontStyle: 'bold' },
      styles: { fontSize: 9, cellPadding: 2.5 },
      columnStyles: { 1: { font: 'courier', halign: 'right' } },
      bodyStyles: {},
      willDrawCell: (data) => {
        if (data.row.index === rollupData.component_costs.length + 1 && data.section === 'body') {
          data.cell.styles.fontStyle = 'bold'
          data.cell.styles.fillColor = [240, 243, 250]
        }
      },
      alternateRowStyles: { fillColor: [248, 249, 252] },
      margin: { left: 14, right: 14 },
    })
  }

  // ─── Assembly ops cost lines ──────────────────────────────────────────────
  if (assemblyOps.length > 0) {
    doc.addPage()
    doc.setFontSize(12)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(0, 0, 0)
    doc.text('Assembly Operations Breakdown', 14, 20)

    autoTable(doc, {
      startY: 26,
      head: [['Operation', 'Cost (EUR)', 'Tier', 'Notes']],
      body: assemblyOps.map(op => [
        op.label,
        new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(op.value_eur),
        String(op.source_tier),
        op.notes ?? '—',
      ]),
      headStyles: { fillColor: [30, 45, 78], textColor: 255, fontSize: 8, fontStyle: 'bold' },
      styles: { fontSize: 8, cellPadding: 2.5 },
      columnStyles: { 1: { font: 'courier', halign: 'right' }, 2: { halign: 'center' } },
      alternateRowStyles: { fillColor: [248, 249, 252] },
      margin: { left: 14, right: 14 },
    })
  }

  addPageFooters(doc, reportId, userInfo)

  if (userInfo?.plan === 'free' || !userInfo?.plan) {
    addWatermark(doc, 'AI ESTIMATE — VERIFY BEFORE USE')
  }

  const safeName = partName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40)
  doc.save(`ProqrIQ_Assembly_${safeName}_${dateStamp}.pdf`)
}

// ─── Negotiation report PDF export ────────────────────────────────────────────

interface NegotiationCompareCategory {
  category: string
  our_total: number
  supplier_total: number
  delta_eur: number
  delta_pct: number
  diverges: boolean
}

interface NegotiationCompareResult {
  total_gap_eur: number
  divergence_flag: boolean
  by_category: NegotiationCompareCategory[]
}

interface NegotiationResult {
  recommended_target_eur: number | null
  talking_points: string[]
}

export function exportNegotiationToPDF(
  supplierName: string,
  supplierCountry: string,
  quotationId: string | null,
  compareResult: NegotiationCompareResult,
  negotiation: NegotiationResult,
  userInfo?: UserInfo,
): void {
  const doc = new jsPDF()
  const reportId = buildReportId('NEG')
  applyFingerprint(doc, reportId, userInfo)

  const dateStamp = new Date().toISOString().slice(0, 10)
  const fmtEur = (n: number) =>
    new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n)

  // ─── Cover header ─────────────────────────────────────────────────────────
  doc.setFillColor(30, 45, 78)
  doc.rect(0, 0, 210, 55, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(22)
  doc.setFont('helvetica', 'bold')
  doc.text('ProqrIQ', 14, 22)
  doc.setFontSize(13)
  doc.setFont('helvetica', 'normal')
  doc.text('Supplier Negotiation Report', 14, 35)
  doc.setFontSize(9)
  doc.text(`Generated: ${dateStamp}`, 14, 47)
  doc.text('Confidential — for internal use only', 120, 47)

  // ─── Report metadata ──────────────────────────────────────────────────────
  doc.setTextColor(0, 0, 0)
  autoTable(doc, {
    startY: 65,
    head: [],
    body: [
      ['Supplier',    supplierName],
      ['Country',     supplierCountry || '—'],
      ['Quotation',   quotationId ? quotationId.slice(0, 8).toUpperCase() : '—'],
      ['Report ID',   reportId],
      ['Prepared by', userInfo?.email ?? 'ProqrIQ User'],
    ],
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 45 } },
    styles: { fontSize: 9, cellPadding: 3 },
    theme: 'plain',
    alternateRowStyles: { fillColor: [248, 249, 252] },
    margin: { left: 14, right: 14 },
  })

  // ─── Target price callout ─────────────────────────────────────────────────
  if (negotiation.recommended_target_eur !== null) {
    const y = (doc as any).lastAutoTable.finalY + 10
    doc.setFillColor(240, 253, 244)
    doc.setDrawColor(134, 239, 172)
    doc.roundedRect(14, y, 182, 22, 3, 3, 'FD')
    doc.setFontSize(9)
    doc.setTextColor(21, 128, 61)
    doc.setFont('helvetica', 'normal')
    doc.text('Recommended Target Price (floored at should-cost)', 20, y + 8)
    doc.setFontSize(16)
    doc.setFont('helvetica', 'bold')
    doc.text(fmtEur(negotiation.recommended_target_eur), 20, y + 18)
  }

  // ─── Apple-to-apple comparison table ─────────────────────────────────────
  const compY = (doc as any).lastAutoTable?.finalY
    ? (doc as any).lastAutoTable.finalY + (negotiation.recommended_target_eur !== null ? 40 : 10)
    : 130

  doc.setFontSize(12)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(0, 0, 0)
  doc.text('Cost Comparison', 14, compY)

  // Total gap summary row
  const gapPositive = compareResult.total_gap_eur > 0
  autoTable(doc, {
    startY: compY + 6,
    head: [['Category', 'Our Should-Cost', 'Supplier Quote', 'Gap (€)', 'Gap (%)', 'Flag']],
    body: [
      ...compareResult.by_category.map(cat => [
        cat.category.replace(/_/g, ' '),
        fmtEur(cat.our_total),
        fmtEur(cat.supplier_total),
        (cat.delta_eur > 0 ? '+' : '') + fmtEur(cat.delta_eur),
        (cat.delta_pct > 0 ? '+' : '') + cat.delta_pct.toFixed(1) + '%',
        cat.diverges ? '⚠ >15%' : '✓',
      ]),
      [
        'TOTAL',
        '—',
        '—',
        (compareResult.total_gap_eur > 0 ? '+' : '') + fmtEur(compareResult.total_gap_eur),
        '',
        compareResult.divergence_flag ? '⚠ Divergence' : '✓ OK',
      ],
    ],
    headStyles: { fillColor: [30, 45, 78], textColor: 255, fontSize: 8, fontStyle: 'bold' },
    styles: { fontSize: 8, cellPadding: 2.5 },
    columnStyles: {
      1: { font: 'courier', halign: 'right' },
      2: { font: 'courier', halign: 'right' },
      3: { font: 'courier', halign: 'right' },
      4: { halign: 'center' },
      5: { halign: 'center' },
    },
    willDrawCell: (data) => {
      if (data.section === 'body' && data.row.index === compareResult.by_category.length) {
        data.cell.styles.fontStyle = 'bold'
        data.cell.styles.fillColor = gapPositive ? [240, 253, 244] : [254, 242, 242]
      }
      if (data.section === 'body' && data.column.index === 5) {
        const val = String(data.cell.raw)
        data.cell.styles.textColor = val.startsWith('⚠') ? [180, 83, 9] : [22, 101, 52]
      }
    },
    alternateRowStyles: { fillColor: [248, 249, 252] },
    margin: { left: 14, right: 14 },
  })

  // ─── Talking points ───────────────────────────────────────────────────────
  if (negotiation.talking_points?.length > 0) {
    const tpY = (doc as any).lastAutoTable.finalY + 12
    const needsPage = tpY > 240
    if (needsPage) doc.addPage()
    const startY = needsPage ? 20 : tpY

    doc.setFontSize(12)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(0, 0, 0)
    doc.text('Negotiation Talking Points', 14, startY)

    autoTable(doc, {
      startY: startY + 6,
      head: [['#', 'Talking Point']],
      body: negotiation.talking_points.map((pt: string, i: number) => [String(i + 1), pt]),
      headStyles: { fillColor: [30, 45, 78], textColor: 255, fontSize: 8, fontStyle: 'bold' },
      styles: { fontSize: 9, cellPadding: 3 },
      columnStyles: { 0: { cellWidth: 10, halign: 'center', fontStyle: 'bold' } },
      alternateRowStyles: { fillColor: [248, 249, 252] },
      margin: { left: 14, right: 14 },
    })
  }

  addPageFooters(doc, reportId, userInfo)

  if (userInfo?.plan === 'free' || !userInfo?.plan) {
    addWatermark(doc, 'AI ESTIMATE — VERIFY BEFORE USE')
  }

  const safeName = supplierName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30)
  doc.save(`ProqrIQ_Negotiation_${safeName}_${dateStamp}.pdf`)
}

// ─── Invoice / receipt PDF export ─────────────────────────────────────────────

export function exportInvoiceToPDF(tx: {
  id: string; amount_inr: number; currency: string; plan: string
  billing_cycle: string; gateway: string; gateway_payment_id: string | null
  period_start: string | null; period_end: string | null; created_at: string
  status: string
}, userEmail?: string): void {
  const doc = new jsPDF()
  const reportId = `INV-${tx.id.slice(0, 8).toUpperCase()}`
  applyFingerprint(doc, reportId, { email: userEmail })

  const dateStamp = new Date().toISOString().slice(0, 10)
  const amountInr = (tx.amount_inr / 100).toFixed(2)
  const fmtDate   = (s: string | null) => s ? new Date(s).toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric' }) : '—'

  // ─── Header ───────────────────────────────────────────────────────────────
  doc.setFillColor(30, 45, 78)
  doc.rect(0, 0, 210, 45, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(22)
  doc.setFont('helvetica', 'bold')
  doc.text('ProqrIQ', 14, 18)
  doc.setFontSize(11)
  doc.setFont('helvetica', 'normal')
  doc.text('Payment Receipt', 14, 30)
  doc.setFontSize(9)
  doc.text(`Invoice: ${reportId}`, 130, 18)
  doc.text(`Date: ${fmtDate(tx.created_at)}`, 130, 26)
  doc.text(`Status: ${tx.status.toUpperCase()}`, 130, 34)

  // ─── Billed to ────────────────────────────────────────────────────────────
  doc.setTextColor(0, 0, 0)
  doc.setFontSize(10)
  doc.setFont('helvetica', 'bold')
  doc.text('Billed to', 14, 58)
  doc.setFont('helvetica', 'normal')
  doc.text(userEmail ?? '—', 14, 65)

  // ─── Issued by ────────────────────────────────────────────────────────────
  doc.setFont('helvetica', 'bold')
  doc.text('Issued by', 120, 58)
  doc.setFont('helvetica', 'normal')
  doc.text('ProqrIQ / Pepperl+Fuchs', 120, 65)
  doc.text('proqriq.vercel.app', 120, 71)

  // ─── Line item ────────────────────────────────────────────────────────────
  autoTable(doc, {
    startY: 82,
    head: [['Description', 'Period', 'Amount']],
    body: [[
      `ProqrIQ ${tx.plan.charAt(0).toUpperCase() + tx.plan.slice(1)} Plan — ${tx.billing_cycle === 'annual' ? 'Annual' : 'Monthly'}`,
      `${fmtDate(tx.period_start)} → ${fmtDate(tx.period_end)}`,
      `₹${amountInr}`,
    ]],
    headStyles: { fillColor: [30, 45, 78], textColor: 255, fontSize: 9, fontStyle: 'bold' },
    styles: { fontSize: 9, cellPadding: 4 },
    columnStyles: { 2: { font: 'courier', halign: 'right', fontStyle: 'bold' } },
    margin: { left: 14, right: 14 },
  })

  // ─── Total box ────────────────────────────────────────────────────────────
  const finalY = (doc as any).lastAutoTable.finalY + 6
  doc.setFillColor(240, 243, 250)
  doc.rect(130, finalY, 66, 16, 'F')
  doc.setFontSize(9)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(30, 45, 78)
  doc.text('Total Paid', 134, finalY + 7)
  doc.setFontSize(13)
  doc.text(`₹${amountInr}`, 192, finalY + 10, { align: 'right' })

  // ─── Payment details ──────────────────────────────────────────────────────
  doc.setTextColor(0, 0, 0)
  doc.setFontSize(8)
  doc.setFont('helvetica', 'normal')
  doc.text(`Payment Gateway: ${tx.gateway}`, 14, finalY + 10)
  if (tx.gateway_payment_id) {
    doc.text(`Transaction ID: ${tx.gateway_payment_id}`, 14, finalY + 16)
  }

  // ─── Footer note ──────────────────────────────────────────────────────────
  doc.setFontSize(7.5)
  doc.setTextColor(140, 140, 140)
  doc.text('This is a system-generated receipt. For billing queries contact support@proqriq.com', 14, 270)
  doc.text(`Generated: ${dateStamp} · Report ID: ${reportId}${userEmail ? ` · ${userEmail}` : ''}`, 14, 275)

  doc.save(`ProqrIQ_Invoice_${reportId}_${dateStamp}.pdf`)
}
