import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://eqiecntollhgfxmmbize.supabase.co';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVxaWVjbnRvbGxoZ2Z4bW1iaXplIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjA5ODc5ODEsImV4cCI6MjA3NjU2Mzk4MX0.5Y-xXVwjPuD8kVe50BFfg1QwihscdlYk20XCSgG4fOY';

// Store Supabase URL in localStorage for callback pages
if (typeof window !== 'undefined') {
  localStorage.setItem('VITE_SUPABASE_URL', supabaseUrl);
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    flowType: 'implicit',
  },
  global: {
    headers: {
      'x-client-info': 'yacht-management-system'
    }
  }
});

export type UserRole = 'owner' | 'manager' | 'staff' | 'mechanic' | 'master' | 'tablet';

export interface ServiceParts {
  fuel_type?: string;
  oil_filter_part_number?: string;
  oil_filter_alt1?: string;
  oil_filter_alt2?: string;
  fuel_filter_part_number?: string;
  fuel_filter_alt1?: string;
  fuel_filter_alt2?: string;
  impeller_part_number?: string;
  impeller_alt1?: string;
  impeller_alt2?: string;
  belt1_part_number?: string;
  belt1_alt1?: string;
  belt1_alt2?: string;
  belt2_part_number?: string;
  belt2_alt1?: string;
  belt2_alt2?: string;
  oil_weight?: string;
  oil_quantity?: string;
  spark_plug_part_number?: string;
  distributor_cap_part_number?: string;
  rotor_part_number?: string;
  plug_wires_part_number?: string;
}

export interface YachtEngine extends ServiceParts {
  id: string;
  yacht_id: string;
  label: string;
  description: string;
  model_number?: string;
  serial_number?: string;
  season_start_hours: number | null;
  sort_order: number;
  company_id?: string;
  created_at: string;
  updated_at: string;
}

export interface YachtGenerator extends ServiceParts {
  id: string;
  yacht_id: string;
  label: string;
  description: string;
  model_number?: string;
  serial_number?: string;
  season_start_hours: number | null;
  sort_order: number;
  company_id?: string;
  created_at: string;
  updated_at: string;
}

export interface Yacht {
  id: string;
  name: string;
  model?: string;
  manufacturer?: string;
  year?: number;
  description?: string;
  image_url?: string;
  owner_id?: string;
  company_id?: string;
  hull_number?: string;
  size?: string;
  port_engine?: string;
  starboard_engine?: string;
  port_generator?: string;
  starboard_generator?: string;
  marina_name?: string;
  slip_location?: string;
  wifi_name?: string;
  wifi_password?: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  yacht_engines?: YachtEngine[];
  yacht_generators?: YachtGenerator[];
}

export interface UserProfile {
  id: string;
  user_id: string;
  role: UserRole;
  yacht_id?: string;
  first_name?: string;
  last_name?: string;
  phone?: string;
  email?: string;
  street?: string;
  city?: string;
  state?: string;
  zip_code?: string;
  must_change_password?: boolean;
  notification_email?: string;
  secondary_email?: string;
  secondary_phone?: string;
  email_notifications_enabled?: boolean;
  sms_notifications_enabled?: boolean;
  notification_phone?: string;
  is_active?: boolean;
  last_sign_in_at?: string;
  last_sign_out_at?: string;
  trip_number?: string;
  trip_start_date?: string;
  trip_end_date?: string;
  can_approve_repairs?: boolean;
  can_approve_billing?: boolean;
  rate_of_pay?: number | null;
  company_id?: string;
  camera_only?: boolean;
  created_at: string;
  updated_at: string;
}

export interface YachtBookingOwner {
  id: string;
  booking_id: string;
  owner_name: string;
  owner_contact?: string;
  created_at: string;
}

export interface OffseasonTripRequest {
  id: string;
  booking_id: string;
  yacht_id: string;
  requested_by: string;
  status: 'pending' | 'approved' | 'denied' | 'closed';
  requested_at: string;
  decided_at?: string | null;
  decided_by?: string | null;
  company_id?: string | null;
  created_at: string;
  user_profiles?: {
    first_name?: string;
    last_name?: string;
    email?: string;
  } | null;
}

export interface YachtBooking {
  id: string;
  yacht_id: string;
  user_id: string;
  start_date: string;
  end_date: string;
  checked_in: boolean;
  checked_out: boolean;
  notes?: string;
  owner_name?: string;
  owner_contact?: string;
  departure_time?: string;
  arrival_time?: string;
  oil_change_needed?: boolean;
  oil_change_notes?: string | null;
  is_offseason?: boolean;
  offseason_status?: 'open' | 'pending' | 'approved' | null;
  created_at: string;
  updated_at: string;
  yacht_booking_owners?: YachtBookingOwner[];
}

export interface MaintenanceRequest {
  id: string;
  yacht_id: string;
  user_id: string;
  subject: string;
  description: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled';
  assigned_to?: string;
  created_at: string;
  updated_at: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  yacht_name?: string;
}

export interface Customer {
  id: string;
  customer_type: 'individual' | 'business';
  first_name?: string;
  last_name?: string;
  business_name?: string;
  email?: string;
  phone?: string;
  secondary_phone?: string;
  address_line1?: string;
  address_line2?: string;
  city?: string;
  state?: string;
  zip_code?: string;
  notes?: string;
  is_active: boolean;
  created_by?: string;
  created_at: string;
  updated_at: string;
}

export interface CustomerVessel {
  id: string;
  customer_id: string;
  vessel_name: string;
  manufacturer?: string;
  model?: string;
  year?: number;
  length_feet?: number;
  hull_number?: string;
  registration_number?: string;
  engine_make?: string;
  engine_model?: string;
  fuel_type?: string;
  notes?: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface RepairRequest {
  id: string;
  yacht_id?: string;
  submitted_by: string;
  title: string;
  description?: string;
  file_url?: string;
  file_name?: string;
  status: 'pending' | 'approved' | 'rejected' | 'completed';
  approved_by?: string;
  approval_notes?: string;
  is_retail_customer?: boolean;
  customer_name?: string;
  customer_phone?: string;
  customer_email?: string;
  customer_id?: string;
  vessel_id?: string;
  estimated_repair_cost?: string;
  final_invoice_amount?: string;
  invoice_file_url?: string;
  invoice_file_name?: string;
  completed_by?: string;
  completed_at?: string;
  billed_at?: string;
  estimate_email_sent_at?: string;
  estimate_email_recipient?: string;
  resend_email_id?: string;
  resend_email_ids?: string[];
  estimate_recipient_engagement?: Record<string, {
    email?: string;
    status?: string;
    sent_at?: string;
    delivered_at?: string;
    opened_at?: string;
    clicked_at?: string;
    bounced_at?: string;
    open_count?: number;
    click_count?: number;
  }>;
  email_opened_at?: string;
  email_delivered_at?: string;
  email_clicked_at?: string;
  email_bounced_at?: string;
  email_open_count?: number;
  email_click_count?: number;
  created_at: string;
  updated_at: string;
  customers?: Customer;
  customer_vessels?: CustomerVessel;
  yachts?: {
    name: string;
  };
}

export interface RepairRequestNote {
  id: string;
  repair_request_id: string;
  user_id: string;
  note_text: string;
  note_type?: 'general' | 'issue_found' | 'resolved' | 'work_order_needed';
  is_internal: boolean;
  company_id?: string;
  created_at: string;
  updated_at: string;
  user_profiles?: {
    first_name: string;
    last_name: string;
    role: string;
  };
}

export interface OwnerChatMessage {
  id: string;
  yacht_id: string;
  user_id: string;
  message: string;
  created_at: string;
  updated_at: string;
}

export interface EducationVideo {
  id: string;
  title: string;
  description: string;
  video_url: string;
  thumbnail_url?: string;
  category: string;
  yacht_id?: string;
  duration_seconds?: number;
  order_index: number;
  created_at: string;
  updated_at: string;
}

export type InspectionType = 'check_in' | 'check_out';
export type ConditionRating = 'excellent' | 'good' | 'fair' | 'poor';

export interface TripInspection {
  id: string;
  booking_id: string | null;
  yacht_id: string;
  inspector_id?: string;
  inspection_type: InspectionType;
  inspection_date: string;
  hull_condition: ConditionRating;
  hull_notes?: string;
  deck_condition: ConditionRating;
  deck_notes?: string;
  cabin_condition: ConditionRating;
  cabin_notes?: string;
  galley_condition: ConditionRating;
  galley_notes?: string;
  head_condition: ConditionRating;
  head_notes?: string;
  navigation_equipment: ConditionRating;
  navigation_notes?: string;
  safety_equipment: ConditionRating;
  safety_notes?: string;
  engine_condition: ConditionRating;
  engine_notes?: string;
  fuel_level?: number;
  water_level?: number;
  overall_condition: ConditionRating;
  additional_notes?: string;
  issues_found: boolean;
  port_engine_hours?: number | null;
  stbd_engine_hours?: number | null;
  port_gen_hours?: number | null;
  stbd_gen_hours?: number | null;
  created_at: string;
  updated_at: string;
}

export interface SalvageReport {
  id: string;
  report_number: string;
  estimate_id: string | null;
  company_id: string | null;
  yacht_id: string | null;
  vessel_name: string | null;
  owner_name: string | null;
  owner_phone: string | null;
  owner_email: string | null;
  owner_address: string | null;
  owner_mailing_address: string | null;
  insurance_company: string | null;
  policy_number: string | null;
  claim_number: string | null;
  adjuster_name: string | null;
  adjuster_phone: string | null;
  adjuster_email: string | null;
  date_of_loss: string | null;
  date_of_service: string | null;
  gps_latitude: string | null;
  gps_longitude: string | null;
  vessel_depth: string | null;
  underwater_condition: string | null;
  vessel_description_prior: string | null;
  diesel_gallons: string | null;
  gas_gallons: string | null;
  findings: string | null;
  status: 'draft' | 'complete';
  created_by: string | null;
  created_at: string;
  updated_at: string;
  email_sent_at?: string | null;
  email_recipients?: string | null;
  email_cc_recipients?: string | null;
  email_resend_id?: string | null;
  email_delivered_at?: string | null;
  email_opened_at?: string | null;
  email_clicked_at?: string | null;
  email_bounced_at?: string | null;
  email_open_count?: number;
  email_click_count?: number;
  salvage_report_media?: SalvageReportMedia[];
  salvage_report_email_logs?: SalvageReportEmailLog[];
  estimates?: { estimate_number: string; customer_name: string | null; customer_email: string | null; customer_phone: string | null; yachts?: { name: string } };
  yachts?: { name: string };
}

export interface SalvageReportMedia {
  id: string;
  salvage_report_id: string;
  media_type: 'photo_prior' | 'photo_loss' | 'video_loss';
  file_url: string;
  file_name: string;
  caption: string | null;
  sort_order: number;
  created_at: string;
}

export interface SalvageReportEmailLog {
  id: string;
  salvage_report_id: string;
  company_id: string | null;
  sent_by: string | null;
  sent_by_name: string | null;
  recipient_emails: string;
  cc_emails: string | null;
  subject: string | null;
  message: string | null;
  resend_email_id: string | null;
  sent_at: string;
  delivered_at: string | null;
  opened_at: string | null;
  clicked_at: string | null;
  bounced_at: string | null;
  open_count: number;
  click_count: number;
}

export interface YachtHistoryLog {
  id: string;
  yacht_id: string;
  yacht_name: string;
  action: string;
  created_at: string;
  created_by?: string;
  created_by_name?: string;
  reference_id?: string;
  reference_type?: string;
}

export interface OwnerHandoffInspection {
  id: string;
  yacht_id: string;
  inspector_id?: string;
  inspection_date: string;
  trip_issues?: string;
  trip_issues_notes?: string;
  boat_damage?: string;
  boat_damage_notes?: string;
  shore_cords_inverters?: string;
  shore_cords_inverters_notes?: string;
  engine_generator_fuel?: string;
  engine_generator_fuel_notes?: string;
  toy_tank_fuel?: string;
  toy_tank_fuel_notes?: string;
  propane_tanks?: string;
  propane_tanks_notes?: string;
  boat_cleaned?: string;
  boat_cleaned_notes?: string;
  repairs_completed?: string;
  repairs_completed_notes?: string;
  owners_called?: string;
  owners_called_notes?: string;
  additional_notes?: string;
  issues_found: boolean;
  created_at: string;
  updated_at: string;
}

export interface YachtDocument {
  id: string;
  yacht_id: string;
  document_name: string;
  file_url: string;
  file_type?: string;
  file_size?: number;
  uploaded_by?: string;
  uploaded_by_name?: string;
  notes?: string;
  created_at: string;
  updated_at: string;
}

export interface YachtInvoice {
  id: string;
  yacht_id: string;
  repair_request_id?: string;
  invoice_amount: string;
  invoice_amount_numeric?: number;
  invoice_file_url?: string;
  invoice_file_name?: string;
  repair_title: string;
  invoice_year: number;
  invoice_date: string;
  completed_by?: string;
  stripe_payment_intent_id?: string;
  stripe_checkout_session_id?: string;
  payment_status?: string;
  payment_method?: string;
  paid_at?: string;
  stripe_customer_id?: string;
  payment_link_url?: string;
  payment_email_sent_at?: string;
  resend_email_id?: string;
  payment_email_delivered_at?: string;
  payment_email_opened_at?: string;
  payment_link_clicked_at?: string;
  payment_email_bounced_at?: string;
  email_open_count?: number;
  email_click_count?: number;
  payment_confirmation_email_sent_at?: string;
  payment_confirmation_resend_id?: string;
  payment_email_recipient?: string;
  payment_method_type?: string;
  credit_amount?: number;
  qbo_invoice_id?: string;
  qbo_synced_at?: string;
  created_at: string;
  updated_at: string;
  yachts?: {
    name: string;
  };
}

export interface YachtBudget {
  id: string;
  yacht_id: string;
  budget_year: number;
  budget_amount: number;
  management_fees: number;
  trip_inspection_fees: number;
  spring_startup_cost: number;
  oil_change_200hr: number;
  oil_change_600hr: number;
  preventive_maintenance: number;
  winter_repairs_upgrades: number;
  winterizations: number;
  misc_1: number;
  misc_2: number;
  annual_management_fee?: number;
  season_trip_fees?: number;
  off_season_trip_fees?: number;
  approved_at?: string | null;
  approved_by?: string | null;
  estimate_id?: string | null;
  estimate_created_at?: string | null;
  created_at: string;
  updated_at: string;
  created_by?: string;
  updated_by?: string;
}

export interface AdminNotification {
  id: string;
  yacht_id: string;
  user_id: string;
  message: string;
  notification_type?: string;
  reference_id?: string;
  completed_by?: string;
  completed_at?: string;
  created_at: string;
  updated_at: string;
}

export interface StaffMessage {
  id: string;
  message: string;
  notification_type?: string;
  reference_id?: string;
  created_by: string;
  is_read?: boolean;
  created_at: string;
  updated_at?: string;
  completed_by?: string;
  completed_at?: string;
  email_subject?: string;
  email_body?: string;
  email_recipients?: Array<{ email: string; name: string }>;
  email_cc_recipients?: string[];
  yacht_name?: string;
  email_sent_at?: string;
  resend_email_id?: string;
  email_delivered_at?: string;
  email_opened_at?: string;
  email_clicked_at?: string;
  email_bounced_at?: string;
  email_open_count?: number;
  email_click_count?: number;
}

export interface Appointment {
  id: string;
  date: string;
  time: string;
  name: string;
  phone: string;
  email: string;
  yacht_id: string;
  problem_description: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  yachts?: {
    name: string;
  };
  start_date?: string;
  end_date?: string;
  owner_name?: string;
  owner_contact?: string;
  departure_time?: string;
  arrival_time?: string;
  is_appointment?: boolean;
}

export type AgreementStatus = 'draft' | 'pending_approval' | 'approved' | 'rejected' | 'expired';

export interface VesselManagementAgreement {
  id: string;
  yacht_id: string;
  submitted_by: string;
  season_year: number;
  season_name: string;
  start_date: string;
  end_date: string;
  status: AgreementStatus;
  manager_name: string;
  manager_email: string;
  manager_phone?: string;
  manager_address?: string;
  owner_entity_name?: string | null;
  owner_entity_type?: string | null;
  signer_title?: string | null;
  notice_address?: string | null;
  vessel_name: string;
  vessel_make_model?: string;
  vessel_year?: number;
  vessel_length?: string;
  vessel_hull_number?: string;
  management_scope?: string;
  maintenance_plan?: string;
  usage_restrictions?: string;
  financial_terms?: string;
  insurance_provider?: string;
  insurance_policy_number?: string;
  insurance_expiration?: string;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  emergency_contact_relationship?: string;
  special_provisions?: string;
  additional_services?: string;
  estimated_trips?: number;
  per_trip_fee?: number;
  total_trip_cost?: number;
  grand_total?: number;
  contract_date?: string;
  boatco_initial?: string;
  manager_repair_approval_name?: string;
  manager_repair_approval_email?: string;
  manager_repair_approval_phone?: string;
  manager_billing_approval_name?: string;
  manager_billing_approval_email?: string;
  manager_billing_approval_phone?: string;
  boat_wifi_name?: string;
  boat_wifi_password?: string;
  season_trips?: number;
  off_season_trips?: number;
  annual_fee?: number;
  consent_office_scheduling?: boolean;
  consent_payment_terms?: boolean;
  agreed_arrival_time?: string;
  agreed_departure_time?: string;
  owner_signature_name?: string;
  owner_signature_date?: string;
  owner_signature_ip?: string;
  staff_signature_name?: string;
  staff_signature_date?: string;
  staff_signature_ip?: string;
  approved_by?: string;
  approved_at?: string;
  rejection_reason?: string;
  manager_notes?: string;
  pdf_document_id?: string;
  created_at: string;
  updated_at: string;
  submitted_at?: string;
  signing_token?: string;
  signing_token_created_at?: string;
  signing_token_generated_by?: string;
  signing_email_sent_at?: string;
  signing_email_recipient?: string;
  signing_email_resend_id?: string;
  signing_email_delivered_at?: string;
  signing_email_opened_at?: string;
  signing_email_clicked_at?: string;
  signing_email_bounced_at?: string;
  signing_email_open_count?: number;
  signing_email_click_count?: number;
  yachts?: {
    name: string;
  };
}

export type TimeOffType = 'vacation' | 'sick_leave' | 'personal_day' | 'unpaid';
export type TimeOffStatus = 'pending' | 'approved' | 'rejected';

export interface StaffTimeOffRequest {
  id: string;
  user_id: string;
  start_date: string;
  end_date: string;
  start_time?: string | null;
  end_time?: string | null;
  is_partial_day: boolean;
  hours_taken?: number | null;
  time_off_type: TimeOffType;
  status: TimeOffStatus;
  reason?: string;
  submitted_at: string;
  reviewed_by?: string;
  reviewed_at?: string;
  review_notes?: string;
  created_at: string;
  updated_at: string;
  user_profiles?: {
    first_name?: string;
    last_name?: string;
    role: UserRole;
  };
}

export interface StaffSchedule {
  id: string;
  user_id: string;
  day_of_week: number;
  is_working_day: boolean;
  start_time?: string;
  end_time?: string;
  notes?: string;
  created_at: string;
  updated_at: string;
  requires_approval?: boolean;
  approval_status?: 'approved' | 'denied' | 'pending' | 'not_required';
  approved_by?: string;
  approved_at?: string;
  denial_reason?: string;
  user_profiles?: {
    first_name: string;
    last_name: string;
    role: string;
  };
  approver?: {
    first_name: string;
    last_name: string;
  };
}

export const isStaffRole = (role?: UserRole): boolean => {
  return role === 'staff' || role === 'mechanic' || role === 'master';
};

export const isManagerRole = (role?: UserRole): boolean => {
  return role === 'manager' || role === 'master';
};

export const isStaffOrManager = (role?: UserRole): boolean => {
  return role === 'staff' || role === 'mechanic' || role === 'master' || role === 'manager';
};

export const isMasterRole = (role?: UserRole): boolean => {
  return role === 'master';
};

export const isOwnerRole = (role?: UserRole): boolean => {
  return role === 'owner';
};

export const canManageUsers = (role?: UserRole): boolean => {
  return role === 'staff' || role === 'master';
};

export const canManageYacht = (role?: UserRole): boolean => {
  return role === 'staff' || role === 'manager' || role === 'master' || role === 'mechanic';
};

export const canAccessAllYachts = (role?: UserRole): boolean => {
  return role === 'staff' || role === 'master';
};

export const logYachtActivity = async (
  yachtId: string,
  yachtName: string,
  action: string,
  userId?: string,
  userName?: string,
  referenceId?: string,
  referenceType?: string
) => {
  try {
    const { error } = await supabase.from('yacht_history_logs').insert({
      yacht_id: yachtId,
      yacht_name: yachtName,
      action,
      created_by: userId,
      created_by_name: userName,
      reference_id: referenceId,
      reference_type: referenceType
    });
    if (error) throw error;
  } catch (error) {
    console.error('Error logging yacht activity:', error);
  }
};
