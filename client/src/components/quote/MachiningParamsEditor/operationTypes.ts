// ─── Operation-type catalogue ─────────────────────────────────────────────────
// Each entry describes one machining cycle-time step type (matching tset / the
// reference screenshots).  Fields are split into two panels: "basic" (geometry)
// and "detailed" (cutting conditions) to mirror the reference UI.

export type OperationCategory = 'milling' | 'turning' | 'drilling' | 'grinding' | 'other'

export interface SelectOption { value: string; label: string }

export interface FieldDef {
  key:          string
  label:        string
  unit?:        string
  defaultValue?: number | string
  type:         'number' | 'select' | 'text'
  options?:     SelectOption[]
  min?:         number
  step?:        number
  section:      'basic' | 'detailed'
  tooltip?:     string
}

export interface OperationType {
  id:       string
  category: OperationCategory
  label:    string
  fields:   FieldDef[]
  formulaKey: string   // key into FORMULA_FNS in formulas.ts
}

// ─── Shared field templates ───────────────────────────────────────────────────

const DESIGNATION: FieldDef = {
  key: 'designation', label: 'Designation', type: 'text', section: 'basic',
}
const MATERIAL_GROUP: FieldDef = {
  key: 'material_group', label: 'Material group', type: 'select', section: 'detailed',
  options: [
    { value: 'steel_soft',   label: 'Steel — soft (< 450 HB)' },
    { value: 'steel_hard',   label: 'Steel — hard (> 450 HB)' },
    { value: 'cast_iron',    label: 'Cast iron' },
    { value: 'stainless',    label: 'Stainless steel' },
    { value: 'aluminium',    label: 'Aluminium / Al-alloy' },
    { value: 'copper',       label: 'Copper / brass' },
    { value: 'titanium',     label: 'Titanium' },
    { value: 'plastic',      label: 'Plastic / composite' },
  ],
}
const SURFACE_FINISH: FieldDef = {
  key: 'surface_finish', label: 'Surface finish', type: 'select', section: 'detailed',
  options: [
    { value: 'rough',    label: 'Rough (Ra 6.3–12.5 µm)' },
    { value: 'semi',     label: 'Semi-finish (Ra 1.6–3.2 µm)' },
    { value: 'finish',   label: 'Finish (Ra 0.4–0.8 µm)' },
    { value: 'mirror',   label: 'Mirror (Ra < 0.2 µm)' },
  ],
}
const TOOL_MOVE_TIME: FieldDef = {
  key: 'tool_move_time_s', label: 'Tool move time to initial position', unit: 's',
  defaultValue: 1, type: 'number', min: 0, step: 0.1, section: 'detailed',
}
const OPERATIONS: FieldDef = {
  key: 'operations', label: 'Operations', defaultValue: 1,
  type: 'number', min: 1, step: 1, section: 'detailed',
  tooltip: 'Number of identical features / holes / passes',
}

// Turning shared detailed params
const FN_TURNING: FieldDef = {
  key: 'fn_mm_per_rev', label: 'Feed rate per revolution (fn)', unit: 'mm',
  defaultValue: 0.35, type: 'number', min: 0.01, step: 0.01, section: 'detailed',
}
const VC_TURNING: FieldDef = {
  key: 'vc_m_per_min', label: 'Cutting speed (vc)', unit: 'm/min',
  defaultValue: 280, type: 'number', min: 1, step: 10, section: 'detailed',
}
const MAX_LAYER_WIDTH: FieldDef = {
  key: 'max_layer_width_mm', label: 'Maximum layer width', unit: 'mm',
  defaultValue: 2, type: 'number', min: 0.1, step: 0.1, section: 'detailed',
}

// Milling shared detailed params
const D_TOOL: FieldDef = {
  key: 'd_tool_mm', label: 'Tool diameter', unit: 'mm',
  defaultValue: 50, type: 'number', min: 0.1, step: 0.5, section: 'detailed',
}
const Z_TEETH: FieldDef = {
  key: 'z_teeth', label: 'Number of teeth', unit: 'pcs',
  defaultValue: 4, type: 'number', min: 1, step: 1, section: 'detailed',
}
const AP_MAX: FieldDef = {
  key: 'ap_max_mm', label: 'Max cutting depth (ap)', unit: 'mm',
  defaultValue: 2, type: 'number', min: 0.1, step: 0.1, section: 'detailed',
}
const FZ: FieldDef = {
  key: 'fz_mm', label: 'Feed rate per tooth (fz)', unit: 'mm',
  defaultValue: 0.03, type: 'number', min: 0.001, step: 0.005, section: 'detailed',
}
const VC_MILLING: FieldDef = {
  key: 'vc_m_per_min', label: 'Cutting speed (vc)', unit: 'm/min',
  defaultValue: 160, type: 'number', min: 1, step: 10, section: 'detailed',
}
const CWF: FieldDef = {
  key: 'cwf', label: 'Cutting width factor', unit: '%',
  defaultValue: 80, type: 'number', min: 10, step: 5, section: 'detailed',
  tooltip: 'Fraction of tool diameter used as radial step-over (ae/D)',
}
const SHEAR_STRENGTH: FieldDef = {
  key: 'shear_strength_mpa', label: 'Shear strength (optional)', unit: 'MPa',
  defaultValue: 1500, type: 'number', min: 100, step: 50, section: 'detailed',
}
const TOOL_THICKNESS: FieldDef = {
  key: 'tool_thickness_mm', label: 'Tool thickness', unit: 'mm',
  defaultValue: 6, type: 'number', min: 0.5, step: 0.5, section: 'detailed',
}

// Turning geometry fields
const D_MIN: FieldDef = {
  key: 'd_min_mm', label: 'Minimum diameter', unit: 'mm',
  defaultValue: 0, type: 'number', min: 0, step: 0.5, section: 'basic',
}
const D_MAX: FieldDef = {
  key: 'd_max_mm', label: 'Maximum diameter', unit: 'mm',
  defaultValue: 50, type: 'number', min: 0.1, step: 0.5, section: 'basic',
}
const H_LENGTH: FieldDef = {
  key: 'h_length_mm', label: 'Horizontal length', unit: 'mm',
  defaultValue: 50, type: 'number', min: 0.1, step: 0.5, section: 'basic',
}

// ─── TURNING TYPES ────────────────────────────────────────────────────────────

function turningDetailedFields(overrides: Partial<FieldDef>[] = []): FieldDef[] {
  const base: FieldDef[] = [
    MATERIAL_GROUP, SURFACE_FINISH,
    { key: 'machining_tool', label: 'Machining Tool', type: 'select', section: 'detailed',
      options: [
        { value: 'std_indexable', label: 'Tset Standard Indexable Insert Turning Tool' },
        { value: 'std_thread',    label: 'Tset Standard Thread Turning Tool' },
        { value: 'std_pierce',    label: 'Tset Standard External Piercing Turning Tool' },
        { value: 'std_pierce_int',label: 'Tset Standard Internal Piercing Turning Tool' },
        { value: 'custom',        label: 'Custom tool' },
      ],
      defaultValue: 'std_indexable',
    } as FieldDef,
    FN_TURNING, VC_TURNING, MAX_LAYER_WIDTH, TOOL_MOVE_TIME, OPERATIONS,
  ]
  for (const ov of overrides) {
    const idx = base.findIndex(f => f.key === (ov as FieldDef).key)
    if (idx >= 0) base[idx] = { ...base[idx], ...ov }
  }
  return base
}

const TURNING_TYPES: OperationType[] = [
  {
    id: 'external_facing', category: 'turning', label: 'External facing', formulaKey: 'turning_facing',
    fields: [DESIGNATION, D_MIN, D_MAX, H_LENGTH, ...turningDetailedFields()],
  },
  {
    id: 'external_longitudinal', category: 'turning', label: 'External longitudinal turning', formulaKey: 'turning_longitudinal',
    fields: [DESIGNATION, D_MIN, D_MAX, H_LENGTH, ...turningDetailedFields()],
  },
  {
    id: 'external_perforating', category: 'turning', label: 'External perforating', formulaKey: 'turning_longitudinal',
    fields: [DESIGNATION, D_MIN, D_MAX, H_LENGTH, ...turningDetailedFields([
      { key: 'fn_mm_per_rev', defaultValue: 0.20 },
      { key: 'max_layer_width_mm', defaultValue: 3 },
    ])],
  },
  {
    id: 'external_plunge', category: 'turning', label: 'External plunge turning', formulaKey: 'turning_plunge',
    fields: [
      DESIGNATION, D_MIN, D_MAX, H_LENGTH,
      { key: 'tool_width_mm', label: 'Tool width', unit: 'mm', defaultValue: 3, type: 'number', min: 0.5, step: 0.1, section: 'detailed' } as FieldDef,
      ...turningDetailedFields([
        { key: 'fn_mm_per_rev', defaultValue: 0.20 },
        { key: 'max_layer_width_mm', defaultValue: 2 },
      ]),
    ],
  },
  {
    id: 'external_threading', category: 'turning', label: 'External threading', formulaKey: 'turning_threading',
    fields: [
      DESIGNATION, D_MIN, D_MAX,
      { key: 'h_length_mm', label: 'Thread length', unit: 'mm', defaultValue: 20, type: 'number', min: 0.1, step: 0.5, section: 'basic' } as FieldDef,
      { key: 'pitch_mm', label: 'Pitch', unit: 'mm', defaultValue: 2.5, type: 'number', min: 0.1, step: 0.25, section: 'basic' } as FieldDef,
      MATERIAL_GROUP, SURFACE_FINISH,
      { key: 'machining_tool', label: 'Machining Tool', type: 'select', section: 'detailed', defaultValue: 'std_thread',
        options: [{ value: 'std_thread', label: 'Tset Standard Thread Turning Tool' }, { value: 'custom', label: 'Custom tool' }] } as FieldDef,
      { key: 'vc_m_per_min', label: 'Cutting speed (vc)', unit: 'm/min', defaultValue: 280, type: 'number', min: 1, step: 10, section: 'detailed' } as FieldDef,
      { key: 'threading_type', label: 'Threading type', type: 'text', defaultValue: 'M20', section: 'detailed' } as FieldDef,
      { key: 'num_layers', label: 'Number of layers', defaultValue: 1, type: 'number', min: 1, step: 1, section: 'detailed' } as FieldDef,
      { key: 'processing_type', label: 'Processing type', type: 'select', defaultValue: 'cutter', section: 'detailed',
        options: [{ value: 'cutter', label: 'Cutter' }, { value: 'tap', label: 'Tap' }] } as FieldDef,
      TOOL_MOVE_TIME, OPERATIONS,
    ],
  },
  {
    id: 'face_perforating', category: 'turning', label: 'Face perforating', formulaKey: 'turning_facing',
    fields: [DESIGNATION, D_MIN, D_MAX, H_LENGTH, ...turningDetailedFields([
      { key: 'fn_mm_per_rev', defaultValue: 0.20 },
      { key: 'max_layer_width_mm', defaultValue: 3 },
    ])],
  },
  {
    id: 'internal_facing', category: 'turning', label: 'Internal facing', formulaKey: 'turning_facing',
    fields: [DESIGNATION, D_MIN, D_MAX, H_LENGTH, ...turningDetailedFields([
      { key: 'vc_m_per_min', defaultValue: 180 },
    ])],
  },
  {
    id: 'internal_longitudinal', category: 'turning', label: 'Internal longitudinal turning', formulaKey: 'turning_longitudinal',
    fields: [DESIGNATION, D_MIN, D_MAX, H_LENGTH, ...turningDetailedFields([
      { key: 'vc_m_per_min', defaultValue: 180 },
    ])],
  },
  {
    id: 'internal_perforating', category: 'turning', label: 'Internal perforating', formulaKey: 'turning_longitudinal',
    fields: [DESIGNATION, D_MIN, D_MAX, H_LENGTH, ...turningDetailedFields([
      { key: 'fn_mm_per_rev', defaultValue: 0.20 },
      { key: 'vc_m_per_min', defaultValue: 180 },
      { key: 'max_layer_width_mm', defaultValue: 3 },
    ])],
  },
  {
    id: 'internal_plunge', category: 'turning', label: 'Internal plunge turning', formulaKey: 'turning_plunge',
    fields: [
      DESIGNATION, D_MIN, D_MAX, H_LENGTH,
      { key: 'tool_width_mm', label: 'Tool width', unit: 'mm', defaultValue: 3, type: 'number', min: 0.5, step: 0.1, section: 'detailed' } as FieldDef,
      ...turningDetailedFields([
        { key: 'fn_mm_per_rev', defaultValue: 0.20 },
        { key: 'vc_m_per_min', defaultValue: 180 },
        { key: 'max_layer_width_mm', defaultValue: 2 },
      ]),
    ],
  },
  {
    id: 'internal_threading', category: 'turning', label: 'Internal threading', formulaKey: 'turning_threading',
    fields: [
      DESIGNATION, D_MIN, D_MAX,
      { key: 'h_length_mm', label: 'Thread length', unit: 'mm', defaultValue: 20, type: 'number', min: 0.1, step: 0.5, section: 'basic' } as FieldDef,
      { key: 'pitch_mm', label: 'Pitch', unit: 'mm', defaultValue: 2.5, type: 'number', min: 0.1, step: 0.25, section: 'basic' } as FieldDef,
      MATERIAL_GROUP, SURFACE_FINISH,
      { key: 'machining_tool', label: 'Machining Tool', type: 'select', section: 'detailed', defaultValue: 'std_thread',
        options: [{ value: 'std_thread', label: 'Tset Standard Thread Turning Tool' }, { value: 'custom', label: 'Custom tool' }] } as FieldDef,
      { key: 'vc_m_per_min', label: 'Cutting speed (vc)', unit: 'm/min', defaultValue: 180, type: 'number', min: 1, step: 10, section: 'detailed' } as FieldDef,
      { key: 'threading_type', label: 'Threading type', type: 'text', defaultValue: 'M20', section: 'detailed' } as FieldDef,
      { key: 'num_layers', label: 'Number of layers', defaultValue: 1, type: 'number', min: 1, step: 1, section: 'detailed' } as FieldDef,
      { key: 'processing_type', label: 'Processing type', type: 'select', defaultValue: 'cutter', section: 'detailed',
        options: [{ value: 'cutter', label: 'Cutter' }, { value: 'tap', label: 'Tap' }] } as FieldDef,
      TOOL_MOVE_TIME, OPERATIONS,
    ],
  },
  {
    id: 'plunge_facing', category: 'turning', label: 'Plunge facing', formulaKey: 'turning_facing',
    fields: [DESIGNATION, D_MIN, D_MAX, H_LENGTH, ...turningDetailedFields()],
  },
  {
    id: 'gear_hobbing', category: 'turning', label: 'Gear hobbing', formulaKey: 'gear_hobbing',
    fields: [
      DESIGNATION,
      { key: 'type_of_toothing', label: 'Type of toothing', type: 'select', section: 'basic', defaultValue: 'spur',
        options: [{ value: 'spur', label: 'Spur gear' }, { value: 'helical', label: 'Helical gear' }, { value: 'worm', label: 'Worm gear' }] } as FieldDef,
      { key: 'module_mm', label: 'Module', unit: 'mm', defaultValue: 1, type: 'number', min: 0.1, step: 0.1, section: 'basic' } as FieldDef,
      { key: 'num_teeth', label: 'Number of teeth', defaultValue: 20, type: 'number', min: 1, step: 1, section: 'basic' } as FieldDef,
      { key: 'pressure_angle_deg', label: 'Pressure angle', unit: '°', defaultValue: 20, type: 'number', min: 10, step: 0.5, section: 'basic' } as FieldDef,
      { key: 'cutting_strategy', label: 'Cutting strategy', type: 'select', section: 'basic', defaultValue: 'climb',
        options: [{ value: 'climb', label: 'Climb milling' }, { value: 'conventional', label: 'Conventional' }] } as FieldDef,
      { key: 'tip_diameter_hob_mm', label: 'Tip diameter hob', unit: 'mm', defaultValue: 60, type: 'number', section: 'detailed' } as FieldDef,
      { key: 'num_starts_hob', label: 'Number of starts (hob)', defaultValue: 1, type: 'number', min: 1, section: 'detailed' } as FieldDef,
      { key: 'num_teeth_hob', label: 'Number of teeth (hob)', defaultValue: 12, type: 'number', section: 'detailed' } as FieldDef,
      { key: 'vc_1cut_m_per_min', label: 'Cutting speed 1-cut', unit: 'm/min', defaultValue: 80, type: 'number', section: 'detailed' } as FieldDef,
      { key: 'max_chip_load_mm', label: 'Maximum chip load 1-cut', unit: 'mm', defaultValue: 0.1, type: 'number', step: 0.01, section: 'detailed' } as FieldDef,
      { key: 'feed_rev_1cut_mm', label: 'Feed rate per revolution 1-cut', unit: 'mm', defaultValue: 1.5, type: 'number', step: 0.1, section: 'detailed' } as FieldDef,
      OPERATIONS,
    ],
  },
]

// ─── MILLING TYPES ────────────────────────────────────────────────────────────

function millingDetailedFields(overrides: Partial<FieldDef>[] = []): FieldDef[] {
  const base: FieldDef[] = [
    MATERIAL_GROUP, SURFACE_FINISH,
    { key: 'machining_tool', label: 'Machining Tool', type: 'select', section: 'detailed',
      defaultValue: 'face_milling_fallback',
      options: [
        { value: 'face_milling_fallback',     label: 'Face Milling Fallback Tool' },
        { value: 'shoulder_milling_fallback', label: 'Shoulder Milling Fallback Tool' },
        { value: 'slot_milling_fallback',     label: 'T-Slot Milling Fallback Tool' },
        { value: 'custom',                    label: 'Custom tool' },
      ],
    } as FieldDef,
    D_TOOL, Z_TEETH, AP_MAX, FZ, VC_MILLING, CWF, SHEAR_STRENGTH, TOOL_MOVE_TIME, OPERATIONS,
  ]
  for (const ov of overrides) {
    const idx = base.findIndex(f => f.key === (ov as FieldDef).key)
    if (idx >= 0) base[idx] = { ...base[idx], ...ov }
  }
  return base
}

const MILLING_TYPES: OperationType[] = [
  {
    id: 'face_milling', category: 'milling', label: 'Face milling', formulaKey: 'face_milling',
    fields: [
      DESIGNATION,
      { key: 'length_mm', label: 'Length', unit: 'mm', defaultValue: 100, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'width_mm',  label: 'Width',  unit: 'mm', defaultValue: 60,  type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'depth_mm',  label: 'Depth',  unit: 'mm', defaultValue: 2,   type: 'number', min: 0.1, step: 0.1, section: 'basic' } as FieldDef,
      ...millingDetailedFields(),
    ],
  },
  {
    id: 'shoulder_milling_square', category: 'milling', label: 'Shoulder milling square', formulaKey: 'face_milling',
    fields: [
      DESIGNATION,
      { key: 'corner_diameter_mm', label: 'Corner diameter', unit: 'mm', defaultValue: 80, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'length_mm', label: 'Square length', unit: 'mm', defaultValue: 80, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'depth_mm',  label: 'Depth', unit: 'mm', defaultValue: 5, type: 'number', min: 0.1, step: 0.1, section: 'basic' } as FieldDef,
      { key: 'width_mm',  label: 'Width (feature)', unit: 'mm', defaultValue: 80, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      ...millingDetailedFields([{ key: 'machining_tool', defaultValue: 'shoulder_milling_fallback' }]),
    ],
  },
  {
    id: 'shoulder_milling_circular_inner', category: 'milling', label: 'Shoulder milling circular inner', formulaKey: 'circular_milling',
    fields: [
      DESIGNATION,
      { key: 'd_inner_mm', label: 'Inner diameter', unit: 'mm', defaultValue: 40, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'd_outer_mm', label: 'Outer diameter', unit: 'mm', defaultValue: 80, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'depth_mm',   label: 'Depth', unit: 'mm', defaultValue: 5, type: 'number', min: 0.1, step: 0.1, section: 'basic' } as FieldDef,
      ...millingDetailedFields([{ key: 'machining_tool', defaultValue: 'shoulder_milling_fallback' }]),
    ],
  },
  {
    id: 'shoulder_milling_circular_outer', category: 'milling', label: 'Shoulder milling circular outer', formulaKey: 'circular_milling',
    fields: [
      DESIGNATION,
      { key: 'd_inner_mm', label: 'Inner diameter', unit: 'mm', defaultValue: 60, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'd_outer_mm', label: 'Outer diameter', unit: 'mm', defaultValue: 100, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'depth_mm',   label: 'Depth', unit: 'mm', defaultValue: 5, type: 'number', min: 0.1, step: 0.1, section: 'basic' } as FieldDef,
      ...millingDetailedFields([{ key: 'machining_tool', defaultValue: 'shoulder_milling_fallback' }]),
    ],
  },
  {
    id: 'shoulder_milling_straight', category: 'milling', label: 'Shoulder milling straight', formulaKey: 'face_milling',
    fields: [
      DESIGNATION,
      { key: 'length_mm', label: 'Length', unit: 'mm', defaultValue: 100, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'depth_mm',  label: 'Depth',  unit: 'mm', defaultValue: 5,   type: 'number', min: 0.1, step: 0.1, section: 'basic' } as FieldDef,
      { key: 'width_mm',  label: 'Width',  unit: 'mm', defaultValue: 20,  type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      ...millingDetailedFields([{ key: 'machining_tool', defaultValue: 'shoulder_milling_fallback' }]),
    ],
  },
  {
    id: 'simple_line_milling', category: 'milling', label: 'Simple line milling', formulaKey: 'face_milling',
    fields: [
      DESIGNATION,
      { key: 'length_mm', label: 'Length', unit: 'mm', defaultValue: 100, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'depth_mm',  label: 'Depth',  unit: 'mm', defaultValue: 2,   type: 'number', min: 0.1, step: 0.1, section: 'basic' } as FieldDef,
      { key: 'width_mm',  label: 'Width',  unit: 'mm', defaultValue: 10,  type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      ...millingDetailedFields(),
    ],
  },
  {
    id: 'slot_pocket_milling', category: 'milling', label: 'Slot / Pocket milling', formulaKey: 'face_milling',
    fields: [
      DESIGNATION,
      { key: 'length_mm', label: 'Length', unit: 'mm', defaultValue: 60, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'depth_mm',  label: 'Depth',  unit: 'mm', defaultValue: 10, type: 'number', min: 0.1, step: 0.1, section: 'basic' } as FieldDef,
      { key: 'width_mm',  label: 'Width',  unit: 'mm', defaultValue: 20, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      ...millingDetailedFields([
        { key: 'machining_tool', defaultValue: 'slot_milling_fallback' },
        { key: 'cwf', defaultValue: 60 },
      ]),
      TOOL_THICKNESS,
    ],
  },
  {
    id: 't_slot_milling', category: 'milling', label: 'T-Slot milling', formulaKey: 'face_milling',
    fields: [
      DESIGNATION,
      { key: 'length_mm', label: 'Length', unit: 'mm', defaultValue: 60, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'depth_mm',  label: 'Depth',  unit: 'mm', defaultValue: 8,  type: 'number', min: 0.1, step: 0.1, section: 'basic' } as FieldDef,
      { key: 'width_mm',  label: 'Width',  unit: 'mm', defaultValue: 14, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      ...millingDetailedFields([
        { key: 'machining_tool', defaultValue: 'slot_milling_fallback' },
        { key: 'fz_mm', defaultValue: 0.025 },
      ]),
      TOOL_THICKNESS,
    ],
  },
  {
    id: 'circular_pocket_milling', category: 'milling', label: 'Circular pocket milling', formulaKey: 'circular_pocket',
    fields: [
      DESIGNATION,
      { key: 'diameter_mm',   label: 'Diameter',     unit: 'mm', defaultValue: 40, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'depth_mm',      label: 'Depth',        unit: 'mm', defaultValue: 10, type: 'number', min: 0.1, step: 0.1, section: 'basic' } as FieldDef,
      { key: 'plunge_angle',  label: 'Plunge angle', unit: '°',  defaultValue: 3,  type: 'number', min: 0, step: 0.5, section: 'basic' } as FieldDef,
      ...millingDetailedFields(),
      { key: 'ramp_fz_mm', label: 'Ramp feed rate per tooth', unit: 'mm', defaultValue: 0.02, type: 'number', step: 0.005, section: 'detailed' } as FieldDef,
    ],
  },
  {
    id: 'circular_slot_milling', category: 'milling', label: 'Circular slot milling', formulaKey: 'circular_slot',
    fields: [
      DESIGNATION,
      { key: 'd_inner_mm',      label: 'Inner diameter', unit: 'mm', defaultValue: 60,  type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'd_outer_mm',      label: 'Outer diameter', unit: 'mm', defaultValue: 80,  type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'width_mm',        label: 'Width',          unit: 'mm', defaultValue: 10,  type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'depth_mm',        label: 'Depth',          unit: 'mm', defaultValue: 5,   type: 'number', min: 0.1, step: 0.1, section: 'basic' } as FieldDef,
      { key: 'covered_angle',   label: 'Covered angle',  unit: '°',  defaultValue: 360, type: 'number', min: 1, max: 360, section: 'basic' } as FieldDef,
      ...millingDetailedFields([{ key: 'cwf', defaultValue: 60 }]),
      TOOL_THICKNESS,
    ],
  },
  {
    id: 'groove_milling_circular_inner', category: 'milling', label: 'Groove milling circular inner', formulaKey: 'circular_slot',
    fields: [
      DESIGNATION,
      { key: 'd_inner_mm', label: 'Inner diameter', unit: 'mm', defaultValue: 40, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'd_outer_mm', label: 'Outer diameter', unit: 'mm', defaultValue: 60, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'width_mm',   label: 'Width',          unit: 'mm', defaultValue: 5,  type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'depth_mm',   label: 'Depth',          unit: 'mm', defaultValue: 5,  type: 'number', min: 0.1, step: 0.1, section: 'basic' } as FieldDef,
      ...millingDetailedFields([{ key: 'cwf', defaultValue: 60 }]),
      TOOL_THICKNESS,
    ],
  },
  {
    id: 'groove_milling_circular_outer', category: 'milling', label: 'Groove milling circular outer', formulaKey: 'circular_slot',
    fields: [
      DESIGNATION,
      { key: 'd_inner_mm', label: 'Inner diameter', unit: 'mm', defaultValue: 60, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'd_outer_mm', label: 'Outer diameter', unit: 'mm', defaultValue: 80, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'width_mm',   label: 'Width',          unit: 'mm', defaultValue: 5,  type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'depth_mm',   label: 'Depth',          unit: 'mm', defaultValue: 5,  type: 'number', min: 0.1, step: 0.1, section: 'basic' } as FieldDef,
      ...millingDetailedFields([{ key: 'cwf', defaultValue: 60 }]),
      TOOL_THICKNESS,
    ],
  },
  {
    id: 'external_thread_milling', category: 'milling', label: 'External thread milling', formulaKey: 'thread_milling',
    fields: [
      DESIGNATION,
      { key: 'thread_pitch_type', label: 'Thread and pitch', type: 'text', defaultValue: 'M20 × 2.5', section: 'basic' } as FieldDef,
      { key: 'h_length_mm',       label: 'Thread length',    unit: 'mm', defaultValue: 20, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'core_diameter_mm',  label: 'Core diameter',    unit: 'mm', defaultValue: 17.5, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      SURFACE_FINISH,
      D_TOOL,
      { key: 'z_teeth', label: 'Number of teeth', unit: 'pcs', defaultValue: 3, type: 'number', min: 1, step: 1, section: 'detailed' } as FieldDef,
      { ...AP_MAX, defaultValue: 1 } as FieldDef,
      TOOL_THICKNESS,
      { ...FZ, defaultValue: 0.015 } as FieldDef,
      { key: 'vc_m_per_min', label: 'Cutting speed (vc)', unit: 'm/min', defaultValue: 80, type: 'number', min: 1, step: 10, section: 'detailed' } as FieldDef,
      TOOL_MOVE_TIME, OPERATIONS,
    ],
  },
  {
    id: 'internal_thread_milling', category: 'milling', label: 'Internal thread milling', formulaKey: 'thread_milling',
    fields: [
      DESIGNATION,
      { key: 'thread_pitch_type', label: 'Thread and pitch', type: 'text', defaultValue: 'M12 × 1.75', section: 'basic' } as FieldDef,
      { key: 'h_length_mm',       label: 'Thread length',    unit: 'mm', defaultValue: 15, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'core_diameter_mm',  label: 'Core diameter',    unit: 'mm', defaultValue: 10.2, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      SURFACE_FINISH,
      D_TOOL,
      { key: 'z_teeth', label: 'Number of teeth', unit: 'pcs', defaultValue: 3, type: 'number', min: 1, step: 1, section: 'detailed' } as FieldDef,
      { ...AP_MAX, defaultValue: 1 } as FieldDef,
      TOOL_THICKNESS,
      { ...FZ, defaultValue: 0.012 } as FieldDef,
      { key: 'vc_m_per_min', label: 'Cutting speed (vc)', unit: 'm/min', defaultValue: 60, type: 'number', min: 1, step: 10, section: 'detailed' } as FieldDef,
      TOOL_MOVE_TIME, OPERATIONS,
    ],
  },
]

// ─── DRILLING TYPES ───────────────────────────────────────────────────────────

const DRILLING_TYPES: OperationType[] = [
  {
    id: 'drilling', category: 'drilling', label: 'Drilling', formulaKey: 'drilling',
    fields: [
      DESIGNATION,
      { key: 'h_length_mm',    label: 'Length (depth)',   unit: 'mm', defaultValue: 20, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'diameter_mm',    label: 'Diameter',          unit: 'mm', defaultValue: 8,  type: 'number', min: 0.1, step: 0.5, section: 'basic' } as FieldDef,
      MATERIAL_GROUP,
      { key: 'machining_tool', label: 'Machining Tool', type: 'select', section: 'detailed', defaultValue: 'std_drill',
        options: [{ value: 'std_drill', label: 'Tset Standard Drilling Tool' }, { value: 'custom', label: 'Custom tool' }] } as FieldDef,
      { key: 'fn_mm_per_rev',  label: 'Feed rate per revolution (fn)', unit: 'mm', defaultValue: 0.34, type: 'number', min: 0.01, step: 0.01, section: 'detailed' } as FieldDef,
      { key: 'vc_m_per_min',   label: 'Cutting speed (vc)', unit: 'm/min', defaultValue: 100, type: 'number', min: 1, step: 5, section: 'detailed' } as FieldDef,
      { key: 'drill_type',     label: 'Drill type', type: 'select', section: 'detailed', defaultValue: 'small',
        options: [{ value: 'small', label: 'Small (< 10 mm)' }, { value: 'medium', label: 'Medium (10–25 mm)' }, { value: 'large', label: 'Large (> 25 mm)' }] } as FieldDef,
      { key: 'nose_angle_deg', label: 'Nose angle', unit: '°', defaultValue: 140, type: 'number', min: 90, max: 180, section: 'detailed' } as FieldDef,
      { key: 'chip_discharge_depth_mm', label: 'Chip discharge depth', unit: 'mm', defaultValue: 0, type: 'number', min: 0, section: 'detailed',
        tooltip: 'Depth at which chip is discharged (peck drilling). 0 = no peck.' } as FieldDef,
      TOOL_MOVE_TIME, OPERATIONS,
    ],
  },
  {
    id: 'reaming', category: 'drilling', label: 'Reaming', formulaKey: 'drilling',
    fields: [
      DESIGNATION,
      { key: 'h_length_mm',   label: 'Length',          unit: 'mm', defaultValue: 20,  type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'd_min_mm',      label: 'Minimum diameter',unit: 'mm', defaultValue: 7.9, type: 'number', min: 0.1, step: 0.01, section: 'basic' } as FieldDef,
      { key: 'diameter_mm',   label: 'Maximum diameter (ream Ø)', unit: 'mm', defaultValue: 8, type: 'number', min: 0.1, step: 0.01, section: 'basic' } as FieldDef,
      MATERIAL_GROUP,
      { key: 'machining_tool', label: 'Machining Tool', type: 'select', section: 'detailed', defaultValue: 'std_reaming',
        options: [{ value: 'std_reaming', label: 'Tset Standard Reaming Tool' }, { value: 'custom', label: 'Custom tool' }] } as FieldDef,
      { key: 'fn_mm_per_rev', label: 'Feed per revolution (fn)', unit: 'mm', defaultValue: 0.60, type: 'number', min: 0.01, step: 0.01, section: 'detailed' } as FieldDef,
      { key: 'vc_m_per_min',  label: 'Cutting speed (vc)', unit: 'm/min', defaultValue: 100, type: 'number', min: 1, step: 5, section: 'detailed' } as FieldDef,
      { key: 'nose_angle_deg',label: 'Nose angle', unit: '°', defaultValue: 140, type: 'number', min: 90, max: 180, section: 'detailed' } as FieldDef,
      TOOL_MOVE_TIME, OPERATIONS,
    ],
  },
  {
    id: 'boring', category: 'drilling', label: 'Boring', formulaKey: 'drilling',
    fields: [
      DESIGNATION,
      { key: 'diameter_mm',   label: 'Diameter',  unit: 'mm', defaultValue: 20, type: 'number', min: 0.1, step: 0.5, section: 'basic' } as FieldDef,
      { key: 'h_length_mm',   label: 'Length',    unit: 'mm', defaultValue: 30, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'nose_angle_deg',label: 'Nose angle',unit: '°',  defaultValue: 180, type: 'number', min: 90, max: 180, section: 'detailed' } as FieldDef,
      { key: 'fn_mm_per_rev', label: 'Feed rate per revolution (fn)', unit: 'mm', defaultValue: 0.34, type: 'number', min: 0.01, step: 0.01, section: 'detailed' } as FieldDef,
      { key: 'vc_m_per_min',  label: 'Cutting speed (vc)', unit: 'm/min', defaultValue: 100, type: 'number', min: 1, step: 5, section: 'detailed' } as FieldDef,
      { ...TOOL_MOVE_TIME, defaultValue: 5 } as FieldDef,
      OPERATIONS,
    ],
  },
  {
    id: 'thread_tapping', category: 'drilling', label: 'Thread tapping', formulaKey: 'thread_tapping',
    fields: [
      DESIGNATION,
      { key: 'threading_pitch_type', label: 'Threading pitch type', type: 'text', defaultValue: 'M6 × 1.0', section: 'basic' } as FieldDef,
      { key: 'diameter_mm',  label: 'Diameter', unit: 'mm', defaultValue: 6,   type: 'number', min: 0.1, step: 0.1, section: 'basic' } as FieldDef,
      { key: 'pitch_mm',     label: 'Pitch',    unit: 'mm', defaultValue: 1.0, type: 'number', min: 0.1, step: 0.05, section: 'basic' } as FieldDef,
      { key: 'hole_type',    label: 'Drill hole type', type: 'select', section: 'basic', defaultValue: 'through',
        options: [{ value: 'through', label: 'Through hole' }, { value: 'blind', label: 'Blind hole' }] } as FieldDef,
      { key: 'h_length_mm',  label: 'Thread length', unit: 'mm', defaultValue: 12, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      MATERIAL_GROUP,
      { key: 'machining_tool', label: 'Machining Tool', type: 'select', section: 'detailed', defaultValue: 'std_tap',
        options: [{ value: 'std_tap', label: 'Tset Standard Thread Tapping Tool' }, { value: 'custom', label: 'Custom tool' }] } as FieldDef,
      { key: 'vc_m_per_min', label: 'Cutting speed (vc)', unit: 'm/min', defaultValue: 30, type: 'number', min: 1, step: 5, section: 'detailed' } as FieldDef,
      TOOL_MOVE_TIME, OPERATIONS,
    ],
  },
  {
    id: 'gear_broaching', category: 'drilling', label: 'Gear broaching', formulaKey: 'gear_broaching',
    fields: [
      DESIGNATION,
      { key: 'entry_exit_speed_m_per_min', label: 'Entry and exit speed', unit: 'm/min', defaultValue: 0.5, type: 'number', min: 0.01, step: 0.1, section: 'basic' } as FieldDef,
      { key: 'vc_m_per_min',    label: 'Cutting speed',       unit: 'm/min', defaultValue: 3,    type: 'number', min: 0.01, step: 0.1, section: 'basic' } as FieldDef,
      { key: 'module_mm',       label: 'Normal module',       unit: 'mm',    defaultValue: 1,    type: 'number', min: 0.1, step: 0.1, section: 'basic' } as FieldDef,
      { key: 'num_teeth',       label: 'Number of teeth',                    defaultValue: 20,   type: 'number', min: 1, step: 1, section: 'basic' } as FieldDef,
      { key: 'depth_per_tooth_mm', label: 'Cutting depth per tooth', unit: 'mm', defaultValue: 0.05, type: 'number', min: 0.001, step: 0.005, section: 'basic' } as FieldDef,
      { key: 'h_length_mm',     label: 'Cutting length',      unit: 'mm',    defaultValue: 30,   type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      OPERATIONS,
    ],
  },
]

// ─── GRINDING TYPES ───────────────────────────────────────────────────────────

const GRINDING_TYPES: OperationType[] = [
  {
    id: 'feedthrough_grinding', category: 'grinding', label: 'Feedthrough grinding', formulaKey: 'feedthrough_grinding',
    fields: [
      DESIGNATION,
      { key: 'd_grinding_wheel_mm',   label: 'Diameter of grinding wheel',     unit: 'mm',    defaultValue: 300, type: 'number', min: 1, section: 'basic' } as FieldDef,
      { key: 'width_grinding_wheel_mm',label: 'Width of grinding wheel',        unit: 'mm',    defaultValue: 50,  type: 'number', min: 1, section: 'basic' } as FieldDef,
      { key: 'd_workpiece_mm',        label: 'Diameter of workpiece',           unit: 'mm',    defaultValue: 20,  type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'l_workpiece_mm',        label: 'Length of workpiece',             unit: 'mm',    defaultValue: 100, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'rot_speed_workpiece_m_per_sec', label: 'Rotational speed of workpiece', unit: 'm/sec', defaultValue: 0.3, type: 'number', min: 0.01, step: 0.05, section: 'basic' } as FieldDef,
      { key: 'angle_regulating_wheel_deg', label: 'Angle of regulating wheel', unit: '°',     defaultValue: 2,   type: 'number', min: 0.1, max: 10, step: 0.1, section: 'basic' } as FieldDef,
    ],
  },
  {
    id: 'centerless_plunge_grinding', category: 'grinding', label: 'Centerless plunge grinding', formulaKey: 'plunge_grinding',
    fields: [
      DESIGNATION,
      { key: 'd_after_mm',      label: 'Diameter after grinding',    unit: 'mm',    defaultValue: 20,  type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'd_wheel_mm',      label: 'Diameter of grinding wheel', unit: 'mm',    defaultValue: 300, type: 'number', min: 1, section: 'basic' } as FieldDef,
      { key: 'safety_dist_mm',  label: 'Safety distance',            unit: 'mm',    defaultValue: 0.5, type: 'number', min: 0, step: 0.1, section: 'basic' } as FieldDef,
      { key: 'vc_grinding_m_per_sec', label: 'Cutting speed of grinding wheel', unit: 'm/sec', defaultValue: 25, type: 'number', min: 1, section: 'basic' } as FieldDef,
      OPERATIONS,
    ],
  },
  {
    id: 'gear_grinding', category: 'grinding', label: 'Gear grinding', formulaKey: 'gear_grinding',
    fields: [
      DESIGNATION,
      { key: 'module_mm',       label: 'Normal module',   unit: 'mm', defaultValue: 1,  type: 'number', min: 0.1, step: 0.1, section: 'basic' } as FieldDef,
      { key: 'num_teeth',       label: 'Number of teeth',              defaultValue: 20, type: 'number', min: 1, step: 1, section: 'basic' } as FieldDef,
      { key: 'tooth_width_mm',  label: 'Tooth width',     unit: 'mm', defaultValue: 20, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'pressure_angle_deg', label: 'Pressure angle', unit: '°', defaultValue: 20, type: 'number', min: 10, step: 0.5, section: 'basic' } as FieldDef,
      { key: 'helix_angle_deg', label: 'Helix angle',      unit: '°', defaultValue: 0,  type: 'number', min: 0, step: 0.5, section: 'basic' } as FieldDef,
      { key: 'margin_mm',       label: 'Margin',           unit: 'mm', defaultValue: 0.1,type: 'number', min: 0, step: 0.01, section: 'basic' } as FieldDef,
      { key: 'radial_infeed_mm',label: 'Radial infeed',    unit: 'mm', defaultValue: 0.02, type: 'number', min: 0.001, step: 0.005, section: 'detailed' } as FieldDef,
      { key: 'vc_m_per_sec',    label: 'Cutting speed (vc)', unit: 'm/sec', defaultValue: 63, type: 'number', min: 1, section: 'detailed' } as FieldDef,
      { key: 'd_tool_mm',       label: 'Tool diameter',    unit: 'mm', defaultValue: 200, type: 'number', min: 1, section: 'detailed' } as FieldDef,
      { key: 'num_gears',       label: 'Number of gears',              defaultValue: 1,  type: 'number', min: 1, section: 'detailed' } as FieldDef,
      { key: 'feed_rate_vf_mm', label: 'Feed rate (vf)',   unit: 'mm', defaultValue: 1,  type: 'number', min: 0.01, step: 0.1, section: 'detailed' } as FieldDef,
    ],
  },
  {
    id: 'grinding_between_centers', category: 'grinding', label: 'Grinding between centers', formulaKey: 'grinding_between_centers',
    fields: [
      DESIGNATION,
      { key: 'l_workpiece_mm',    label: 'Length of workpiece',           unit: 'mm',    defaultValue: 100, type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'num_cuts',          label: 'Number of cuts (i)',                            defaultValue: 3,   type: 'number', min: 1, step: 1, section: 'basic' } as FieldDef,
      { key: 'd_workpiece_mm',    label: 'Diameter of workpiece',         unit: 'mm',    defaultValue: 30,  type: 'number', min: 0.1, section: 'basic' } as FieldDef,
      { key: 'ratio_q',           label: 'Ratio q (vc_wheel / vc_work)',                  defaultValue: 60,  type: 'number', min: 1, section: 'basic' } as FieldDef,
      { key: 'vc_grinding_m_per_sec', label: 'Cutting speed of grinding wheel', unit: 'm/sec', defaultValue: 25, type: 'number', min: 1, section: 'basic' } as FieldDef,
      { key: 'width_grinding_wheel_mm', label: 'Width of grinding wheel', unit: 'mm',   defaultValue: 40,  type: 'number', min: 1, section: 'basic' } as FieldDef,
      OPERATIONS,
    ],
  },
]

// ─── OTHER TYPES ──────────────────────────────────────────────────────────────

const OTHER_TYPES: OperationType[] = [
  {
    id: 'pick_and_place', category: 'other', label: 'Pick and place', formulaKey: 'manual_ct',
    fields: [
      DESIGNATION,
      { key: 'manual_ct_min', label: 'Cycle time (manual entry)', unit: 'min', defaultValue: 0.5, type: 'number', min: 0, step: 0.01, section: 'basic' } as FieldDef,
      OPERATIONS,
    ],
  },
  {
    id: 'cutting', category: 'other', label: 'Cutting', formulaKey: 'manual_ct',
    fields: [
      DESIGNATION,
      { key: 'manual_ct_min', label: 'Cycle time (manual entry)', unit: 'min', defaultValue: 0.5, type: 'number', min: 0, step: 0.01, section: 'basic' } as FieldDef,
      OPERATIONS,
    ],
  },
  {
    id: 'punching_nibbling', category: 'other', label: 'Punching and nibbling', formulaKey: 'manual_ct',
    fields: [
      DESIGNATION,
      { key: 'manual_ct_min', label: 'Cycle time (manual entry)', unit: 'min', defaultValue: 1.0, type: 'number', min: 0, step: 0.01, section: 'basic' } as FieldDef,
      OPERATIONS,
    ],
  },
]

// ─── Master list ──────────────────────────────────────────────────────────────

export const ALL_OPERATION_TYPES: OperationType[] = [
  ...MILLING_TYPES,
  ...TURNING_TYPES,
  ...DRILLING_TYPES,
  ...GRINDING_TYPES,
  ...OTHER_TYPES,
]

export const OPERATION_TYPE_BY_ID = Object.fromEntries(
  ALL_OPERATION_TYPES.map(t => [t.id, t])
) as Record<string, OperationType>

export const OPERATION_TYPES_BY_CATEGORY: Record<OperationCategory, OperationType[]> = {
  milling:  MILLING_TYPES,
  turning:  TURNING_TYPES,
  drilling: DRILLING_TYPES,
  grinding: GRINDING_TYPES,
  other:    OTHER_TYPES,
}

export const CATEGORY_LABELS: Record<OperationCategory, string> = {
  milling:  'Milling',
  turning:  'Turning',
  drilling: 'Drilling',
  grinding: 'Grinding',
  other:    'Others',
}
