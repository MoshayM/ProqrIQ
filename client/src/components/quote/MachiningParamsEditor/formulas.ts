// ─── Machining CT Formulas ────────────────────────────────────────────────────
// Pure-function cycle-time calculation for each operation category.
// All inputs are in mm, mm/rev, m/min; outputs are in min (and rpm for display).

export interface ComputedResult {
  n_rpm:              number | null   // rotational speed
  feed_mm_per_min:    number | null   // table / tool feed rate
  ct_min:             number | null   // total cycle time (all ops + tool move)
  ct_sec:             number | null
  num_passes:         number | null   // informational
  torque_nm:          number | null   // estimated torque (milling/turning only)
  error:              string | null
}

type P = Record<string, number | string | undefined>

function num(p: P, key: string, fallback = 0): number {
  const v = p[key]
  if (v == null || v === '') return fallback
  const n = Number(v)
  return isNaN(n) ? fallback : n
}

function safe(result: Partial<ComputedResult>): ComputedResult {
  return {
    n_rpm: null, feed_mm_per_min: null, ct_min: null, ct_sec: null,
    num_passes: null, torque_nm: null, error: null,
    ...result,
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function rpm(vc: number, D: number): number | null {
  if (D <= 0 || vc <= 0) return null
  return (1000 * vc) / (Math.PI * D)
}

function torqueEstimate(vc_m_per_min: number, D_mm: number, shear_mpa: number, ap_mm: number, fz_mm: number): number {
  // Tangential force: Ft ≈ shear_strength × ap × fz (simplified)
  // Torque ≈ Ft × D/2 / 1000
  if (D_mm <= 0) return 0
  const Ft = shear_mpa * ap_mm * fz_mm // N (approximate)
  return (Ft * D_mm) / (2 * 1000)      // Nm
}

// ─── Turning: facing ─────────────────────────────────────────────────────────
// Tool traverses radially; L = (D_max - D_min) / 2
function turning_facing(p: P): ComputedResult {
  const D_max = num(p, 'd_max_mm', 50)
  const D_min = num(p, 'd_min_mm', 0)
  const vc    = num(p, 'vc_m_per_min', 280)
  const fn    = num(p, 'fn_mm_per_rev', 0.35)
  const ops   = Math.max(1, num(p, 'operations', 1))
  const t_mv  = num(p, 'tool_move_time_s', 1)

  if (D_max <= 0) return safe({ error: 'D_max must be > 0' })
  const n = rpm(vc, D_max)
  if (!n) return safe({ error: 'vc or D_max is 0' })

  const L_radial   = Math.abs(D_max - D_min) / 2  // mm
  const vf         = fn * n                        // mm/min
  const ct_per_op  = L_radial > 0 ? L_radial / vf : 0
  const ct_min     = ct_per_op * ops + (t_mv / 60)

  return safe({ n_rpm: n, feed_mm_per_min: vf, ct_min, ct_sec: ct_min * 60, num_passes: 1, torque_nm: 0 })
}

// ─── Turning: longitudinal, perforating ──────────────────────────────────────
// Tool traverses axially; passes = ceil(radial_stock / max_layer_width)
function turning_longitudinal(p: P): ComputedResult {
  const D_max     = num(p, 'd_max_mm', 50)
  const D_min     = num(p, 'd_min_mm', 0)
  const L         = num(p, 'h_length_mm', 50)
  const vc        = num(p, 'vc_m_per_min', 280)
  const fn        = num(p, 'fn_mm_per_rev', 0.35)
  const max_lw    = num(p, 'max_layer_width_mm', 2)
  const ops       = Math.max(1, num(p, 'operations', 1))
  const t_mv      = num(p, 'tool_move_time_s', 1)

  if (D_max <= 0 || L <= 0) return safe({ error: 'D_max and Length must be > 0' })
  const n = rpm(vc, D_max)
  if (!n) return safe({ error: 'vc or D_max is 0' })

  const radial_stock = Math.max(0, (D_max - D_min) / 2)
  const passes       = radial_stock > 0 && max_lw > 0 ? Math.ceil(radial_stock / max_lw) : 1
  const vf           = fn * n
  const ct_per_pass  = vf > 0 ? L / vf : 0
  const ct_min       = ct_per_pass * passes * ops + (t_mv / 60)

  return safe({ n_rpm: n, feed_mm_per_min: vf, ct_min, ct_sec: ct_min * 60, num_passes: passes })
}

// ─── Turning: plunge ──────────────────────────────────────────────────────────
function turning_plunge(p: P): ComputedResult {
  const D_max = num(p, 'd_max_mm', 50)
  const L     = num(p, 'h_length_mm', 10)
  const vc    = num(p, 'vc_m_per_min', 280)
  const fn    = num(p, 'fn_mm_per_rev', 0.20)
  const ops   = Math.max(1, num(p, 'operations', 1))
  const t_mv  = num(p, 'tool_move_time_s', 1)

  if (D_max <= 0 || L <= 0) return safe({ error: 'D_max and Length must be > 0' })
  const n = rpm(vc, D_max)
  if (!n) return safe({ error: 'vc or D_max is 0' })

  const vf    = fn * n
  const ct_min = (vf > 0 ? L / vf : 0) * ops + (t_mv / 60)

  return safe({ n_rpm: n, feed_mm_per_min: vf, ct_min, ct_sec: ct_min * 60, num_passes: 1 })
}

// ─── Turning: threading ───────────────────────────────────────────────────────
// Forward + return per layer
function turning_threading(p: P): ComputedResult {
  const D_max     = num(p, 'd_max_mm', 20)
  const D_min     = num(p, 'd_min_mm', 0)
  const L         = num(p, 'h_length_mm', 20)
  const pitch     = num(p, 'pitch_mm', 2.5)
  const vc        = num(p, 'vc_m_per_min', 280)
  const num_layers= Math.max(1, num(p, 'num_layers', 1))
  const ops       = Math.max(1, num(p, 'operations', 1))
  const t_mv      = num(p, 'tool_move_time_s', 1)

  const D_avg = (D_max + D_min) / 2 || D_max
  if (D_avg <= 0 || L <= 0 || pitch <= 0) return safe({ error: 'D, Length, Pitch must be > 0' })
  const n = rpm(vc, D_avg)
  if (!n) return safe({ error: 'vc or D is 0' })

  // vf = pitch × n (synchronised threading feed)
  const vf    = pitch * n
  // Forward + reverse per layer
  const ct_min = (2 * L * num_layers / vf) * ops + (t_mv / 60)

  return safe({ n_rpm: n, feed_mm_per_min: vf, ct_min, ct_sec: ct_min * 60, num_passes: num_layers })
}

// ─── Milling: face / shoulder / slot / pocket ────────────────────────────────
function face_milling(p: P): ComputedResult {
  const D_tool  = num(p, 'd_tool_mm', 50)
  const z       = Math.max(1, num(p, 'z_teeth', 4))
  const fz      = num(p, 'fz_mm', 0.03)
  const vc      = num(p, 'vc_m_per_min', 160)
  const L       = num(p, 'length_mm', 100)
  const W       = num(p, 'width_mm', 60)
  const depth   = num(p, 'depth_mm', 2)
  const ap_max  = num(p, 'ap_max_mm', 2)
  const cwf_pct = num(p, 'cwf', 80)   // as %
  const shear   = num(p, 'shear_strength_mpa', 1500)
  const ops     = Math.max(1, num(p, 'operations', 1))
  const t_mv    = num(p, 'tool_move_time_s', 1)

  if (D_tool <= 0) return safe({ error: 'Tool diameter must be > 0' })
  const n = rpm(vc, D_tool)
  if (!n) return safe({ error: 'vc or D_tool is 0' })

  const vf          = fz * z * n                          // mm/min
  const ae          = D_tool * (cwf_pct / 100)            // effective radial cut
  const n_w_passes  = ae > 0 ? Math.ceil(W / ae) : 1
  const n_d_passes  = ap_max > 0 ? Math.ceil(depth / ap_max) : 1
  const L_total     = (L + D_tool) * n_w_passes           // approach + exit per pass
  const ct_min      = (vf > 0 ? L_total * n_d_passes / vf : 0) * ops + (t_mv / 60)
  const torque      = torqueEstimate(vc, D_tool, shear, Math.min(depth, ap_max), fz)

  return safe({ n_rpm: n, feed_mm_per_min: vf, ct_min, ct_sec: ct_min * 60, num_passes: n_w_passes * n_d_passes, torque_nm: torque })
}

// ─── Milling: circular operations (pocket, slot, groove) ─────────────────────
function circular_pocket(p: P): ComputedResult {
  const D_tool  = num(p, 'd_tool_mm', 20)
  const z       = Math.max(1, num(p, 'z_teeth', 4))
  const fz      = num(p, 'fz_mm', 0.03)
  const vc      = num(p, 'vc_m_per_min', 160)
  const D_pkt   = num(p, 'diameter_mm', 40)
  const depth   = num(p, 'depth_mm', 10)
  const ap_max  = num(p, 'ap_max_mm', 2)
  const cwf_pct = num(p, 'cwf', 80)
  const ops     = Math.max(1, num(p, 'operations', 1))
  const t_mv    = num(p, 'tool_move_time_s', 1)

  if (D_tool <= 0) return safe({ error: 'Tool diameter must be > 0' })
  const n = rpm(vc, D_tool)
  if (!n) return safe({ error: 'vc or D_tool is 0' })

  const vf        = fz * z * n
  const ae        = D_tool * (cwf_pct / 100)
  // Spiral path approximation: total arc ≈ π×R² / ae
  const R_pkt     = D_pkt / 2
  const path_len  = ae > 0 ? (Math.PI * R_pkt * R_pkt) / ae : 0
  const n_d       = ap_max > 0 ? Math.ceil(depth / ap_max) : 1
  const ct_min    = (vf > 0 ? path_len * n_d / vf : 0) * ops + (t_mv / 60)

  return safe({ n_rpm: n, feed_mm_per_min: vf, ct_min, ct_sec: ct_min * 60, num_passes: n_d })
}

function circular_slot(p: P): ComputedResult {
  const D_tool    = num(p, 'd_tool_mm', 20)
  const z         = Math.max(1, num(p, 'z_teeth', 4))
  const fz        = num(p, 'fz_mm', 0.03)
  const vc        = num(p, 'vc_m_per_min', 160)
  const D_inner   = num(p, 'd_inner_mm', 60)
  const D_outer   = num(p, 'd_outer_mm', 80)
  const depth     = num(p, 'depth_mm', 5)
  const ap_max    = num(p, 'ap_max_mm', 2)
  const cwf_pct   = num(p, 'cwf', 80)
  const angle_deg = num(p, 'covered_angle', 360)
  const ops       = Math.max(1, num(p, 'operations', 1))
  const t_mv      = num(p, 'tool_move_time_s', 1)

  if (D_tool <= 0) return safe({ error: 'Tool diameter must be > 0' })
  const n = rpm(vc, D_tool)
  if (!n) return safe({ error: 'vc or D_tool is 0' })

  const vf        = fz * z * n
  const D_avg     = (D_inner + D_outer) / 2
  const arc_len   = Math.PI * D_avg * (angle_deg / 360)
  const ae        = D_tool * (cwf_pct / 100)
  const slot_w    = (D_outer - D_inner) / 2
  const n_w       = ae > 0 ? Math.ceil(slot_w / ae) : 1
  const n_d       = ap_max > 0 ? Math.ceil(depth / ap_max) : 1
  const ct_min    = (vf > 0 ? arc_len * n_w * n_d / vf : 0) * ops + (t_mv / 60)

  return safe({ n_rpm: n, feed_mm_per_min: vf, ct_min, ct_sec: ct_min * 60, num_passes: n_w * n_d })
}

// ─── Milling: circular milling (shoulder circular inner/outer) ────────────────
function circular_milling(p: P): ComputedResult {
  const D_tool  = num(p, 'd_tool_mm', 20)
  const z       = Math.max(1, num(p, 'z_teeth', 4))
  const fz      = num(p, 'fz_mm', 0.03)
  const vc      = num(p, 'vc_m_per_min', 160)
  const D_inner = num(p, 'd_inner_mm', 40)
  const D_outer = num(p, 'd_outer_mm', 60)
  const depth   = num(p, 'depth_mm', 5)
  const ap_max  = num(p, 'ap_max_mm', 2)
  const cwf_pct = num(p, 'cwf', 80)
  const ops     = Math.max(1, num(p, 'operations', 1))
  const t_mv    = num(p, 'tool_move_time_s', 1)

  if (D_tool <= 0) return safe({ error: 'Tool diameter must be > 0' })
  const n = rpm(vc, D_tool)
  if (!n) return safe({ error: 'vc or D_tool is 0' })

  const vf       = fz * z * n
  const D_avg    = (D_inner + D_outer) / 2
  const path_len = Math.PI * D_avg   // one full circle
  const ae       = D_tool * (cwf_pct / 100)
  const radial_w = (D_outer - D_inner) / 2
  const n_w      = ae > 0 ? Math.ceil(radial_w / ae) : 1
  const n_d      = ap_max > 0 ? Math.ceil(depth / ap_max) : 1
  const ct_min   = (vf > 0 ? path_len * n_w * n_d / vf : 0) * ops + (t_mv / 60)

  return safe({ n_rpm: n, feed_mm_per_min: vf, ct_min, ct_sec: ct_min * 60, num_passes: n_w * n_d })
}

// ─── Milling: thread milling ──────────────────────────────────────────────────
function thread_milling(p: P): ComputedResult {
  const D_tool   = num(p, 'd_tool_mm', 10)
  const z        = Math.max(1, num(p, 'z_teeth', 3))
  const fz       = num(p, 'fz_mm', 0.015)
  const vc       = num(p, 'vc_m_per_min', 80)
  const L        = num(p, 'h_length_mm', 20)
  const ap_max   = num(p, 'ap_max_mm', 1)
  const core_D   = num(p, 'core_diameter_mm', 17.5)
  const ops      = Math.max(1, num(p, 'operations', 1))
  const t_mv     = num(p, 'tool_move_time_s', 1)

  if (D_tool <= 0) return safe({ error: 'Tool diameter must be > 0' })
  const n = rpm(vc, D_tool)
  if (!n) return safe({ error: 'vc or D_tool is 0' })

  const vf       = fz * z * n
  // Helical path: circumference of thread diameter per rev, travel = L
  const helical_path = Math.PI * core_D  // path per revolution (approx)
  const n_revs       = L / ap_max        // number of helix revolutions
  const path_len     = helical_path * n_revs
  const ct_min       = (vf > 0 ? path_len / vf : 0) * ops + (t_mv / 60)

  return safe({ n_rpm: n, feed_mm_per_min: vf, ct_min, ct_sec: ct_min * 60, num_passes: Math.ceil(n_revs) })
}

// ─── Drilling ─────────────────────────────────────────────────────────────────
function drilling(p: P): ComputedResult {
  const D   = num(p, 'diameter_mm', 8)
  const L   = num(p, 'h_length_mm', 20)
  const fn  = num(p, 'fn_mm_per_rev', 0.34)
  const vc  = num(p, 'vc_m_per_min', 100)
  const ops = Math.max(1, num(p, 'operations', 1))
  const t_mv= num(p, 'tool_move_time_s', 1)

  if (D <= 0 || L <= 0) return safe({ error: 'Diameter and Length must be > 0' })
  const n = rpm(vc, D)
  if (!n) return safe({ error: 'vc or Diameter is 0' })

  const vf    = fn * n
  // Nose approach = D/2 / tan(nose_angle/2) — adds small extra depth
  const nose_ang_deg = num(p, 'nose_angle_deg', 140)
  const nose_approach = nose_ang_deg > 0 ? (D / 2) / Math.tan((nose_ang_deg / 2) * Math.PI / 180) : 0
  const L_eff  = L + nose_approach
  const ct_min = (vf > 0 ? L_eff / vf : 0) * ops + (t_mv / 60)

  return safe({ n_rpm: n, feed_mm_per_min: vf, ct_min, ct_sec: ct_min * 60, num_passes: 1 })
}

// ─── Thread tapping ───────────────────────────────────────────────────────────
function thread_tapping(p: P): ComputedResult {
  const D     = num(p, 'diameter_mm', 6)
  const L     = num(p, 'h_length_mm', 12)
  const pitch = num(p, 'pitch_mm', 1.0)
  const vc    = num(p, 'vc_m_per_min', 30)
  const ops   = Math.max(1, num(p, 'operations', 1))
  const t_mv  = num(p, 'tool_move_time_s', 1)

  if (D <= 0 || L <= 0 || pitch <= 0) return safe({ error: 'D, Length, Pitch must be > 0' })
  const n = rpm(vc, D)
  if (!n) return safe({ error: 'vc or D is 0' })

  // Synchronised feed: vf = pitch × n; forward + reverse
  const vf    = pitch * n
  const ct_min = (2 * L / vf) * ops + (t_mv / 60)

  return safe({ n_rpm: n, feed_mm_per_min: vf, ct_min, ct_sec: ct_min * 60, num_passes: 1 })
}

// ─── Gear broaching ───────────────────────────────────────────────────────────
function gear_broaching(p: P): ComputedResult {
  const vc_cut     = num(p, 'vc_m_per_min', 3)             // cutting speed m/min
  const vc_ret     = num(p, 'entry_exit_speed_m_per_min', 0.5)
  const L          = num(p, 'h_length_mm', 30)
  const num_teeth  = Math.max(1, num(p, 'num_teeth', 20))
  const ops        = Math.max(1, num(p, 'operations', 1))

  if (vc_cut <= 0 || L <= 0) return safe({ error: 'Cutting speed and Length must be > 0' })

  // CT per tooth = cutting stroke + return stroke
  const L_mm = L  // cutting length in mm
  const vc_cut_mm  = vc_cut  * 1000 / 60   // m/min → mm/sec
  const vc_ret_mm  = vc_ret  * 1000 / 60
  const t_cut_sec  = vc_cut_mm > 0  ? L_mm / vc_cut_mm : 0
  const t_ret_sec  = vc_ret_mm > 0  ? L_mm / vc_ret_mm : 0
  const ct_per_tooth_sec = t_cut_sec + t_ret_sec
  const ct_min     = (ct_per_tooth_sec * num_teeth / 60) * ops

  return safe({ n_rpm: null, feed_mm_per_min: vc_cut * 1000 / 60, ct_min, ct_sec: ct_min * 60, num_passes: num_teeth })
}

// ─── Gear hobbing ─────────────────────────────────────────────────────────────
function gear_hobbing(p: P): ComputedResult {
  const module_mm      = num(p, 'module_mm', 1)
  const num_teeth      = Math.max(1, num(p, 'num_teeth', 20))
  const vc             = num(p, 'vc_1cut_m_per_min', 80)
  const tip_D_hob      = num(p, 'tip_diameter_hob_mm', 60)
  const num_starts     = Math.max(1, num(p, 'num_starts_hob', 1))
  const fn_1cut        = num(p, 'feed_rev_1cut_mm', 1.5)
  const ops            = Math.max(1, num(p, 'operations', 1))

  if (tip_D_hob <= 0) return safe({ error: 'Tip diameter of hob must be > 0' })
  const n = rpm(vc, tip_D_hob)
  if (!n) return safe({ error: 'vc or Hob diameter is 0' })

  // Tooth width (use module as proxy if not given)
  const tooth_w = module_mm * num_teeth * 0.4   // approx
  // Hobbing: n_workpiece = n_hob × num_starts / num_teeth
  const n_work  = n * num_starts / num_teeth
  // Axial feed = fn_1cut mm/rev of workpiece
  // CT = tooth_width / (fn × n_work)
  const vf      = fn_1cut * n_work
  const ct_min  = (vf > 0 ? tooth_w / vf : 0) * ops

  return safe({ n_rpm: n, feed_mm_per_min: vf, ct_min, ct_sec: ct_min * 60, num_passes: 1 })
}

// ─── Grinding: feedthrough ────────────────────────────────────────────────────
function feedthrough_grinding(p: P): ComputedResult {
  const D_wk   = num(p, 'd_workpiece_mm', 20)
  const L_wk   = num(p, 'l_workpiece_mm', 100)
  const vw     = num(p, 'rot_speed_workpiece_m_per_sec', 0.3)  // m/sec
  const angle  = num(p, 'angle_regulating_wheel_deg', 2)        // degrees
  const D_gw   = num(p, 'd_grinding_wheel_mm', 300)

  if (D_wk <= 0 || vw <= 0) return safe({ error: 'Workpiece diameter and speed must be > 0' })

  // Workpiece rotation (rpm)
  const n_wk   = (vw * 1000 * 60) / (Math.PI * D_wk)  // rpm
  // Axial feed from regulating wheel tilt: fa = π × D_reg × n_reg × sin(α)
  // Simplified: fa ≈ vw × 1000 × 60 × sin(angle_rad) / π (mm/min)
  const angle_rad = angle * Math.PI / 180
  const fa_mm_per_min = n_wk * Math.PI * D_gw * Math.sin(angle_rad) / 1000  // approx

  const ct_min = fa_mm_per_min > 0 ? L_wk / fa_mm_per_min : null

  return safe({ n_rpm: n_wk, feed_mm_per_min: fa_mm_per_min, ct_min, ct_sec: ct_min ? ct_min * 60 : null, num_passes: 1 })
}

// ─── Grinding: plunge (centerless) ───────────────────────────────────────────
function plunge_grinding(p: P): ComputedResult {
  const D_after = num(p, 'd_after_mm', 20)
  const D_wheel = num(p, 'd_wheel_mm', 300)
  const vc_gs   = num(p, 'vc_grinding_m_per_sec', 25)   // m/sec
  const safety  = num(p, 'safety_dist_mm', 0.5)
  const ops     = Math.max(1, num(p, 'operations', 1))

  if (D_wheel <= 0 || vc_gs <= 0) return safe({ error: 'Wheel diameter and cutting speed must be > 0' })

  const n_gs = (vc_gs * 1000 * 60) / (Math.PI * D_wheel)   // rpm
  // Plunge time: empirical ≈ radial_stock / infeed_rate; use safety as proxy
  const infeed_rate = 0.5  // mm/min typical infeed
  const stock        = safety + 0.1
  const ct_min       = (infeed_rate > 0 ? stock / infeed_rate : 0) * ops

  return safe({ n_rpm: n_gs, feed_mm_per_min: null, ct_min, ct_sec: ct_min * 60, num_passes: 1 })
}

// ─── Grinding: gear ───────────────────────────────────────────────────────────
function gear_grinding(p: P): ComputedResult {
  const module_mm = num(p, 'module_mm', 1)
  const num_teeth = Math.max(1, num(p, 'num_teeth', 20))
  const tooth_w   = num(p, 'tooth_width_mm', 20)
  const vc        = num(p, 'vc_m_per_sec', 63)       // m/sec
  const D_tool    = num(p, 'd_tool_mm', 200)
  const infeed    = num(p, 'radial_infeed_mm', 0.02)
  const vf        = num(p, 'feed_rate_vf_mm', 1)
  const num_gears = Math.max(1, num(p, 'num_gears', 1))
  const ops       = num_gears

  if (D_tool <= 0 || vc <= 0) return safe({ error: 'Tool diameter and vc must be > 0' })

  const n = (vc * 1000 * 60) / (Math.PI * D_tool)      // rpm
  // Simplified: CT ≈ tooth_width / vf × num_teeth × num_passes
  const num_passes = infeed > 0 ? Math.ceil(0.2 / infeed) : 10   // stock/infeed
  const ct_min     = (vf > 0 ? tooth_w / vf : 0) * num_teeth * num_passes * ops

  return safe({ n_rpm: n, feed_mm_per_min: vf, ct_min, ct_sec: ct_min * 60, num_passes })
}

// ─── Grinding: between centers ───────────────────────────────────────────────
function grinding_between_centers(p: P): ComputedResult {
  const L         = num(p, 'l_workpiece_mm', 100)
  const D_wk      = num(p, 'd_workpiece_mm', 30)
  const q         = num(p, 'ratio_q', 60)             // vc_wheel / vc_work
  const vc_gs     = num(p, 'vc_grinding_m_per_sec', 25)
  const W_wheel   = num(p, 'width_grinding_wheel_mm', 40)
  const num_cuts  = Math.max(1, num(p, 'num_cuts', 3))
  const ops       = Math.max(1, num(p, 'operations', 1))

  if (vc_gs <= 0 || q <= 0) return safe({ error: 'vc and ratio q must be > 0' })

  const vc_work = vc_gs / q  // m/sec
  const n_wk = (vc_work * 1000 * 60) / (Math.PI * D_wk)  // rpm
  // Traverse feed: fa = vc_work × 1000 × 60 mm/min (axial)
  // CT per pass = L / fa; total = num_cuts passes
  const fa_mm_per_min = vc_work * 1000 * 60
  const ct_min = (fa_mm_per_min > 0 ? L / fa_mm_per_min : 0) * num_cuts * ops

  return safe({ n_rpm: n_wk, feed_mm_per_min: fa_mm_per_min, ct_min, ct_sec: ct_min * 60, num_passes: num_cuts })
}

// ─── Manual CT (pick & place, cutting, etc.) ──────────────────────────────────
function manual_ct(p: P): ComputedResult {
  const ct  = num(p, 'manual_ct_min', 0)
  const ops = Math.max(1, num(p, 'operations', 1))
  const ct_min = ct * ops
  return safe({ n_rpm: null, feed_mm_per_min: null, ct_min, ct_sec: ct_min * 60, num_passes: 1 })
}

// ─── Formula registry ────────────────────────────────────────────────────────
export const FORMULA_FNS: Record<string, (p: P) => ComputedResult> = {
  turning_facing,
  turning_longitudinal,
  turning_plunge,
  turning_threading,
  face_milling,
  circular_pocket,
  circular_slot,
  circular_milling,
  thread_milling,
  drilling,
  thread_tapping,
  gear_broaching,
  gear_hobbing,
  feedthrough_grinding,
  plunge_grinding,
  gear_grinding,
  grinding_between_centers,
  manual_ct,
}

export function computeCT(formulaKey: string, params: P): ComputedResult {
  const fn = FORMULA_FNS[formulaKey]
  if (!fn) return safe({ error: `Unknown formula: ${formulaKey}` })
  try {
    return fn(params)
  } catch (e) {
    return safe({ error: String(e) })
  }
}
