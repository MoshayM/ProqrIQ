import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { formatCost, formatDate } from '../lib/utils'

// â”€â”€â”€ PDF fingerprinting helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function buildReportId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
}

interface UserInfo { email?: string; id?: string; plan?: string }

function applyFingerprint(doc: jsPDF, reportId: string, userInfo?: UserInfo): void {
  doc.setProperties({
    title:    `ProqrIQ Cost Engineering Report â€” ${reportId}`,
    subject:  'AI-Assisted Cost Estimate',
    author:   userInfo?.email ? `ProqrIQ / ${userInfo.email}` : 'ProqrIQ',
    keywords: `proqriq,cost-engineering,${reportId}`,
    creator:  'ProqrIQ Platform â€” proqriq.vercel.app',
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
  const marginAmt            = effectiveDirectTotal * effectiveMarginPct / 100
  const validUntil           = new Date()
  validUntil.setDate(validUntil.getDate() + 30)
  const validUntilStr        = validUntil.toISOString().slice(0, 10)

  const reportId = buildReportId('QT')
  const doc = new jsPDF()
  applyFingerprint(doc, reportId, userInfo)

  const W  = doc.internal.pageSize.getWidth()
  const H  = doc.internal.pageSize.getHeight()
  const ML = 14
  const MR = W - ML
  const CW = MR - ML

  function newPageHeader(subtitle: string): number {
    doc.setFillColor(30, 45, 78)
    doc.rect(0, 0, W, 16, 'F')
    doc.setTextColor(255, 255, 255)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.text('ProqrIQ | Cost Engineering Report', ML, 10)
    doc.setFont('helvetica', 'normal')
    doc.text(subtitle, MR, 10, { align: 'right' })
    doc.setTextColor(0, 0, 0)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(13)
    doc.text(subtitle, ML, 26)
    doc.setFont('helvetica', 'normal')
    return 32
  }

  // â”€â”€â”€ PAGE 1 â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  doc.setFillColor(30, 45, 78)
  doc.rect(0, 0, W, 36, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(20)
  doc.setFont('helvetica', 'bold')
  doc.text('ProqrIQ', ML, 15)
  doc.setFontSize(11)
  doc.setFont('helvetica', 'normal')
  doc.text('Cost Engineering Report', ML, 24)
  doc.setFontSize(8)
  doc.text(`${reportId}`, ML, 32)
  doc.text(
    `Generated: ${new Date().toISOString().slice(0, 10)}  |  Valid until: ${validUntilStr}`,
    MR, 32, { align: 'right' },
  )
  doc.setTextColor(0, 0, 0)

  const halfW = CW / 2 - 2
  const col1X = ML
  const col2X = ML + halfW + 4
  let y = 42

  doc.setFillColor(30, 45, 78)
  doc.rect(col1X, y, halfW, 8, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(9)
  doc.setFont('helvetica', 'bold')
  doc.text('PART DETAILS', col1X + 3, y + 5.5)
  doc.setFillColor(232, 92, 26)
  doc.rect(col2X, y, halfW, 8, 'F')
  doc.text('PRICING SUMMARY', col2X + 3, y + 5.5)
  doc.setTextColor(0, 0, 0)
  y += 10

  const leftRows: Array<[string, string]> = [
    ['Part Name',     part?.part_name              ?? 'â€”'],
    ['Part Number',   part?.part_number             ?? 'â€”'],
    ['Drawing No.',   part?.drawing_number          ?? 'â€”'],
    ['Material',      part?.material_grade          ?? 'â€”'],
    ['Commodity',     part?.commodity_type          ?? 'â€”'],
    ['Process',       part?.manufacturing_process   ?? 'â€”'],
    ['Annual Volume', String(quote.annual_volume    ?? 'â€”')],
    ['Lot Size',      String(quote.lot_size         ?? 'â€”')],
  ]
  const rightRows: Array<[string, string]> = [
    ['Confidence',  `${(quote.confidence_score   ?? 0).toFixed(1)}%`],
    ['KB Coverage', `${(quote.kb_coverage_pct    ?? 0).toFixed(1)}%`],
    ['Routing',     quote.routing_path            ?? 'â€”'],
    ['Direct Cost', `â‚¬${effectiveDirectTotal.toFixed(2)}`],
    ['Margin %',    `${effectiveMarginPct.toFixed(1)}%`],
    ['Margin Amt',  `â‚¬${marginAmt.toFixed(2)}`],
    ['One-Time',    `â‚¬${(quote.one_time_cost_eur ?? 0).toFixed(2)}`],
    ['Cost Basis',  isAdjusted ? 'Override-Adjusted' : 'AI Estimate'],
  ]

  const rowH = 7
  const maxR = Math.max(leftRows.length, rightRows.length)
  for (let i = 0; i < maxR; i++) {
    if (i % 2 === 0) {
      doc.setFillColor(248, 249, 250)
      doc.rect(col1X, y + i * rowH, halfW, rowH, 'F')
      doc.rect(col2X, y + i * rowH, halfW, rowH, 'F')
    }
    if (leftRows[i]) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5)
      doc.text(leftRows[i][0] + ':', col1X + 2, y + i * rowH + rowH - 1.5)
      doc.setFont('helvetica', 'normal')
      doc.text(String(leftRows[i][1]).slice(0, 28), col1X + halfW - 2, y + i * rowH + rowH - 1.5, { align: 'right' })
    }
    if (rightRows[i]) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5)
      doc.text(rightRows[i][0] + ':', col2X + 2, y + i * rowH + rowH - 1.5)
      doc.setFont('helvetica', 'normal')
      doc.text(String(rightRows[i][1]), col2X + halfW - 2, y + i * rowH + rowH - 1.5, { align: 'right' })
    }
  }
  y += maxR * rowH + 3

  doc.setFillColor(30, 45, 78)
  doc.rect(ML, y, CW, 13, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold'); doc.setFontSize(11)
  doc.text(isAdjusted ? 'FINAL PRICE (Override-Adjusted)' : 'FINAL PRICE (AI Estimate)', ML + 4, y + 9)
  doc.setFontSize(13)
  doc.text(`â‚¬${effectiveFinalPrice.toFixed(2)}`, MR - 4, y + 9, { align: 'right' })
  doc.setTextColor(0, 0, 0)
  y += 18

  doc.setFont('helvetica', 'bold'); doc.setFontSize(11)
  doc.text('Cost Breakdown', ML, y)
  y += 4

  const CATEGORIES = ['material', 'manufacturing', 'overheads', 'special_direct']
  const CAT_RGB: Record<string, [number, number, number]> = {
    material:       [29, 78, 216],
    manufacturing:  [30, 45, 78],
    overheads:      [107, 33, 168],
    special_direct: [6, 95, 70],
    other:          [60, 60, 60],
  }

  type BodyRow = { isHdr: boolean; label: string; cat: string; cost?: number; tier?: string; assumed?: boolean }
  const tableBody: BodyRow[] = []

  CATEGORIES.forEach(cat => {
    const lines = costLines.filter(l => (l.category ?? '').toLowerCase() === cat)
    if (!lines.length) return
    tableBody.push({ isHdr: true, label: cat === 'special_direct' ? 'SPECIAL DIRECT' : cat.toUpperCase(), cat })
    lines.forEach(l => tableBody.push({
      isHdr: false, label: l.sub_item ?? l.label ?? 'â€”', cat,
      cost: l.cost_eur ?? l.value_eur ?? 0,
      tier: l.source_tier ? `T${l.source_tier}` : 'â€”',
      assumed: !!l.is_assumed,
    }))
  })
  const otherLines = costLines.filter(l => !CATEGORIES.includes((l.category ?? '').toLowerCase()))
  if (otherLines.length) {
    tableBody.push({ isHdr: true, label: 'OTHER', cat: 'other' })
    otherLines.forEach(l => tableBody.push({
      isHdr: false, label: l.sub_item ?? l.label ?? 'â€”', cat: 'other',
      cost: l.cost_eur ?? l.value_eur ?? 0,
      tier: l.source_tier ? `T${l.source_tier}` : 'â€”',
      assumed: !!l.is_assumed,
    }))
  }

  autoTable(doc, {
    startY: y,
    head: [['Item', 'Cost (EUR)', 'Tier', 'Assumed?']],
    body: tableBody.map(r => r.isHdr
      ? [r.label, '', '', '']
      : [r.label, `â‚¬${(r.cost ?? 0).toFixed(2)}`, r.tier ?? 'â€”', r.assumed ? 'Yes' : 'No']
    ),
    foot: [['', isAdjusted ? 'TOTAL (Adj.)' : 'TOTAL', `â‚¬${effectiveDirectTotal.toFixed(2)}`, '']],
    headStyles: { fillColor: [30, 45, 78] as [number, number, number], textColor: [255, 255, 255] as [number, number, number], fontStyle: 'bold', fontSize: 9 },
    footStyles: { fillColor: [232, 92, 26] as [number, number, number], textColor: [255, 255, 255] as [number, number, number], fontStyle: 'bold', fontSize: 9 },
    bodyStyles: { fontSize: 9 },
    alternateRowStyles: { fillColor: [248, 249, 250] as [number, number, number] },
    columnStyles: {
      0: { cellWidth: 95 },
      1: { halign: 'right', cellWidth: 32 },
      2: { halign: 'center', cellWidth: 25 },
      3: { halign: 'center', cellWidth: 25 },
    },
    willDrawCell: (data: any) => {
      if (data.section === 'body') {
        const row: BodyRow = tableBody[data.row.index]
        if (row?.isHdr) {
          const c = CAT_RGB[row.cat] ?? ([30, 45, 78] as [number, number, number])
          data.cell.styles.fillColor = c
          data.cell.styles.textColor = [255, 255, 255]
          data.cell.styles.fontStyle = 'bold'
        }
      }
    },
    margin: { left: ML, right: ML },
  })

  // â”€â”€â”€ PAGE 2: Material Cost Breakdown â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  if (materialBreakdowns.length > 0) {
    doc.addPage()
    let matY = newPageHeader('Material Cost Breakdown')

    const matSource: Array<{ name: string; grade: string; qty: number; scrapPct: number; rate: number; recovery: number }> =
      overrides?.mat_edits?.length
        ? overrides.mat_edits.map((m, i) => ({
            name:     materialBreakdowns[i]?.material_name  ?? `Material ${i + 1}`,
            grade:    materialBreakdowns[i]?.material_grade ?? '',
            qty:      m.quantity_kg,
            scrapPct: m.scrap_pct,
            rate:     m.price_per_kg_eur,
            recovery: m.scrap_recovery_eur_kg,
          }))
        : materialBreakdowns.map((m: any) => ({
            name:     m.material_name  ?? 'â€”',
            grade:    m.material_grade ?? '',
            qty:      m.quantity_kg    ?? 0,
            scrapPct: m.scrap_pct      ?? 5,
            rate:     m.price_per_kg_eur ?? 0,
            recovery: 0,
          }))

    matSource.forEach(m => {
      const gross    = m.qty * (1 + m.scrapPct / 100)
      const scrapWt  = gross - m.qty
      const purchase = gross * m.rate
      const credit   = scrapWt * m.recovery
      const netCost  = purchase - credit

      doc.setFillColor(30, 45, 78)
      doc.rect(ML, matY, CW, 8, 'F')
      doc.setTextColor(255, 255, 255)
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9)
      doc.text(`${m.name}${m.grade ? ` â€” ${m.grade}` : ''}`, ML + 3, matY + 5.5)
      doc.setTextColor(0, 0, 0)
      matY += 9

      const rows: Array<[string, string, string]> = [
        ['Net weight',                                  `${m.qty.toFixed(3)} kg`,                        ''],
        [`Scrap allowance (${m.scrapPct.toFixed(1)}%)`, `+${(m.qty * m.scrapPct / 100).toFixed(3)} kg`, ''],
        ['Gross weight',                                `${gross.toFixed(3)} kg`,                        ''],
        ['Purchase rate',                               `â‚¬${m.rate.toFixed(2)}/kg`,                 ''],
        [`Purchase cost (${gross.toFixed(3)} kg Ã— â‚¬${m.rate.toFixed(2)}/kg)`, '', `â‚¬${purchase.toFixed(2)}`],
        ...(credit > 0
          ? [['Scrap recovery credit', '', `âˆ’â‚¬${credit.toFixed(2)}`] as [string, string, string]]
          : []),
        ['NET MATERIAL COST', '', `â‚¬${netCost.toFixed(2)}`],
      ]

      autoTable(doc, {
        startY: matY,
        body: rows,
        bodyStyles: { fontSize: 9 },
        columnStyles: {
          0: { cellWidth: 110 },
          1: { halign: 'right', cellWidth: 36 },
          2: { halign: 'right', cellWidth: 36, fontStyle: 'bold' },
        },
        alternateRowStyles: { fillColor: [248, 249, 250] as [number, number, number] },
        willDrawCell: (data: any) => {
          if (data.section === 'body') {
            const raw = String(data.row.cells[0]?.raw ?? '')
            if (raw === 'NET MATERIAL COST') {
              data.cell.styles.fillColor = [232, 92, 26]
              data.cell.styles.textColor = [255, 255, 255]
              data.cell.styles.fontStyle = 'bold'
            } else if (raw.startsWith('Purchase cost') || raw.startsWith('Scrap recovery')) {
              data.cell.styles.fillColor = [255, 243, 224]
            }
          }
        },
        margin: { left: ML, right: ML },
      })
      matY = (doc as any).lastAutoTable.finalY + 8
      if (matY > H - 40) { doc.addPage(); matY = newPageHeader('Material Cost Breakdown (cont.)') }
    })
  }

  // â”€â”€â”€ PAGE 3: Manufacturing Cost Breakdown â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  if (cycleTimeSteps.length > 0) {
    doc.addPage()
    let mfgY = newPageHeader('Manufacturing Cost Breakdown')

    const mfgSource: Array<{ name: string; machine: string; ctMin: number; mRate: number; lRate: number; tooling: number; setup: number }> =
      overrides?.step_edits?.length
        ? overrides.step_edits.map((s, i) => ({
            name:    cycleTimeSteps[i]?.process_name  ?? `Step ${i + 1}`,
            machine: cycleTimeSteps[i]?.machine_model ?? '',
            ctMin:   s.cycle_time_min,
            mRate:   s.machine_rate_eur_hr,
            lRate:   s.labour_rate_eur_hr,
            tooling: s.tooling_cost_eur,
            setup:   s.setup_time_min,
          }))
        : cycleTimeSteps.map((s: any) => ({
            name:    s.process_name    ?? 'â€”',
            machine: s.machine_model   ?? '',
            ctMin:   s.cycle_time_sec != null ? s.cycle_time_sec / 60 : 0,
            mRate:   s.machine_rate_eur_hr ?? 0,
            lRate:   s.labour_rate_eur_hr  ?? 0,
            tooling: s.tooling_cost_eur    ?? 0,
            setup:   s.setup_time_min      ?? 0,
          }))

    mfgSource.forEach((step, idx) => {
      const ctHr      = step.ctMin / 60
      const machCost  = step.mRate * ctHr
      const labCost   = step.lRate  * ctHr
      const stepTotal = machCost + labCost + step.tooling

      doc.setFillColor(30, 45, 78)
      doc.rect(ML, mfgY, CW, 8, 'F')
      doc.setTextColor(255, 255, 255)
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9)
      doc.text(
        `Step ${idx + 1}: ${step.name}${step.machine ? ` â€” ${step.machine}` : ''}`,
        ML + 3, mfgY + 5.5,
      )
      doc.setTextColor(0, 0, 0)
      mfgY += 9

      const rows: Array<[string, string, string]> = [
        ['Machine rate', `â‚¬${step.mRate.toFixed(0)}/hr`, ''],
        ['Labour rate',  `â‚¬${step.lRate.toFixed(0)}/hr`, ''],
        ['Cycle time',   `${step.ctMin.toFixed(3)} min`,      ''],
        [`Machine cost (â‚¬${step.mRate.toFixed(0)} Ã— ${step.ctMin.toFixed(3)}/60)`, '', `â‚¬${machCost.toFixed(2)}`],
        [`Labour cost  (â‚¬${step.lRate.toFixed(0)} Ã— ${step.ctMin.toFixed(3)}/60)`,  '', `â‚¬${labCost.toFixed(2)}`],
        ...(step.tooling > 0
          ? [['Tooling / NRE (amortised)', '', `â‚¬${step.tooling.toFixed(2)}`] as [string, string, string]]
          : []),
        ...(step.setup > 0
          ? [['Setup time (amortised)', `${step.setup.toFixed(1)} min`, ''] as [string, string, string]]
          : []),
        ['STEP TOTAL', '', `â‚¬${stepTotal.toFixed(2)}`],
      ]

      autoTable(doc, {
        startY: mfgY,
        body: rows,
        bodyStyles: { fontSize: 9 },
        columnStyles: {
          0: { cellWidth: 110 },
          1: { halign: 'right', cellWidth: 36 },
          2: { halign: 'right', cellWidth: 36, fontStyle: 'bold' },
        },
        alternateRowStyles: { fillColor: [248, 249, 250] as [number, number, number] },
        willDrawCell: (data: any) => {
          if (data.section === 'body') {
            const raw = String(data.row.cells[0]?.raw ?? '')
            if (raw === 'STEP TOTAL') {
              data.cell.styles.fillColor = [232, 92, 26]
              data.cell.styles.textColor = [255, 255, 255]
              data.cell.styles.fontStyle = 'bold'
            } else if (raw.startsWith('Machine cost') || raw.startsWith('Labour cost') || raw.startsWith('Tooling')) {
              data.cell.styles.fillColor = [255, 243, 224]
            }
          }
        },
        margin: { left: ML, right: ML },
      })
      mfgY = (doc as any).lastAutoTable.finalY + 8
      if (mfgY > H - 40) { doc.addPage(); mfgY = newPageHeader('Manufacturing Cost Breakdown (cont.)') }
    })
  }

  // â”€â”€â”€ PAGE 4: Overhead & Summary + Assumptions + T&C â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  doc.addPage()
  let p4Y = newPageHeader('Overhead & Cost Summary')

  const matSub = overrides?.mat_edits
    ? overrides.mat_edits.reduce((s, m) => {
        const gross = m.quantity_kg * (1 + m.scrap_pct / 100)
        return s + gross * m.price_per_kg_eur - (gross - m.quantity_kg) * m.scrap_recovery_eur_kg
      }, 0)
    : costLines.filter(l => l.category === 'material').reduce((s, l) => s + (l.cost_eur ?? 0), 0)

  const mfgSub = overrides?.step_edits
    ? overrides.step_edits.reduce((s, e) => {
        const ctHr = e.cycle_time_min / 60
        return s + (e.machine_rate_eur_hr + e.labour_rate_eur_hr) * ctHr + e.tooling_cost_eur
      }, 0)
    : costLines.filter(l => l.category === 'manufacturing').reduce((s, l) => s + (l.cost_eur ?? 0), 0)

  const oh     = overrides?.oh_edit
  const ohCatL = costLines.filter(l => l.category === 'overheads')
  const ohSub  = oh
    ? mfgSub * (oh.overhead_pct + oh.burden_pct + oh.qc_pct) / 100
    : ohCatL.reduce((s, l) => s + (l.cost_eur ?? 0), 0)

  const ohBodyRows: Array<[string, string]> = oh
    ? [
        [`Factory overhead (${oh.overhead_pct}% of manufacturing)`, `â‚¬${(mfgSub * oh.overhead_pct / 100).toFixed(2)}`],
        [`Burden / facility (${oh.burden_pct}%)`,                   `â‚¬${(mfgSub * oh.burden_pct   / 100).toFixed(2)}`],
        [`QC / inspection  (${oh.qc_pct}%)`,                        `â‚¬${(mfgSub * oh.qc_pct       / 100).toFixed(2)}`],
      ]
    : ohCatL.map(l => [l.sub_item ?? 'â€”', `â‚¬${(l.cost_eur ?? 0).toFixed(2)}`] as [string, string])

  if (ohBodyRows.length) {
    autoTable(doc, {
      startY: p4Y,
      head: [['Overhead Component', 'Amount (EUR)']],
      body: ohBodyRows,
      foot: [['Total Overhead', `â‚¬${ohSub.toFixed(2)}`]],
      headStyles: { fillColor: [30, 45, 78] as [number, number, number], textColor: [255, 255, 255] as [number, number, number], fontStyle: 'bold', fontSize: 9 },
      footStyles: { fillColor: [232, 92, 26] as [number, number, number], textColor: [255, 255, 255] as [number, number, number], fontStyle: 'bold', fontSize: 9 },
      bodyStyles: { fontSize: 9 },
      alternateRowStyles: { fillColor: [248, 249, 250] as [number, number, number] },
      columnStyles: { 0: { cellWidth: 130 }, 1: { halign: 'right', cellWidth: 50 } },
      margin: { left: ML, right: ML },
    })
    p4Y = (doc as any).lastAutoTable.finalY + 8
  }

  if (p4Y > H - 60) { doc.addPage(); p4Y = 20 }

  const specialSub = costLines.filter(l => l.category === 'special_direct').reduce((s, l) => s + (l.cost_eur ?? 0), 0)
  const sumBody: Array<[string, string]> = [
    ['Material',      `â‚¬${matSub.toFixed(2)}`],
    ['Manufacturing', `â‚¬${mfgSub.toFixed(2)}`],
    ['Overhead',      `â‚¬${ohSub.toFixed(2)}`],
    ...(specialSub > 0 ? [['Special Direct', `â‚¬${specialSub.toFixed(2)}`] as [string, string]] : []),
    ['Direct Total',  `â‚¬${effectiveDirectTotal.toFixed(2)}`],
    [`Margin (${effectiveMarginPct.toFixed(1)}%)`, `â‚¬${marginAmt.toFixed(2)}`],
  ]

  autoTable(doc, {
    startY: p4Y,
    head: [['Cost Component', 'Amount (EUR)']],
    body: sumBody,
    foot: [['FINAL PRICE', `â‚¬${effectiveFinalPrice.toFixed(2)}`]],
    headStyles: { fillColor: [30, 45, 78] as [number, number, number], textColor: [255, 255, 255] as [number, number, number], fontStyle: 'bold', fontSize: 9 },
    footStyles: { fillColor: [232, 92, 26] as [number, number, number], textColor: [255, 255, 255] as [number, number, number], fontStyle: 'bold', fontSize: 11 },
    bodyStyles: { fontSize: 10 },
    alternateRowStyles: { fillColor: [248, 249, 250] as [number, number, number] },
    columnStyles: {
      0: { cellWidth: 110, fontStyle: 'bold' },
      1: { halign: 'right', cellWidth: 72 },
    },
    willDrawCell: (data: any) => {
      if (data.section === 'body') {
        const raw = String(data.row.cells[0]?.raw ?? '')
        if (raw === 'Direct Total') {
          data.cell.styles.fillColor = [235, 240, 255]
          data.cell.styles.fontStyle = 'bold'
        }
      }
    },
    margin: { left: ML, right: ML },
  })
  p4Y = (doc as any).lastAutoTable.finalY + 10

  if (p4Y > H - 60) { doc.addPage(); p4Y = 20 }

  doc.setFont('helvetica', 'bold'); doc.setFontSize(11)
  doc.text('Assumptions', ML, p4Y)
  p4Y += 5
  doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.setTextColor(60, 60, 60)
  const asmLines = [
    `Confidence score: ${(quote.confidence_score ?? 0).toFixed(1)}%  |  KB coverage: ${(quote.kb_coverage_pct ?? 0).toFixed(1)}%`,
    `Routing path: ${quote.routing_path ?? 'â€”'}`,
    'All costs in EUR. Lot-size pricing applied where specified.',
    'Report is valid for 30 days from generation date.',
    'AI-generated estimate â€” verify before use in negotiations or final sourcing decisions.',
    isAdjusted
      ? 'Costs reflect user-confirmed overrides saved in the Cost Calculation Detail.'
      : 'Costs are AI-estimated values sourced from the ProqrIQ knowledge base.',
  ]
  asmLines.forEach((line, i) => { doc.text(`${i + 1}.  ${line}`, ML, p4Y + i * 5.5) })
  p4Y += asmLines.length * 5.5 + 8
  doc.setTextColor(0, 0, 0)

  if (p4Y > H - 30) { doc.addPage(); p4Y = 20 }
  doc.setFillColor(240, 240, 240)
  doc.rect(ML, p4Y, CW, 24, 'F')
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8)
  doc.text('Terms & Conditions', ML + 3, p4Y + 5.5)
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(80, 80, 80)
  doc.text(
    'This report is generated by ProqrIQ AI for Pepperl+Fuchs internal use only. Costs are estimates based on AI analysis and',
    ML + 3, p4Y + 12,
  )
  doc.text(
    'should-cost modelling. Actual costs may vary. Confidential â€” subject to review before client disclosure.',
    ML + 3, p4Y + 18,
  )
  doc.setTextColor(0, 0, 0)

  // â”€â”€â”€ Footers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const totalPages = (doc as any).internal.getNumberOfPages()
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p)
    doc.setFontSize(7); doc.setTextColor(150, 150, 150)
    doc.text(
      `Page ${p} of ${totalPages}  |  ${reportId}${userInfo?.email ? `  |  ${userInfo.email}` : ''}`,
      W / 2, H - 5, { align: 'center' },
    )
  }

  addPageFooters(doc, reportId, userInfo)
  if (userInfo?.plan === 'free' || !userInfo?.plan) {
    addWatermark(doc, 'AI ESTIMATE â€” VERIFY BEFORE USE')
  }

  const partNumber = part?.part_number ?? 'quote'
  const dateStamp  = new Date().toISOString().slice(0, 10)
  doc.save(`ProqrIQ_${partNumber}_${dateStamp}.pdf`)
}

// â”€â”€â”€ Per-part page renderer (shared with batch export) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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
  doc.text(part?.part_number ?? 'â€”', 55, 45)
  doc.text('Material:', 14, 52)
  doc.text(part?.material_grade ?? 'â€”', 55, 52)
  doc.text('Process:', 14, 59)
  doc.text(part?.manufacturing_process ?? 'â€”', 55, 59)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.text('Pricing Summary', 120, 30)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text('Confidence Score:', 120, 38)
  doc.text(`${quote?.confidence_score?.toFixed(1) ?? 'â€”'}%`, 175, 38)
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
      l.category ?? 'â€”',
      l.sub_item ?? l.label ?? 'â€”',
      formatCost(l.cost_eur ?? l.value_eur),
      l.source_tier ? `T${l.source_tier}` : 'â€”',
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
        m.material_name ?? 'â€”', m.grade ?? m.material_grade ?? 'â€”',
        (m.weight_per_part_kg ?? m.quantity_kg)?.toFixed(3) ?? 'â€”',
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
        s.step_number ?? 'â€”', s.process_name ?? 'â€”', s.machine_model ?? 'â€”',
        s.cycle_time_sec?.toFixed(1) ?? 'â€”', s.setup_time_min?.toFixed(1) ?? 'â€”',
        formatCost(s.labour_cost_eur), formatCost(s.machine_cost_eur),
      ]),
      headStyles: { fillColor: [30, 45, 78], textColor: 255, fontStyle: 'bold', fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      alternateRowStyles: { fillColor: [248, 249, 250] },
      margin: { left: 14, right: 14 },
    })
  }

}

// â”€â”€â”€ Batch PDF export â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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

  // â”€â”€â”€ Cover page â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€â”€ Parts overview table â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
      r.part?.manufacturing_process ?? 'â€”',
      r.part?.material_grade ?? 'â€”',
      r.quote?.confidence_score ? `${r.quote.confidence_score.toFixed(1)}%` : 'â€”',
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

  // â”€â”€â”€ Per-part detail pages â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  items.forEach((r, i) => {
    doc.addPage()
    renderPartPages(doc, r.quote, r.part, r.costLines, r.cycleTimeSteps, r.materialBreakdowns, i + 1, items.length)
  })

  addPageFooters(doc, batchId, userInfo)

  if (userInfo?.plan === 'free' || !userInfo?.plan) {
    addWatermark(doc, 'AI ESTIMATE â€” VERIFY BEFORE USE')
  }

  doc.save(`ProqrIQ_Batch_${batchId.slice(0, 8).toUpperCase()}_${dateStamp}.pdf`)
}

// â”€â”€â”€ Assembly PDF export â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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

  // â”€â”€â”€ Cover header â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
  doc.text('Valid for 30 days Â· AI-estimated â€” validate before use', 120, 47)

  // â”€â”€â”€ Assembly summary â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  doc.setTextColor(0, 0, 0)
  doc.setFontSize(14)
  doc.setFont('helvetica', 'bold')
  doc.text('Assembly Summary', 14, 72)

  autoTable(doc, {
    startY: 78,
    head: [],
    body: [
      ['Assembly Name', partName],
      ['Part Number',   partNumber || 'â€”'],
      ['Status',        quotation?.status ?? 'â€”'],
      ['Confidence',    confidence !== null ? `${Math.round(confidence * 100)}%` : 'â€”'],
      ['Total Cost',    totalCost !== null ? new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(totalCost) : 'â€”'],
      ['Components',    String(components.length)],
      ['Generated',     dateStamp],
    ],
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 50 }, 1: { font: 'courier' } },
    styles: { fontSize: 9, cellPadding: 3 },
    theme: 'plain',
    alternateRowStyles: { fillColor: [248, 249, 252] },
    margin: { left: 14, right: 14 },
  })

  // â”€â”€â”€ BOM table â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  doc.addPage()
  doc.setFontSize(13)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(0, 0, 0)
  doc.text('Bill of Materials', 14, 20)

  const bomRows = components.map(comp => {
    const name  = comp.child_quotation?.part?.name ?? comp.child_part?.name ?? 'â€”'
    const pn    = comp.child_quotation?.part?.part_number ?? comp.child_part?.part_number ?? 'â€”'
    const type  = comp.component_type.replace(/_/g, ' ')
    const qty   = String(comp.quantity)
    const cost  = comp.child_quotation?.cost_eur
    const sub   = cost !== null && cost !== undefined ? cost * comp.quantity : null
    const fmtEur = (n: number | null) =>
      n !== null ? new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n) : 'â€”'
    const conf  = comp.child_quotation?.confidence_score
    return [name, pn, type, qty, fmtEur(cost ?? null), fmtEur(sub), conf !== null && conf !== undefined ? `${Math.round(conf * 100)}%` : 'â€”']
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

  // â”€â”€â”€ Rollup summary â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
        ...rollupData.component_costs.map(c => [`  ${c.part_name} Ã— ${c.quantity}`, fmtEur(c.subtotal_eur)]),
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

  // â”€â”€â”€ Assembly ops cost lines â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
        op.notes ?? 'â€”',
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
    addWatermark(doc, 'AI ESTIMATE â€” VERIFY BEFORE USE')
  }

  const safeName = partName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40)
  doc.save(`ProqrIQ_Assembly_${safeName}_${dateStamp}.pdf`)
}

// â”€â”€â”€ Negotiation report PDF export â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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

  // â”€â”€â”€ Cover header â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
  doc.text('Confidential â€” for internal use only', 120, 47)

  // â”€â”€â”€ Report metadata â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  doc.setTextColor(0, 0, 0)
  autoTable(doc, {
    startY: 65,
    head: [],
    body: [
      ['Supplier',    supplierName],
      ['Country',     supplierCountry || 'â€”'],
      ['Quotation',   quotationId ? quotationId.slice(0, 8).toUpperCase() : 'â€”'],
      ['Report ID',   reportId],
      ['Prepared by', userInfo?.email ?? 'ProqrIQ User'],
    ],
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 45 } },
    styles: { fontSize: 9, cellPadding: 3 },
    theme: 'plain',
    alternateRowStyles: { fillColor: [248, 249, 252] },
    margin: { left: 14, right: 14 },
  })

  // â”€â”€â”€ Target price callout â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€â”€ Apple-to-apple comparison table â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
    head: [['Category', 'Our Should-Cost', 'Supplier Quote', 'Gap (â‚¬)', 'Gap (%)', 'Flag']],
    body: [
      ...compareResult.by_category.map(cat => [
        cat.category.replace(/_/g, ' '),
        fmtEur(cat.our_total),
        fmtEur(cat.supplier_total),
        (cat.delta_eur > 0 ? '+' : '') + fmtEur(cat.delta_eur),
        (cat.delta_pct > 0 ? '+' : '') + cat.delta_pct.toFixed(1) + '%',
        cat.diverges ? 'âš  >15%' : 'âœ“',
      ]),
      [
        'TOTAL',
        'â€”',
        'â€”',
        (compareResult.total_gap_eur > 0 ? '+' : '') + fmtEur(compareResult.total_gap_eur),
        '',
        compareResult.divergence_flag ? 'âš  Divergence' : 'âœ“ OK',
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
        data.cell.styles.textColor = val.startsWith('âš ') ? [180, 83, 9] : [22, 101, 52]
      }
    },
    alternateRowStyles: { fillColor: [248, 249, 252] },
    margin: { left: 14, right: 14 },
  })

  // â”€â”€â”€ Talking points â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
    addWatermark(doc, 'AI ESTIMATE â€” VERIFY BEFORE USE')
  }

  const safeName = supplierName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30)
  doc.save(`ProqrIQ_Negotiation_${safeName}_${dateStamp}.pdf`)
}

// â”€â”€â”€ Invoice / receipt PDF export â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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
  const fmtDate   = (s: string | null) => s ? new Date(s).toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric' }) : 'â€”'

  // â”€â”€â”€ Header â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€â”€ Billed to â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  doc.setTextColor(0, 0, 0)
  doc.setFontSize(10)
  doc.setFont('helvetica', 'bold')
  doc.text('Billed to', 14, 58)
  doc.setFont('helvetica', 'normal')
  doc.text(userEmail ?? 'â€”', 14, 65)

  // â”€â”€â”€ Issued by â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  doc.setFont('helvetica', 'bold')
  doc.text('Issued by', 120, 58)
  doc.setFont('helvetica', 'normal')
  doc.text('ProqrIQ / Pepperl+Fuchs', 120, 65)
  doc.text('proqriq.vercel.app', 120, 71)

  // â”€â”€â”€ Line item â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  autoTable(doc, {
    startY: 82,
    head: [['Description', 'Period', 'Amount']],
    body: [[
      `ProqrIQ ${tx.plan.charAt(0).toUpperCase() + tx.plan.slice(1)} Plan â€” ${tx.billing_cycle === 'annual' ? 'Annual' : 'Monthly'}`,
      `${fmtDate(tx.period_start)} â†’ ${fmtDate(tx.period_end)}`,
      `â‚¹${amountInr}`,
    ]],
    headStyles: { fillColor: [30, 45, 78], textColor: 255, fontSize: 9, fontStyle: 'bold' },
    styles: { fontSize: 9, cellPadding: 4 },
    columnStyles: { 2: { font: 'courier', halign: 'right', fontStyle: 'bold' } },
    margin: { left: 14, right: 14 },
  })

  // â”€â”€â”€ Total box â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const finalY = (doc as any).lastAutoTable.finalY + 6
  doc.setFillColor(240, 243, 250)
  doc.rect(130, finalY, 66, 16, 'F')
  doc.setFontSize(9)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(30, 45, 78)
  doc.text('Total Paid', 134, finalY + 7)
  doc.setFontSize(13)
  doc.text(`â‚¹${amountInr}`, 192, finalY + 10, { align: 'right' })

  // â”€â”€â”€ Payment details â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  doc.setTextColor(0, 0, 0)
  doc.setFontSize(8)
  doc.setFont('helvetica', 'normal')
  doc.text(`Payment Gateway: ${tx.gateway}`, 14, finalY + 10)
  if (tx.gateway_payment_id) {
    doc.text(`Transaction ID: ${tx.gateway_payment_id}`, 14, finalY + 16)
  }

  // â”€â”€â”€ Footer note â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  doc.setFontSize(7.5)
  doc.setTextColor(140, 140, 140)
  doc.text('This is a system-generated receipt. For billing queries contact support@proqriq.com', 14, 270)
  doc.text(`Generated: ${dateStamp} Â· Report ID: ${reportId}${userEmail ? ` Â· ${userEmail}` : ''}`, 14, 275)

  doc.save(`ProqrIQ_Invoice_${reportId}_${dateStamp}.pdf`)
}
