import type { CommodityType, ProcurementType, SourceTier } from './quotation';
import type { DimensionsJson } from './part';

// ─── Process Step ─────────────────────────────────────────────────────────────

export interface ProcessStep {
  step_number: number;
  process_name: string;
  machine_model?: string | null;
  notes?: string | null;
}

// ─── Feature feasibility check ────────────────────────────────────────────────

export interface AIFeatureFeasibilityCheck {
  feature: string;
  type: string;
  dimension: string;
  status: 'feasible' | 'marginal' | 'infeasible';
  reason: string;
  process_impact: string;
}

// ─── Drawing Analysis Result ──────────────────────────────────────────────────

export interface DrawingAnalysisResult {
  part_name: string;
  part_number: string | null;
  commodity_type: CommodityType | null;
  material_grade: string | null;
  manufacturing_process: string | null;
  surface_finish: string | null;
  tolerance_class: string | null;
  dimensions_json: DimensionsJson | null;
  net_weight_g: number | null;
  feasibility: 'feasible' | 'feasible_with_changes' | 'not_feasible' | 'unknown';
  feasibility_notes: string | null;
  inferred_process_steps: ProcessStep[];
  confidence_score: number;
  raw_analysis: Record<string, unknown>;
  feature_feasibility_checks?: AIFeatureFeasibilityCheck[] | null;
}

// ─── Cost Line (AI output shape, before DB write) ─────────────────────────────

export interface AICostLine {
  category: string;
  label: string;
  value_eur: number;
  source_tier: SourceTier;
  source_ref: string | null;
  is_one_time: boolean;
  notes: string | null;
  sort_order: number;
}

// ─── Machining parameters per cycle time step ─────────────────────────────────

export type MachiningCategory =
  | 'milling'
  | 'turning'
  | 'drilling'
  | 'reaming'
  | 'boring'
  | 'tapping'
  | 'grinding'
  | 'gear_hobbing'
  | 'gear_broaching'
  | 'other'

export interface AIMachiningParams {
  category: MachiningCategory;
  subtype: string;
  feature_description: string | null;

  // Milling
  milling_axes?: '3-axis' | '4-axis' | '5-axis' | null;
  num_setups?: number | null;
  tool_diameter_mm?: number | null;
  num_teeth?: number | null;
  max_cutting_depth_ap_mm?: number | null;
  feed_per_tooth_fz_mm?: number | null;
  cutting_speed_vc_m_min?: number | null;
  cutting_width_factor_pct?: number | null;
  shear_strength_mpa?: number | null;
  feature_length_mm?: number | null;
  feature_width_mm?: number | null;
  feature_depth_mm?: number | null;

  // Turning
  min_diameter_mm?: number | null;
  max_diameter_mm?: number | null;
  horizontal_length_mm?: number | null;
  feed_per_rev_fn_mm?: number | null;
  max_layer_width_mm?: number | null;
  tool_width_mm?: number | null;

  // Drilling / Reaming / Boring
  hole_diameter_mm?: number | null;
  hole_depth_mm?: number | null;
  nose_angle_deg?: number | null;
  bore_diameter_mm?: number | null;
  bore_length_mm?: number | null;

  // Tapping
  thread_pitch_mm?: number | null;
  tap_diameter_mm?: number | null;
  thread_length_mm?: number | null;

  // Grinding
  grinding_wheel_diameter_mm?: number | null;
  grinding_wheel_width_mm?: number | null;
  workpiece_diameter_mm?: number | null;
  workpiece_length_mm?: number | null;
  workpiece_speed_m_sec?: number | null;
  cutting_speed_grinding_m_sec?: number | null;
  num_cuts?: number | null;
  radial_infeed_mm?: number | null;

  // Common
  tool_move_time_s: number;
  operations_count: number;
}

export interface AIMachineHourlyRate {
  machine_name: string | null;
  machine_purchase_cost_eur: number | null;
  machine_lifetime_years: number | null;
  annual_production_hours: number | null;
  utilization_pct: number | null;
  power_kw: number | null;
  energy_cost_eur_kwh: number | null;
  depreciation_pct: number | null;
  maintenance_pct_annual: number | null;
  consumable_pct: number | null;
  floor_space_cost_eur_yr: number | null;
  computed_machine_rate_eur_hr: number | null;
}

// ─── Weight calculation derivation ───────────────────────────────────────────

export interface AIWeightCalc {
  method: 'volume_x_density' | 'direct' | 'estimated';
  dimensions_used: Record<string, number | null>;
  volume_formula: string;
  volume_cm3: number | null;
  density_material: string | null;
  density_g_cm3: number | null;
  gross_weight_g: number | null;
  scrap_allowance_pct: number | null;
  net_weight_g: number | null;
  note: string | null;
}

// ─── Cycle Time Step (AI output shape) ───────────────────────────────────────

export interface AICycleTimeStep {
  step_number: number;
  process_name: string;
  machine_model: string | null;
  cycle_time_sec: number | null;
  setup_time_min: number | null;
  labour_cost_eur: number | null;
  machine_cost_eur: number | null;
  machine_rate_eur_hr: number | null;
  labour_rate_eur_hr: number | null;
  notes: string | null;
  source_tier: SourceTier;
  machining_params?: AIMachiningParams | null;
  machine_rate_basis?: AIMachineHourlyRate | null;
}

export interface AIOverheadDetail {
  overhead_pct: number;
  burden_pct: number;
  qc_pct: number;
  base_cost_eur: number;
}

// ─── Material Breakdown (AI output shape) ─────────────────────────────────────

export interface AIMaterialBreakdown {
  material_name: string;
  material_grade: string | null;
  quantity_kg: number | null;
  price_per_kg_eur: number | null;
  scrap_pct: number | null;
  total_cost_eur: number | null;
  source_tier: SourceTier;
  source_ref: string | null;
  notes: string | null;
}

// ─── Assumption (AI output shape) ─────────────────────────────────────────────

export interface AIAssumption {
  field_name: string;
  assumed_value: string;
  impact_eur: number | null;
  notes: string | null;
}

// ─── Value Engineering Suggestion (AI output shape) ───────────────────────────

export interface AIValueEngineering {
  suggestion: string;
  saving_eur: number | null;
  saving_pct: number | null;
  effort: 'low' | 'medium' | 'high' | null;
  category: string | null;
  notes: string | null;
}

// ─── Cost Estimate Result ────────────────────────────────────────────────────

export interface CostEstimateResult {
  confidence_score: number;
  kb_coverage_pct: number;
  cost_lines: AICostLine[];
  cycle_time_steps: AICycleTimeStep[];
  material_breakdowns: AIMaterialBreakdown[];
  assumptions: AIAssumption[];
  value_engineering: AIValueEngineering[];
  overall_cost_eur: number;
  final_price_eur: number;
  one_time_cost_eur: number;
  routing_path: string;
  ai_reasoning: string;
  clarification_questions?: string[] | null;
  overhead_detail?: AIOverheadDetail | null;
  weight_calc?: AIWeightCalc | null;
  feasibility_checks?: AIFeatureFeasibilityCheck[] | null;
}

// ─── Part context passed into cost estimator ─────────────────────────────────

export interface CostInputPart {
  id: string;
  part_name: string;
  part_number: string | null;
  drawing_number: string | null;
  commodity_type: CommodityType | null;
  material_grade: string | null;
  dimensions_json: DimensionsJson | null;
  net_weight_g: number | null;
  surface_finish:        string | null;
  tolerance_class:       string | null;
  manufacturing_process: string | null;
}

// ─── Production context passed into cost estimator ───────────────────────────

export interface CostInputProduction {
  supplier_country: string;
  supplier_currency: string;
  annual_volume: number;
  lot_size: number;
  lots_per_year: number;
  shifts_per_day: number;
  annual_production_hours: number;
  procurement_type: ProcurementType;
  current_cart_price?: number | null;
  target_cart_price?: number | null;
}

// ─── Cost Input (full payload to AI cost engine) ─────────────────────────────

export interface CostInput {
  quotation_id: string;
  part: CostInputPart;
  production: CostInputProduction;
  drawing_analysis: DrawingAnalysisResult | null;
  cad_metadata_block?: string | null;
  modified_process_steps: ProcessStep[] | null;
  exchange_rate: number;
  exchange_rate_source: string;
  force_regenerate?: boolean;
  user_id?: string;
  is_bulk?: boolean;
  additional_context?: string | null;
}

// ─── AI Query / Regenerate Results ───────────────────────────────────────────

export interface AIQueryResult {
  answer: string;
  sources: Array<{
    document_id: string;
    chunk_id: string;
    relevance_score: number;
    excerpt: string;
  }>;
  confidence: number;
  tokens_used: number;
}

export interface AIRegenerateResult {
  quotation_id: string;
  previous_cost_eur: number | null;
  new_cost_eur: number;
  delta_eur: number;
  estimate: CostEstimateResult;
  version_created: boolean;
  new_version_number: number | null;
}
