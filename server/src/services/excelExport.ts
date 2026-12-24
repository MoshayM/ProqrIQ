import ExcelJS from 'exceljs'
import { eq, and, isNull } from 'drizzle-orm'
import {
  db,
  quotations,
  costLines,
  cycleTimeSteps,
  materialBreakdowns,
  assumptions,
  valueEngineering,
  costingBatches,
  batchItems,
  parts,
  assemblyComponents,
} from '../db/index'

// â”€â”€â”€ Brand colours â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const NAVY   = '1B2A4A'  // header background
const ORANGE = 'E8611A'  // total / accent rows
const WHITE  = 'FFFFFF'
const LIGHT_GREY = 'F5F7FA'
const MID_GREY   = 'D0D7E3'

// â”€â”€â”€ Tier labels â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const TIER_LABELS: Record<number, string> = {
  1: 'T1 â€“ KB Direct',
  2: 'T2 â€“ KB Interpolated',
  3: 'T3 â€“ Regional Rate',
  4: 'T4 â€“ Industry Benchmark',
  5: 'T5 â€“ AI Estimate',
}

// â”€â”€â”€ Shared style helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function headerCell(cell: ExcelJS.Cell, text: string): void {
  cell.value = text
  cell.font = { bold: true, color: { argb: WHITE }, name: 'Calibri', size: 11 }
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }
  cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
  cell.border = {
    bottom: { style: 'thin', color: { argb: MID_GREY } },
  }
}

function totalCell(cell: ExcelJS.Cell, value: unknown, bold = true): void {
  cell.value = value as ExcelJS.CellValue
  cell.font = { bold, color: { argb: WHITE }, name: 'Calibri', size: 11 }
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ORANGE } }
  cell.alignment = { vertical: 'middle' }
}

function dataCell(cell: ExcelJS.Cell, value: unknown, altRow = false): void {
  cell.value = value as ExcelJS.CellValue
  cell.font = { name: 'Calibri', size: 10 }
  cell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: altRow ? LIGHT_GREY : WHITE },
  }
  cell.alignment = { vertical: 'middle', wrapText: false }
}

function setColWidths(sheet: ExcelJS.Worksheet, widths: number[]): void {
  widths.forEach((w, i) => {
    sheet.getColumn(i + 1).width = w
  })
}

function addRow(
  sheet: ExcelJS.Worksheet,
  values: unknown[],
  alt: boolean,
): ExcelJS.Row {
  const row = sheet.addRow(values)
  row.eachCell((cell, _col) => {
    dataCell(cell, cell.value, alt)
  })
  return row
}

function eur(val: number | null | undefined): string {
  if (val == null) return '—'
  return `â‚¬${val.toFixed(2)}`
}

function pct(val: number | null | undefined): string {
  if (val == null) return '—'
  return `${val.toFixed(1)}%`
}

function validity30(): string {
  const d = new Date()
  d.setDate(d.getDate() + 30)
  return d.toISOString().slice(0, 10)
}

// â”€â”€â”€ Load full quote data â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

async function loadQuoteData(quotationId: string) {
  const quotation = await db.query.quotations.findFirst({
    where: eq(quotations.id, quotationId),
  })
  if (!quotation) throw new Error(`Quotation ${quotationId} not found`)

  const part = quotation.part_id
    ? await db.query.parts.findFirst({ where: eq(parts.id, quotation.part_id) })
    : null

  const costLinesData = await db
    .select()
    .from(costLines)
    .where(eq(costLines.quotation_id, quotationId))
    .orderBy(costLines.display_order)

  const cycleTimeData = await db
    .select()
    .from(cycleTimeSteps)
    .where(eq(cycleTimeSteps.quotation_id, quotationId))
    .orderBy(cycleTimeSteps.step_number)

  const materialData = await db
    .select()
    .from(materialBreakdowns)
    .where(eq(materialBreakdowns.quotation_id, quotationId))

  const assumptionsData = await db
    .select()
    .from(assumptions)
    .where(eq(assumptions.quotation_id, quotationId))

  const veData = await db
    .select()
    .from(valueEngineering)
    .where(eq(valueEngineering.quotation_id, quotationId))

  return { quotation, part, costLinesData, cycleTimeData, materialData, assumptionsData, veData }
}

// â”€â”€â”€ Build single-quote workbook â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

async function buildQuoteWorkbook(
  wb: ExcelJS.Workbook,
  quotationId: string,
  sheetPrefix = '',
): Promise<void> {
  const { quotation, part, costLinesData, cycleTimeData, materialData, assumptionsData, veData } =
    await loadQuoteData(quotationId)

  type ExcelMatEdit  = { quantity_kg: number; scrap_pct: number; price_per_kg_eur: number; scrap_recovery_eur_kg: number }
  type ExcelStepEdit = { machine_rate_eur_hr: number; labour_rate_eur_hr: number; cycle_time_min: number; setup_time_min: number; tooling_cost_eur: number }
  type ExcelOhEdit   = { overhead_pct: number; burden_pct: number; qc_pct: number }
  type ExcelOverrides = { mat_edits?: ExcelMatEdit[]; step_edits?: ExcelStepEdit[]; oh_edit?: ExcelOhEdit; margin_pct?: number; final_total_eur?: number; final_price_eur?: number } | null
  let overrides: ExcelOverrides = null
  try {
    const raw = (quotation as any).costing_overrides_json
    if (raw) overrides = JSON.parse(raw)
  } catch { /* ignore */ }

  const effectiveDirectTotal = overrides?.final_total_eur ?? quotation.overall_cost_eur ?? 0
  const effectiveMarginPct   = overrides?.margin_pct ?? 16
  const effectiveFinalPrice  = overrides?.final_price_eur ?? (effectiveDirectTotal * (1 + effectiveMarginPct / 100))
  const isAdjusted           = !!(overrides?.final_total_eur)
  const marginAmt            = effectiveDirectTotal * effectiveMarginPct / 100

  const prefix    = sheetPrefix ? `${sheetPrefix} â€“ ` : ''
  const partLabel = part?.part_name ?? `Quote ${quotationId.slice(0, 8)}`

  const GOLD_ARGB   = 'FFF3E0'
  const BLUE_ARGB   = '1D4ED8'
  const PURPLE_ARGB = '6B21A8'
  const GREEN_ARGB  = '065F46'
  const CAT_ARGB: Record<string, string> = {
    material: BLUE_ARGB, manufacturing: NAVY, overheads: PURPLE_ARGB, special_direct: GREEN_ARGB,
  }

  function sectionHdr(sheet: ExcelJS.Worksheet, text: string, cols: number): void {
    const r = sheet.addRow([text, ...Array(cols - 1).fill('')])
    sheet.mergeCells(`A${r.number}:${String.fromCharCode(64 + cols)}${r.number}`)
    const c = sheet.getCell(`A${r.number}`)
    c.font = { bold: true, size: 11, color: { argb: WHITE }, name: 'Calibri' }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }
    c.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 }
    r.height = 20
  }

  function goldRow(sheet: ExcelJS.Worksheet, values: unknown[]): void {
    const r = sheet.addRow(values)
    r.eachCell(cell => {
      dataCell(cell, cell.value, false)
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GOLD_ARGB } }
    })
    r.height = 16
  }

  function totalFor(sheet: ExcelJS.Worksheet, values: unknown[]): void {
    const r = sheet.addRow(values)
    r.eachCell(cell => totalCell(cell, cell.value))
    r.height = 20
  }

  // â”€â”€ Tab 1: Dashboard â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const dash = wb.addWorksheet(`${prefix}Dashboard`)
  setColWidths(dash, [22, 32, 4, 24, 20])

  dash.mergeCells('A1:E1')
  const t1 = dash.getCell('A1')
  t1.value = 'ProqrIQ | Cost Engineering Report'
  t1.font = { bold: true, size: 16, color: { argb: WHITE }, name: 'Calibri' }
  t1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }
  t1.alignment = { horizontal: 'center', vertical: 'middle' }
  dash.getRow(1).height = 36

  dash.mergeCells('A2:E2')
  const t2 = dash.getCell('A2')
  t2.value = partLabel
  t2.font = { bold: true, size: 13, name: 'Calibri', color: { argb: WHITE } }
  t2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ORANGE } }
  t2.alignment = { horizontal: 'center', vertical: 'middle' }
  dash.getRow(2).height = 24

  dash.mergeCells('A3:B3')
  const ldH = dash.getCell('A3')
  ldH.value = 'Part Details'
  ldH.font = { bold: true, size: 10, color: { argb: WHITE }, name: 'Calibri' }
  ldH.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }
  ldH.alignment = { horizontal: 'center', vertical: 'middle' }
  dash.mergeCells('D3:E3')
  const rdH = dash.getCell('D3')
  rdH.value = 'Pricing Summary'
  rdH.font = { bold: true, size: 10, color: { argb: WHITE }, name: 'Calibri' }
  rdH.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ORANGE } }
  rdH.alignment = { horizontal: 'center', vertical: 'middle' }
  dash.getRow(3).height = 20

  const leftKV: Array<[string, string | number | null]> = [
    ['Part Name',        part?.part_name             ?? '—'],
    ['Part Number',      part?.part_number            ?? '—'],
    ['Drawing Number',   part?.drawing_number         ?? '—'],
    ['Commodity Type',   part?.commodity_type         ?? '—'],
    ['Material Grade',   part?.material_grade         ?? '—'],
    ['Process',          part?.manufacturing_process  ?? '—'],
    ['Annual Volume',    quotation.annual_volume      ?? '—'],
    ['Lot Size',         quotation.lot_size           ?? '—'],
    ['Procurement Type', quotation.procurement_type   ?? '—'],
    ['Supplier Country', quotation.supplier_country   ?? '—'],
    ['Routing Path',     quotation.routing_path       ?? '—'],
    ['Quote Status',     quotation.status             ?? '—'],
  ]
  const rightKV: Array<[string, string | number | null]> = [
    ['Confidence Score', pct(quotation.confidence_score)],
    ['KB Coverage',      pct(quotation.kb_coverage_pct)],
    ['Cost Basis',       isAdjusted ? 'Override-Adjusted' : 'AI Estimate'],
    ['', ''],
    ['Overall Direct Cost', eur(effectiveDirectTotal)],
    ['One-Time Cost',    eur(quotation.one_time_cost_eur)],
    ['Margin %',         pct(effectiveMarginPct)],
    ['Margin Amount',    eur(marginAmt)],
    ['', ''],
    ['FINAL PRICE',      eur(effectiveFinalPrice)],
    ['Quote Validity',   validity30()],
    ['Generated',        new Date().toISOString().slice(0, 10)],
  ]

  const maxRows = Math.max(leftKV.length, rightKV.length)
  for (let i = 0; i < maxRows; i++) {
    const r = dash.addRow([
      leftKV[i]?.[0] ?? '', leftKV[i]?.[1] ?? '',
      '',
      rightKV[i]?.[0] ?? '', rightKV[i]?.[1] ?? '',
    ])
    r.height = 18
    const alt = i % 2 === 0
    const [lk, lv, rk, rv] = [leftKV[i]?.[0], leftKV[i]?.[1], rightKV[i]?.[0], rightKV[i]?.[1]]

    if (lk) {
      r.getCell(1).font = { bold: true, name: 'Calibri', size: 10 }
      r.getCell(2).font = { name: 'Calibri', size: 10 }
      r.getCell(1).fill = r.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: alt ? LIGHT_GREY : WHITE } }
    }
    if (rk === 'FINAL PRICE') {
      r.getCell(4).font = r.getCell(5).font = { bold: true, name: 'Calibri', size: 11, color: { argb: WHITE } }
      r.getCell(4).fill = r.getCell(5).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ORANGE } }
    } else if (rk) {
      r.getCell(4).font = { bold: true, name: 'Calibri', size: 10 }
      r.getCell(5).font = { name: 'Calibri', size: 10 }
      r.getCell(4).fill = r.getCell(5).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: alt ? LIGHT_GREY : WHITE } }
    }
    void lv; void rv
  }

  // â”€â”€ Tab 2: Cost Breakdown â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const cb = wb.addWorksheet(`${prefix}Cost Breakdown`)
  setColWidths(cb, [20, 42, 16, 16, 24, 10])

  cb.mergeCells('A1:F1')
  const cbT = cb.getCell('A1')
  cbT.value = `Cost Breakdown — ${partLabel}${isAdjusted ? ' (Override-Adjusted)' : ''}`
  cbT.font = { bold: true, size: 13, color: { argb: WHITE }, name: 'Calibri' }
  cbT.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }
  cbT.alignment = { horizontal: 'center', vertical: 'middle' }
  cb.getRow(1).height = 26

  const cbHdr = cb.addRow(['Category', 'Item', 'Cost (EUR)', 'One-Time (EUR)', 'Source Tier', 'Assumed?'])
  cbHdr.eachCell(cell => headerCell(cell, String(cell.value ?? '')))
  cbHdr.height = 20

  const CATS = ['material', 'manufacturing', 'overheads', 'special_direct']
  let cbAlt = false

  CATS.forEach(cat => {
    const lines = costLinesData.filter(l => (l.category ?? '').toLowerCase() === cat)
    if (!lines.length) return
    const catR = cb.addRow([cat.toUpperCase().replace('_', ' ')])
    cb.mergeCells(`A${catR.number}:F${catR.number}`)
    const catC = cb.getCell(`A${catR.number}`)
    catC.font = { bold: true, size: 10, color: { argb: WHITE }, name: 'Calibri' }
    catC.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: CAT_ARGB[cat] ?? NAVY } }
    catC.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 }
    catR.height = 18
    lines.forEach(line => {
      const r = cb.addRow([
        line.category ?? '—',
        line.sub_item ?? '—',
        line.cost_eur ?? 0,
        0,
        TIER_LABELS[line.source_tier] ?? `T${line.source_tier}`,
        line.is_assumed ? 'Yes' : 'No',
      ])
      r.eachCell(cell => dataCell(cell, cell.value, cbAlt))
      r.height = 16
      cbAlt = !cbAlt
    })
  })

  const otherCBLines = costLinesData.filter(l => !CATS.includes((l.category ?? '').toLowerCase()))
  if (otherCBLines.length) {
    const otherR = cb.addRow(['OTHER'])
    cb.mergeCells(`A${otherR.number}:F${otherR.number}`)
    const oC = cb.getCell(`A${otherR.number}`)
    oC.font = { bold: true, size: 10, color: { argb: WHITE }, name: 'Calibri' }
    oC.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '374151' } }
    otherR.height = 18
    otherCBLines.forEach(line => {
      const r = cb.addRow([line.category ?? '—', line.sub_item ?? '—', line.cost_eur ?? 0, 0, TIER_LABELS[line.source_tier] ?? `T${line.source_tier}`, line.is_assumed ? 'Yes' : 'No'])
      r.eachCell(cell => dataCell(cell, cell.value, cbAlt))
      cbAlt = !cbAlt
    })
  }

  const cbTot = cb.addRow(['', isAdjusted ? 'TOTAL (Override-Adjusted)' : 'TOTAL', effectiveDirectTotal, '', '', ''])
  cbTot.eachCell(cell => totalCell(cell, cell.value))
  cbTot.height = 22

  // â”€â”€ Tab 3: Material Detail â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const matSheet = wb.addWorksheet(`${prefix}Material Detail`)
  setColWidths(matSheet, [44, 18, 18, 18, 18])

  matSheet.mergeCells('A1:E1')
  const matT = matSheet.getCell('A1')
  matT.value = `Material Cost Detail — ${partLabel}`
  matT.font = { bold: true, size: 13, color: { argb: WHITE }, name: 'Calibri' }
  matT.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }
  matT.alignment = { horizontal: 'center', vertical: 'middle' }
  matSheet.getRow(1).height = 26

  const effMatData = overrides?.mat_edits?.length
    ? overrides.mat_edits.map((m, i) => ({
        name: materialData[i]?.material_name ?? `Material ${i + 1}`,
        grade: materialData[i]?.grade ?? '',
        qty: m.quantity_kg, scrapPct: m.scrap_pct, rate: m.price_per_kg_eur, recovery: m.scrap_recovery_eur_kg,
      }))
    : materialData.map(m => ({
        name: m.material_name, grade: m.grade ?? '',
        qty: m.weight_per_part_kg ?? 0,
        scrapPct: m.scrap_factor ? (m.scrap_factor - 1) * 100 : 5,
        rate: m.price_per_kg_eur ?? 0, recovery: 0,
      }))

  effMatData.forEach(m => {
    const gross = m.qty * (1 + m.scrapPct / 100)
    const scrapWt = gross - m.qty
    const purchase = gross * m.rate
    const credit = scrapWt * m.recovery
    const netCost = purchase - credit

    sectionHdr(matSheet, `${m.name}${m.grade ? ` (${m.grade})` : ''}`, 5)

    const colH = matSheet.addRow(['Parameter', 'Value', 'Unit', 'Formula', 'Amount (EUR)'])
    colH.eachCell(cell => headerCell(cell, String(cell.value ?? '')))
    colH.height = 18

    const matRows: Array<[string, string, string, string, string]> = [
      ['Net weight',                    m.qty.toFixed(3),                         'kg',    'As specified',                                           ''],
      [`Scrap allowance (${m.scrapPct.toFixed(1)}%)`, (m.qty * m.scrapPct / 100).toFixed(3), 'kg', `${m.qty.toFixed(3)} Ã— ${(m.scrapPct/100).toFixed(3)}`, ''],
      ['Gross weight',                  gross.toFixed(3),                         'kg',    `${m.qty.toFixed(3)} Ã— (1 + ${m.scrapPct.toFixed(1)}%)`,  ''],
      ['Purchase rate',                 m.rate.toFixed(2),                        'â‚¬/kg',  'From knowledge base',                                    ''],
      ['Purchase cost',                 '',                                        '',      `${gross.toFixed(3)} kg Ã— â‚¬${m.rate.toFixed(2)}/kg`,       purchase.toFixed(2)],
      ...(credit > 0 ? [['Scrap recovery credit', '', '', `${scrapWt.toFixed(3)} kg Ã— â‚¬${m.recovery.toFixed(2)}/kg`, `-${credit.toFixed(2)}`] as [string, string, string, string, string]] : []),
      ['NET MATERIAL COST',             '',                                        '',      '',                                                        netCost.toFixed(2)],
    ]

    matRows.forEach((rowData, ri) => {
      const isNet  = rowData[0] === 'NET MATERIAL COST'
      const isCalc = rowData[4] !== '' && !isNet
      if (isNet) {
        totalFor(matSheet, rowData)
      } else if (isCalc) {
        goldRow(matSheet, rowData)
      } else {
        addRow(matSheet, rowData, ri % 2 === 0)
      }
    })
    matSheet.addRow([])
  })

  // â”€â”€ Tab 4: Manufacturing Detail â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const mfgSheet = wb.addWorksheet(`${prefix}Manufacturing Detail`)
  setColWidths(mfgSheet, [44, 18, 18, 18, 18])

  mfgSheet.mergeCells('A1:E1')
  const mfgT = mfgSheet.getCell('A1')
  mfgT.value = `Manufacturing Cost Detail — ${partLabel}`
  mfgT.font = { bold: true, size: 13, color: { argb: WHITE }, name: 'Calibri' }
  mfgT.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }
  mfgT.alignment = { horizontal: 'center', vertical: 'middle' }
  mfgSheet.getRow(1).height = 26

  const effStepData = overrides?.step_edits?.length
    ? overrides.step_edits.map((s, i) => ({
        name: cycleTimeData[i]?.process_name ?? `Step ${i + 1}`,
        machine: cycleTimeData[i]?.machine_model ?? '',
        ctMin: s.cycle_time_min, mRate: s.machine_rate_eur_hr,
        lRate: s.labour_rate_eur_hr, tooling: s.tooling_cost_eur, setup: s.setup_time_min,
      }))
    : cycleTimeData.map(s => ({
        name: s.process_name, machine: s.machine_model ?? '',
        ctMin: s.machine_cycle_time_min ?? 0,
        mRate: s.machine_rate_per_hr ?? 0,
        lRate: s.labour_rate_per_hr  ?? 0,
        tooling: s.total_cost_per_part ?? 0,
        setup: s.machine_setup_time_min ?? 0,
      }))

  effStepData.forEach((step, idx) => {
    const ctHr     = step.ctMin / 60
    const machCost = step.mRate * ctHr
    const labCost  = step.lRate  * ctHr
    const stepTotal = machCost + labCost + step.tooling

    sectionHdr(mfgSheet, `Step ${idx + 1}: ${step.name}${step.machine ? ` — ${step.machine}` : ''}`, 5)

    const colH = mfgSheet.addRow(['Parameter', 'Value', 'Unit', 'Formula', 'Amount (EUR)'])
    colH.eachCell(cell => headerCell(cell, String(cell.value ?? '')))
    colH.height = 18

    const stepRows: Array<[string, string, string, string, string]> = [
      ['Machine rate', step.mRate.toFixed(0), 'â‚¬/hr', 'From knowledge base', ''],
      ['Labour rate',  step.lRate.toFixed(0),  'â‚¬/hr', 'From knowledge base', ''],
      ['Cycle time',   step.ctMin.toFixed(3),  'min',  `${step.ctMin.toFixed(3)} / 60 = ${ctHr.toFixed(5)} hr`, ''],
      ['Machine cost', '', '', `â‚¬${step.mRate.toFixed(0)}/hr Ã— ${ctHr.toFixed(5)} hr`, machCost.toFixed(2)],
      ['Labour cost',  '', '', `â‚¬${step.lRate.toFixed(0)}/hr Ã— ${ctHr.toFixed(5)} hr`, labCost.toFixed(2)],
      ...(step.tooling > 0 ? [['Tooling (amortised NRE)', '', 'â‚¬', 'As specified', step.tooling.toFixed(2)] as [string, string, string, string, string]] : []),
      ...(step.setup > 0 ? [['Setup time', step.setup.toFixed(1), 'min', '', ''] as [string, string, string, string, string]] : []),
      ['STEP TOTAL', '', '', '', stepTotal.toFixed(2)],
    ]

    stepRows.forEach((rowData, ri) => {
      const isTotal = rowData[0] === 'STEP TOTAL'
      const isCalc  = rowData[4] !== '' && !isTotal
      if (isTotal) {
        totalFor(mfgSheet, rowData)
      } else if (isCalc) {
        goldRow(mfgSheet, rowData)
      } else {
        addRow(mfgSheet, rowData, ri % 2 === 0)
      }
    })
    mfgSheet.addRow([])
  })

  // â”€â”€ Tab 5: Overhead & Summary â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const ohSheet = wb.addWorksheet(`${prefix}Overhead & Summary`)
  setColWidths(ohSheet, [36, 18, 14, 18, 14])

  ohSheet.mergeCells('A1:E1')
  const ohT = ohSheet.getCell('A1')
  ohT.value = `Overhead & Cost Summary — ${partLabel}`
  ohT.font = { bold: true, size: 13, color: { argb: WHITE }, name: 'Calibri' }
  ohT.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }
  ohT.alignment = { horizontal: 'center', vertical: 'middle' }
  ohSheet.getRow(1).height = 26

  const ohHdr = ohSheet.addRow(['Overhead Component', 'Base (EUR)', 'Rate %', 'Amount (EUR)', ''])
  ohHdr.eachCell(cell => headerCell(cell, String(cell.value ?? '')))
  ohHdr.height = 20

  const matSubtotal = overrides?.mat_edits
    ? overrides.mat_edits.reduce((s, m) => {
        const gross = m.quantity_kg * (1 + m.scrap_pct / 100)
        return s + gross * m.price_per_kg_eur - (gross - m.quantity_kg) * m.scrap_recovery_eur_kg
      }, 0)
    : costLinesData.filter(l => l.category === 'material').reduce((s, l) => s + (l.cost_eur ?? 0), 0)

  const mfgSubtotal = overrides?.step_edits
    ? overrides.step_edits.reduce((s, e) => {
        const ctHr = e.cycle_time_min / 60
        return s + (e.machine_rate_eur_hr + e.labour_rate_eur_hr) * ctHr + e.tooling_cost_eur
      }, 0)
    : costLinesData.filter(l => l.category === 'manufacturing').reduce((s, l) => s + (l.cost_eur ?? 0), 0)

  const oh = overrides?.oh_edit
  let ohTotal = 0

  if (oh) {
    const ohRows: Array<[string, string, string, string]> = [
      ['Factory overhead', eur(mfgSubtotal), `${oh.overhead_pct.toFixed(1)}%`, eur(mfgSubtotal * oh.overhead_pct / 100)],
      ['Burden / facility', eur(mfgSubtotal), `${oh.burden_pct.toFixed(1)}%`,  eur(mfgSubtotal * oh.burden_pct   / 100)],
      ['QC / inspection',   eur(mfgSubtotal), `${oh.qc_pct.toFixed(1)}%`,      eur(mfgSubtotal * oh.qc_pct       / 100)],
    ]
    ohRows.forEach(([label, base, rate, amount], i) => {
      addRow(ohSheet, [label, base, rate, amount, ''], i % 2 === 0)
      ohTotal += mfgSubtotal * parseFloat(rate) / 100
    })
  } else {
    costLinesData.filter(l => l.category === 'overheads').forEach((line, i) => {
      addRow(ohSheet, [line.sub_item ?? '—', '—', '—', eur(line.cost_eur), ''], i % 2 === 0)
      ohTotal += line.cost_eur ?? 0
    })
  }

  totalFor(ohSheet, ['Total Overhead', '', '', eur(ohTotal), ''])
  ohSheet.addRow([])

  sectionHdr(ohSheet, 'Cost Summary', 5)
  const sumHdr2 = ohSheet.addRow(['Component', 'Amount (EUR)', '', '', ''])
  sumHdr2.eachCell(cell => headerCell(cell, String(cell.value ?? '')))
  sumHdr2.height = 18

  const specialTotal = costLinesData.filter(l => l.category === 'special_direct').reduce((s, l) => s + (l.cost_eur ?? 0), 0)
  const sumData: Array<[string, string, boolean]> = [
    ['Material', eur(matSubtotal), false],
    ['Manufacturing (direct)', eur(mfgSubtotal), false],
    ['Overhead', eur(ohTotal), false],
    ...(specialTotal > 0 ? [['Special Direct', eur(specialTotal), false] as [string, string, boolean]] : []),
    ['Direct Total', eur(effectiveDirectTotal), true],
    [`Margin (${effectiveMarginPct.toFixed(1)}%)`, eur(marginAmt), false],
  ]

  sumData.forEach(([label, amount, isBold], i) => {
    if (isBold) {
      const r = ohSheet.addRow([label, amount, '', '', ''])
      r.eachCell(cell => {
        dataCell(cell, cell.value, false)
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'E8F0FE' } }
        cell.font = { bold: true, name: 'Calibri', size: 10 }
      })
      r.height = 18
    } else {
      addRow(ohSheet, [label, amount, '', '', ''], i % 2 === 0)
    }
  })

  totalFor(ohSheet, ['FINAL PRICE', eur(effectiveFinalPrice), '', '', ''])

  // â”€â”€ Tab 6: Assumptions â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const asmSheet = wb.addWorksheet(`${prefix}Assumptions`)
  setColWidths(asmSheet, [32, 36, 10, 24, 14])

  asmSheet.mergeCells('A1:E1')
  const asmT = asmSheet.getCell('A1')
  asmT.value = `Assumptions & Knowledge Base Coverage — ${partLabel}`
  asmT.font = { bold: true, size: 13, color: { argb: WHITE }, name: 'Calibri' }
  asmT.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }
  asmT.alignment = { horizontal: 'center', vertical: 'middle' }
  asmSheet.getRow(1).height = 26

  const confR = asmSheet.addRow([
    `AI Confidence: ${pct(quotation.confidence_score)}  |  KB Coverage: ${pct(quotation.kb_coverage_pct)}  |  Basis: ${isAdjusted ? 'Override-Adjusted' : 'AI Estimate'}`,
    '', '', '', '',
  ])
  asmSheet.mergeCells(`A${confR.number}:E${confR.number}`)
  const confC = asmSheet.getCell(`A${confR.number}`)
  confC.font = { bold: true, name: 'Calibri', size: 10, color: { argb: WHITE } }
  confC.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ORANGE } }
  confC.alignment = { horizontal: 'center', vertical: 'middle' }
  confR.height = 20

  asmSheet.addRow([])

  const asmHdr = asmSheet.addRow(['Parameter', 'Value Used', 'Tier', 'Basis', 'Confidence Impact'])
  asmHdr.eachCell(cell => headerCell(cell, String(cell.value ?? '')))
  asmHdr.height = 20

  assumptionsData.forEach((a, i) => {
    addRow(asmSheet, [
      a.param_name,
      a.value_used ?? '—',
      a.source_tier ? TIER_LABELS[a.source_tier] ?? `T${a.source_tier}` : '—',
      a.basis ?? '—',
      a.confidence_impact ?? '—',
    ], i % 2 === 0)
  })

  asmSheet.addRow([])

  if (veData.length > 0) {
    sectionHdr(asmSheet, 'Value Engineering Opportunities', 5)
    const veHdr = asmSheet.addRow(['Title', 'Description', 'Save % Min', 'Save % Max', 'Status'])
    veHdr.eachCell(cell => headerCell(cell, String(cell.value ?? '')))
    veData.forEach((ve, i) => {
      addRow(asmSheet, [ve.title, ve.description, ve.saving_pct_min ?? '—', ve.saving_pct_max ?? '—', ve.status ?? 'open'], i % 2 === 0)
    })
    asmSheet.addRow([])
  }

  sectionHdr(asmSheet, 'Source Tier Legend', 5)
  Object.entries(TIER_LABELS).forEach(([tier, label], i) => {
    addRow(asmSheet, [`Tier ${tier}`, label, '', '', ''], i % 2 === 0)
  })

  asmSheet.addRow([])
  sectionHdr(asmSheet, 'Terms & Conditions', 5)

  const tcLines = [
    'This report is generated by ProqrIQ AI for Pepperl+Fuchs internal use only.',
    'Costs are estimates based on AI analysis and should-cost modelling. Actual costs may vary.',
    'This report is confidential and subject to review before client disclosure.',
    `Report valid for 30 days from generation date (${new Date().toISOString().slice(0, 10)}).`,
    isAdjusted ? 'Costs reflect user-confirmed overrides from the Cost Calculation Detail section.' : 'Costs are AI-estimated values from the ProqrIQ knowledge base.',
  ]
  tcLines.forEach((line, i) => {
    const r = asmSheet.addRow([`${i + 1}. ${line}`, '', '', '', ''])
    asmSheet.mergeCells(`A${r.number}:E${r.number}`)
    r.getCell(1).font = { name: 'Calibri', size: 9 }
    r.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F3F4F6' } }
    r.height = 14
  })
}

// â”€â”€â”€ exportQuoteToExcel â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function exportQuoteToExcel(quotationId: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'ProqrIQ'
  wb.created = new Date()
  wb.modified = new Date()

  await buildQuoteWorkbook(wb, quotationId)

  const buffer = await wb.xlsx.writeBuffer()
  return Buffer.from(buffer)
}

// â”€â”€â”€ exportBatchToExcel â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function exportBatchToExcel(batchId: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'ProqrIQ'
  wb.created = new Date()

  // â”€â”€ Sheet 1: Batch summary â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const batch = await db.query.costingBatches.findFirst({
    where: eq(costingBatches.id, batchId),
  })
  if (!batch) throw new Error(`Batch ${batchId} not found`)

  const summarySheet = wb.addWorksheet('Batch Summary')
  setColWidths(summarySheet, [28, 40])

  summarySheet.mergeCells('A1:B1')
  const titleCell = summarySheet.getCell('A1')
  titleCell.value = `ProqrIQ — Batch Export: ${batch.name}`
  titleCell.font = { bold: true, size: 14, color: { argb: WHITE }, name: 'Calibri' }
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' }
  summarySheet.getRow(1).height = 30

  const batchKv: Array<[string, string | number | null]> = [
    ['Batch Name', batch.name],
    ['Batch Type', batch.batch_type],
    ['Status', batch.status],
    ['Total Items', batch.total_items ?? 0],
    ['Completed', batch.completed_items ?? 0],
    ['Failed', batch.failed_items ?? 0],
    ['Needs Clarification', batch.clarification_items ?? 0],
    ['Created At', batch.created_at ?? '—'],
    ['Started At', batch.started_at ?? '—'],
    ['Completed At', batch.completed_at ?? '—'],
  ]

  batchKv.forEach(([k, v], i) => {
    const row = summarySheet.addRow([k, v])
    row.eachCell((cell) => dataCell(cell, cell.value, i % 2 === 0))
  })

  // â”€â”€ Per-item sheets â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const items = await db
    .select()
    .from(batchItems)
    .where(and(eq(batchItems.batch_id, batchId), eq(batchItems.status, 'completed')))
    .orderBy(batchItems.sort_order)

  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (!item.quotation_id) continue
    const label = `Item ${i + 1}`
    try {
      await buildQuoteWorkbook(wb, item.quotation_id, label)
    } catch (_err) {
      // If a child quote fails to load, add a placeholder sheet
      const errSheet = wb.addWorksheet(`${label} â€“ Error`)
      errSheet.addRow([`Could not load quote for item: ${item.part_name}`])
    }
  }

  const buffer = await wb.xlsx.writeBuffer()
  return Buffer.from(buffer)
}

// â”€â”€â”€ exportAssemblyToExcel â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function exportAssemblyToExcel(assemblyId: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'ProqrIQ'
  wb.created = new Date()

  // Load assembly quotation
  const assembly = await db.query.quotations.findFirst({
    where: and(eq(quotations.id, assemblyId), isNull(quotations.deleted_at)),
  })
  if (!assembly) throw new Error(`Assembly ${assemblyId} not found`)

  const assemblyPart = assembly.part_id
    ? await db.query.parts.findFirst({ where: eq(parts.id, assembly.part_id) })
    : null

  // â”€â”€ Sheet 1: Rollup summary â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const rollupSheet = wb.addWorksheet('Assembly Rollup')
  setColWidths(rollupSheet, [30, 40])

  rollupSheet.mergeCells('A1:B1')
  const titleCell = rollupSheet.getCell('A1')
  titleCell.value = `ProqrIQ — Assembly: ${assemblyPart?.part_name ?? assemblyId}`
  titleCell.font = { bold: true, size: 14, color: { argb: WHITE }, name: 'Calibri' }
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' }
  rollupSheet.getRow(1).height = 30

  const rollup = assembly.rollup_json ? JSON.parse(assembly.rollup_json) : null

  const rollupKv: Array<[string, string | number | null]> = [
    ['Assembly ID', assemblyId],
    ['Part Name', assemblyPart?.part_name ?? '—'],
    ['Status', assembly.status],
    ['Total Components', rollup?.total_components ?? '—'],
    ['Costed Components', rollup?.costed_components ?? '—'],
    ['Purchased Components', rollup?.purchased_components ?? '—'],
    ['Uncosted Components', rollup?.uncosted_components ?? '—'],
    ['', ''],
    ['Component Sub-total (EUR)', eur(rollup?.subtotal_component_cost_eur)],
    ['Purchased Sub-total (EUR)', eur(rollup?.subtotal_purchased_cost_eur)],
    ['Assembly Ops (EUR)', eur((assembly.overall_cost_eur ?? 0) - (rollup?.subtotal_component_cost_eur ?? 0) - (rollup?.subtotal_purchased_cost_eur ?? 0))],
    ['Overall Cost (EUR)', eur(assembly.overall_cost_eur)],
    ['Final Price (EUR, incl. margin)', eur(assembly.final_price_eur)],
    ['Margin %', pct(assembly.margin_pct)],
    ['Confidence Score', pct(assembly.confidence_score)],
  ]

  rollupKv.forEach(([k, v], i) => {
    const row = rollupSheet.addRow([k, v])
    row.eachCell((cell) => dataCell(cell, cell.value, i % 2 === 0))
    if (k === 'Final Price (EUR, incl. margin)' || k === 'Overall Cost (EUR)') {
      totalCell(row.getCell(2), v)
    }
  })

  // â”€â”€ Sheet 2: BOM â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const bomSheet = wb.addWorksheet('BOM')
  setColWidths(bomSheet, [8, 30, 12, 10, 14, 14, 22, 14])

  const bomHeaders = ['Sort', 'Component / Part', 'Quantity', 'Purchased?', 'Unit Cost EUR', 'Total EUR', 'Quotation ID', 'Source Tier']
  const bomHeaderRow = bomSheet.addRow(bomHeaders)
  bomHeaderRow.eachCell((cell) => headerCell(cell, String(cell.value ?? '')))
  bomHeaderRow.height = 20

  const edges = await db
    .select()
    .from(assemblyComponents)
    .where(eq(assemblyComponents.assembly_quotation_id, assemblyId))
    .orderBy(assemblyComponents.sort_order)

  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i]
    const qty = edge.quantity_per_assembly ?? 1

    let partName = '—'
    let unitCost: number | null = null
    let quoteId = '—'

    if (edge.is_purchased_standard) {
      unitCost = edge.unit_cost_eur
      if (edge.component_part_id) {
        const p = await db.query.parts.findFirst({ where: eq(parts.id, edge.component_part_id) })
        if (p) partName = p.part_name
      } else {
        partName = `Purchased Standard (${edge.id.slice(0, 8)})`
      }
    } else if (edge.component_quotation_id) {
      quoteId = edge.component_quotation_id
      const childQ = await db.query.quotations.findFirst({
        where: eq(quotations.id, edge.component_quotation_id),
      })
      if (childQ) {
        unitCost = childQ.overall_cost_eur
        if (childQ.part_id) {
          const p = await db.query.parts.findFirst({ where: eq(parts.id, childQ.part_id) })
          if (p) partName = p.part_name
        }
      }
    }

    addRow(
      bomSheet,
      [
        edge.sort_order ?? i + 1,
        partName,
        qty,
        edge.is_purchased_standard ? 'Yes' : 'No',
        unitCost ?? '—',
        unitCost != null ? unitCost * qty : '—',
        quoteId,
        edge.unit_cost_source_tier ?? '—',
      ],
      i % 2 === 0,
    )
  }

  // Total row
  const bomTotal = edges.reduce((sum, e) => {
    if (e.unit_cost_eur != null) return sum + e.unit_cost_eur * (e.quantity_per_assembly ?? 1)
    return sum
  }, 0)
  const totalBomRow = bomSheet.addRow(['', 'TOTAL (purchased only)', '', '', '', bomTotal, '', ''])
  totalBomRow.eachCell((cell) => totalCell(cell, cell.value))

  // â”€â”€ Per-child quote sheets â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  let sheetIdx = 1
  for (const edge of edges) {
    if (!edge.is_purchased_standard && edge.component_quotation_id) {
      const childQ = await db.query.quotations.findFirst({
        where: eq(quotations.id, edge.component_quotation_id),
      })
      if (childQ) {
        const label = `Comp ${sheetIdx++}`
        try {
          await buildQuoteWorkbook(wb, edge.component_quotation_id, label)
        } catch (_err) {
          const errSheet = wb.addWorksheet(`${label} â€“ Error`)
          errSheet.addRow([`Could not load child quote ${edge.component_quotation_id}`])
        }
      }
    }
  }

  const buffer = await wb.xlsx.writeBuffer()
  return Buffer.from(buffer)
}
