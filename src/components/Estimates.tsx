import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { supabase } from '../lib/supabase';
import { Plus, FileText, AlertCircle, AlertTriangle, CreditCard as Edit2, Trash2, Check, X, ChevronDown, ChevronUp, Printer, CheckCircle, XCircle, Package, Archive, RotateCcw, Search, User, ClipboardList, Camera, Upload, Image as ImageIcon } from 'lucide-react';
import { generateEstimatePDF, generateTripInspectionPDF, generateWorkOrderPDF } from '../utils/pdfGenerator';
import { findInventoryPartByNumber } from '../utils/partNumberMatching';
import { attachPdfToEstimateSalvageReport, attachPdfToWorkOrderSalvageReport } from '../utils/salvagePdfAttach';
import { getCompanyInfoForPdf } from '../utils/companyInfo';
import { useNotification } from '../contexts/NotificationContext';

const DEFAULT_CUSTOMER_NOTES = `I hereby authorize the above repair work to be done along with necessary materials. It is distinctly understood that all labor and materials so used shall be charged to this job at current billing rates. You and your employees may operate above equipment for purpose of testing, inspecting or delivering at my risk. An express mechanic's lien is acknowledged to secure the amount of repairs thereto. It is understood that this company assumes no responsibility for loss or damage by fire or theft or weather hazards incidental to equipment or materials placed with them for sale, repair or testing. If legal action is necessary to enforce this contract I will pay all reasonable attorney's fees and other costs incurred. All payments are C.O.D. unless prior arrangements are made. If equipment is not removed within 10 days after completion of service, storage charges will accrue at $15 per day.

Customer Signature: _________________________________     Date: ______________`;

interface Estimate {
  id: string;
  estimate_number: string;
  yacht_id: string | null;
  customer_name: string | null;
  customer_email: string | null;
  is_retail_customer: boolean;
  status: string;
  subtotal: number;
  sales_tax_rate: number;
  sales_tax_amount: number;
  shop_supplies_rate: number;
  shop_supplies_amount: number;
  park_fees_rate: number;
  park_fees_amount: number;
  surcharge_rate: number;
  surcharge_cap: number | null;
  surcharge_amount: number;
  discount_percentage: number | null;
  discount_amount: number | null;
  total_amount: number;
  marina_name: string | null;
  manager_name: string | null;
  manager_email: string | null;
  manager_phone: string | null;
  created_at: string;
  yachts?: { name: string };
  deposit_required: boolean;
  deposit_percentage: number | null;
  deposit_amount: number | null;
  archived: boolean;
  repair_request_deposit_status: string | null;
  repair_request_deposit_amount: number | null;
  repair_request_deposit_paid_at: string | null;
  repair_request_deposit_method: string | null;
  repair_requests?: { id: string; status: string; deposit_payment_status: string | null; deposit_amount: number | null; deposit_paid_at: string | null; deposit_payment_method_type: string | null }[];
  is_offseason: boolean;
}

interface EstimateTask {
  id?: string;
  task_name: string;
  task_overview: string;
  task_order: number;
  apply_surcharge: boolean;
  vessel_id?: string | null;
  vessel_source?: 'yacht' | 'customer_vessel' | null;
  lineItems: EstimateLineItem[];
}

interface EstimateLineItem {
  id?: string;
  task_id?: string;
  line_type: 'labor' | 'part' | 'shop_supplies' | 'park_fees' | 'surcharge';
  description: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  is_taxable: boolean;
  labor_code_id?: string | null;
  part_id?: string | null;
  line_order: number;
  work_details?: string | null;
  package_header?: string;
  mercury_part_id?: string | null;
  part_source?: 'inventory' | 'mercury' | 'marine_wholesale' | 'custom' | null;
}

interface EstimatesProps {
  userId: string;
  onCreateSalvageReport?: (estimateId: string) => void;
}

interface ServicePartEntry {
  key: string;
  label: string;
  partNumber: string;
  isTaxable: boolean;
}

const SERVICE_PART_FIELDS: { fieldName: string; altFields: string[]; label: string; includeField: string; altIncludeFields: string[] }[] = [
  { fieldName: 'oil_filter_part_number', altFields: ['oil_filter_alt1', 'oil_filter_alt2'], label: 'Oil Filter', includeField: 'include_oil_filter', altIncludeFields: ['include_oil_filter_alt1', 'include_oil_filter_alt2'] },
  { fieldName: 'fuel_filter_part_number', altFields: ['fuel_filter_alt1', 'fuel_filter_alt2'], label: 'Fuel Filter', includeField: 'include_fuel_filter', altIncludeFields: ['include_fuel_filter_alt1', 'include_fuel_filter_alt2'] },
  { fieldName: 'impeller_part_number', altFields: ['impeller_alt1', 'impeller_alt2'], label: 'Impeller', includeField: 'include_impeller', altIncludeFields: ['include_impeller_alt1', 'include_impeller_alt2'] },
  { fieldName: 'belt1_part_number', altFields: ['belt1_alt1', 'belt1_alt2'], label: 'Belt 1', includeField: 'include_belt1', altIncludeFields: ['include_belt1_alt1', 'include_belt1_alt2'] },
  { fieldName: 'belt2_part_number', altFields: ['belt2_alt1', 'belt2_alt2'], label: 'Belt 2', includeField: 'include_belt2', altIncludeFields: ['include_belt2_alt1', 'include_belt2_alt2'] },
  { fieldName: 'spark_plug_part_number', altFields: [], label: 'Spark Plugs', includeField: 'include_spark_plug', altIncludeFields: [] },
  { fieldName: 'distributor_cap_part_number', altFields: [], label: 'Distributor Cap', includeField: 'include_distributor_cap', altIncludeFields: [] },
  { fieldName: 'rotor_part_number', altFields: [], label: 'Rotor', includeField: 'include_rotor', altIncludeFields: [] },
  { fieldName: 'plug_wires_part_number', altFields: [], label: 'Plug Wires', includeField: 'include_plug_wires', altIncludeFields: [] },
  { fieldName: 'oil_weight', altFields: [], label: 'Oil Weight', includeField: 'include_oil_weight', altIncludeFields: [] },
  { fieldName: 'oil_quantity', altFields: [], label: 'Oil Quantity', includeField: 'include_oil_quantity', altIncludeFields: [] },
  { fieldName: 'kit100_part_number', altFields: [], label: '100 Hour Service Kit', includeField: 'include_kit100', altIncludeFields: [] },
  { fieldName: 'kit300_part_number', altFields: [], label: '300 Hour Service Kit', includeField: 'include_kit300', altIncludeFields: [] },
];

export function Estimates({ userId, onCreateSalvageReport }: EstimatesProps) {
  const { showSuccess, showError } = useNotification();
  const [estimates, setEstimates] = useState<Estimate[]>([]);
  const [yachts, setYachts] = useState<any[]>([]);
  const [managers, setManagers] = useState<any[]>([]);
  const [laborCodes, setLaborCodes] = useState<any[]>([]);
  const [parts, setParts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editingIdRef = React.useRef<string | null>(null);
  const setEditingIdSync = (id: string | null) => {
    editingIdRef.current = id;
    setEditingId(id);
  };
  const [activeTab, setActiveTab] = useState<'active' | 'archived'>('active');
  const [offseasonFilter, setOffseasonFilter] = useState<'all' | 'hide_offseason' | 'offseason_only'>('hide_offseason');

  const [formData, setFormData] = useState({
    is_retail_customer: false,
    yacht_id: '',
    vessel_id: '',
    customer_name: '',
    customer_email: '',
    customer_phone: '',
    marina_name: '',
    manager_name: '',
    manager_email: '',
    manager_phone: '',
    sales_tax_rate: '0.08',
    shop_supplies_rate: '0.05',
    park_fees_rate: '0.02',
    surcharge_rate: '0.03',
    surcharge_cap: '',
    apply_shop_supplies: true,
    apply_park_fees: true,
    discount_percentage: '',
    notes: '',
    customer_notes: DEFAULT_CUSTOMER_NOTES,
    deposit_required: false,
    deposit_type: 'percentage',
    deposit_percentage: '',
    status: 'draft',
    deposit_amount: '',
    work_title: '',
    trip_inspection_id: '',
    is_offseason: false
  });

  const [tasks, setTasks] = useState<EstimateTask[]>([]);
  const tasksRef = useRef<EstimateTask[]>([]);
  tasksRef.current = tasks;
  const [showTaskForm, setShowTaskForm] = useState(false);
  const [taskFormPosition, setTaskFormPosition] = useState<'top' | 'bottom'>('top');
  const [editingTaskIndex, setEditingTaskIndex] = useState<number | null>(null);
  const [expandedTasks, setExpandedTasks] = useState<Set<number>>(new Set());
  const [taskFormData, setTaskFormData] = useState({
    task_name: '',
    task_overview: '',
    vessel_id: ''
  });

  const [showLineItemForm, setShowLineItemForm] = useState(false);
  const [activeTaskIndex, setActiveTaskIndex] = useState<number | null>(null);
  const [editingLineItemIndex, setEditingLineItemIndex] = useState<number | null>(null);
  const [editingPackageHeader, setEditingPackageHeader] = useState<{ taskIndex: number; lineIndex: number } | null>(null);
  const [packageHeaderEditValue, setPackageHeaderEditValue] = useState('');
  const [lineItemFormData, setLineItemFormData] = useState({
    line_type: 'labor' as EstimateLineItem['line_type'],
    description: '',
    quantity: '1',
    unit_price: '0',
    is_taxable: true,
    labor_code_id: '',
    part_id: '',
    part_number_search: '',
    work_details: '',
    mercury_part_id: '',
    marine_wholesale_part_id: '',
    part_source: 'custom' as 'inventory' | 'mercury' | 'marine_wholesale' | 'custom',
    core_charge_amount: '0',
    container_charge_amount: '0',
    part_cost: ''
  });
  const [showAutoSaveIndicator, setShowAutoSaveIndicator] = useState(false);
  const [filteredParts, setFilteredParts] = useState<any[]>([]);
  const [showPartDropdown, setShowPartDropdown] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [mercuryPartsCount, setMercuryPartsCount] = useState<number>(0);
  const [marineWholesaleParts, setMarineWholesaleParts] = useState<any[]>([]);
  const [showApproveModal, setShowApproveModal] = useState(false);
  const [estimateToApprove, setEstimateToApprove] = useState<string | null>(null);
  const [showDenyModal, setShowDenyModal] = useState(false);
  const [estimateToDeny, setEstimateToDeny] = useState<string | null>(null);
  const [showRestoreDraftModal, setShowRestoreDraftModal] = useState(false);
  const [draftToRestore, setDraftToRestore] = useState<any>(null);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [showArchiveModal, setShowArchiveModal] = useState(false);
  const [estimateToArchive, setEstimateToArchive] = useState<string | null>(null);
  const [packages, setPackages] = useState<any[]>([]);
  const [showPackageModal, setShowPackageModal] = useState(false);
  const [selectedPackageId, setSelectedPackageId] = useState<string>('');
  const [salvagePackages, setSalvagePackages] = useState<any[]>([]);
  const [showSalvagePackageModal, setShowSalvagePackageModal] = useState(false);
  const [selectedSalvagePackageId, setSelectedSalvagePackageId] = useState<string>('');
  const [salvageAssets, setSalvageAssets] = useState<any[]>([]);
  const [showSalvageAssetModal, setShowSalvageAssetModal] = useState(false);
  const [selectedSalvageAssetId, setSelectedSalvageAssetId] = useState<string>('');
  const [salvageAssetQty, setSalvageAssetQty] = useState<string>('1');
  const [customers, setCustomers] = useState<any[]>([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [yachtCustomerSearch, setYachtCustomerSearch] = useState('');
  const [showYachtCustomerDropdown, setShowYachtCustomerDropdown] = useState(false);
  const [showNewCustomerForm, setShowNewCustomerForm] = useState(false);
  const [newCustomerForm, setNewCustomerForm] = useState({ customer_type: 'individual' as 'individual' | 'business', first_name: '', last_name: '', business_name: '', email: '', phone: '', address_line1: '', address_line2: '', city: '', state: '', zip_code: '' });
  const [savingNewCustomer, setSavingNewCustomer] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [printWithPartNumbers, setPrintWithPartNumbers] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customerVessels, setCustomerVessels] = useState<any[]>([]);
  const [showNewVesselForm, setShowNewVesselForm] = useState(false);
  const [newVesselForm, setNewVesselForm] = useState({ vessel_name: '', manufacturer: '', model: '', year: '' });
  const [savingNewVessel, setSavingNewVessel] = useState(false);
  const [sendingToAdmin, setSendingToAdmin] = useState(false);
  const [existingRepairRequestId, setExistingRepairRequestId] = useState<string | null>(null);
  const [repairRequestDeposit, setRepairRequestDeposit] = useState<{ status: string | null; amount: number | null; paid_at: string | null; method: string | null } | null>(null);
  const [availableInspections, setAvailableInspections] = useState<any[]>([]);
  const [vesselEngines, setVesselEngines] = useState<any[]>([]);
  const [vesselGenerators, setVesselGenerators] = useState<any[]>([]);
  const [showVesselPartsSummary, setShowVesselPartsSummary] = useState(false);
  const [showServicePartsModal, setShowServicePartsModal] = useState(false);
  const [servicePartsTarget, setServicePartsTarget] = useState<{ type: 'engine' | 'generator'; label: string; parts: ServicePartEntry[] } | null>(null);
  const [servicePartsSelections, setServicePartsSelections] = useState<Record<string, boolean>>({});
  const [servicePartsQuickMode, setServicePartsQuickMode] = useState(false);

  const [estimatePhotos, setEstimatePhotos] = useState<any[]>([]);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoCategory, setPhotoCategory] = useState<'damage' | 'parts' | 'work_needed' | 'general'>('general');
  const photoFileInputRef = useRef<HTMLInputElement>(null);

  const draftLoadedRef = React.useRef(false);

  useEffect(() => {
    if (draftLoadedRef.current) return;
    draftLoadedRef.current = true;
    loadData().then(() => {
      loadDraft(handleEditEstimate);
    });
  }, []);

  useEffect(() => {
    if (showForm && !isSubmitting && (tasks.length > 0 || formData.yacht_id || formData.customer_name)) {
      const draftData = {
        formData,
        tasks,
        editingId: editingIdRef.current,
        timestamp: new Date().toISOString()
      };
      localStorage.setItem('estimate_draft', JSON.stringify(draftData));

      setShowAutoSaveIndicator(true);
      const timer = setTimeout(() => {
        setShowAutoSaveIndicator(false);
      }, 2000);

      return () => clearTimeout(timer);
    }
  }, [formData, tasks, showForm, isSubmitting, editingId]);

  useEffect(() => {
    if (formData.yacht_id) {
      supabase
        .from('trip_inspections')
        .select('id, inspection_date, inspection_type, overall_condition')
        .eq('yacht_id', formData.yacht_id)
        .order('inspection_date', { ascending: false })
        .then(({ data }) => {
          setAvailableInspections(data || []);
        });
    } else {
      setAvailableInspections([]);
      setFormData(prev => ({ ...prev, trip_inspection_id: '' }));
    }
  }, [formData.yacht_id]);

  useEffect(() => {
    let cancelled = false;
    const isYachtCustomer = Boolean(formData.yacht_id && !formData.is_retail_customer);
    const isWalkInVessel = Boolean(formData.vessel_id && formData.is_retail_customer);

    if (!isYachtCustomer && !isWalkInVessel) {
      setVesselEngines([]);
      setVesselGenerators([]);
      setShowVesselPartsSummary(false);
      return;
    }

    setVesselEngines([]);
    setVesselGenerators([]);
    setShowVesselPartsSummary(false);

    const equipmentId = isYachtCustomer ? formData.yacht_id : formData.vessel_id;
    const equipmentSource = isYachtCustomer ? 'yacht' : 'customer';
    loadVesselEquipment(equipmentId, equipmentSource).catch((loadError) => {
      if (cancelled) return;
      console.error('Error loading vessel equipment:', loadError);
      setVesselEngines([]);
      setVesselGenerators([]);
      setShowVesselPartsSummary(false);
    });

    return () => {
      cancelled = true;
    };
  }, [formData.vessel_id, formData.yacht_id, formData.is_retail_customer]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (showPartDropdown && !target.closest('.part-search-container')) {
        setShowPartDropdown(false);
      }
      if (showCustomerDropdown && !target.closest('.customer-search-container')) {
        setShowCustomerDropdown(false);
      }
      if (showYachtCustomerDropdown && !target.closest('.yacht-customer-search-container')) {
        setShowYachtCustomerDropdown(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showPartDropdown, showCustomerDropdown, showYachtCustomerDropdown]);

  const loadData = async () => {
    try {
      setLoading(true);
      setError(null);

      const [estimatesResult, yachtsResult, managersResult, laborResult, partsResult, mercuryCountResult, settingsResult, packagesResult, customersResult, marineWholesaleResult, salvagePackagesResult, salvageAssetsResult] = await Promise.all([
        supabase
          .from('estimates')
          .select('*, yachts(name, manufacturer, model, year), customer_vessels(vessel_name, manufacturer, model, year), repair_requests(id, status, deposit_payment_status, deposit_amount, deposit_paid_at, deposit_payment_method_type)')
          .neq('status', 'converted')
          .eq('archived', false)
          .order('created_at', { ascending: false }),
        supabase
          .from('yachts')
          .select('id, name, marina_name')
          .eq('is_active', true)
          .order('name'),
        supabase
          .from('user_profiles')
          .select('id, yacht_id, first_name, last_name, can_approve_repairs, email, phone')
          .eq('role', 'manager')
          .eq('is_active', true)
          .eq('can_approve_repairs', true),
        supabase
          .from('labor_codes')
          .select('id, code, name, hourly_rate, is_taxable')
          .eq('is_active', true)
          .order('code'),
        supabase
          .from('parts_inventory')
          .select('id, part_number, alternative_part_numbers, name, unit_price, unit_cost, is_taxable')
          .eq('is_active', true)
          .order('part_number'),
        supabase
          .from('mercury_marine_parts')
          .select('id', { count: 'exact', head: true })
          .eq('is_active', true),
        supabase
          .from('estimate_settings')
          .select('*')
          .maybeSingle(),
        supabase
          .from('estimate_packages')
          .select('id, name, description')
          .eq('is_active', true)
          .order('name'),
        supabase
          .from('customers')
          .select('id, customer_type, first_name, last_name, business_name, email, phone')
          .eq('is_active', true)
          .order('last_name'),
        Promise.resolve({ data: [], error: null }),
        supabase
          .from('salvage_asset_packages')
          .select('id, name, description')
          .eq('is_active', true)
          .order('name'),
        supabase
          .from('salvage_assets')
          .select('id, name, category, unit_cost')
          .eq('is_active', true)
          .order('name')
      ]);

      if (salvageAssetsResult?.error) throw salvageAssetsResult.error;

      if (estimatesResult.error) throw estimatesResult.error;
      if (yachtsResult.error) throw yachtsResult.error;
      if (managersResult.error) throw managersResult.error;
      if (laborResult.error) throw laborResult.error;
      if (partsResult.error) throw partsResult.error;
      if (packagesResult.error) throw packagesResult.error;
      if (customersResult.error) throw customersResult.error;

      setEstimates(estimatesResult.data || []);
      setYachts(yachtsResult.data || []);
      setManagers(managersResult.data || []);
      setLaborCodes(laborResult.data || []);
      setParts(partsResult.data || []);
      setMercuryPartsCount(mercuryCountResult.count || 0);
      setPackages(packagesResult.data || []);
      setCustomers(customersResult.data || []);
      setMarineWholesaleParts(marineWholesaleResult.data || []);
      setSalvagePackages(salvagePackagesResult?.data || []);
      setSalvageAssets(salvageAssetsResult?.data || []);

      if (settingsResult.data) {
        setFormData(prev => ({
          ...prev,
          sales_tax_rate: settingsResult.data.sales_tax_rate.toString(),
          shop_supplies_rate: settingsResult.data.shop_supplies_rate.toString(),
          park_fees_rate: settingsResult.data.park_fees_rate.toString(),
          surcharge_rate: settingsResult.data.surcharge_rate.toString(),
          surcharge_cap: settingsResult.data.surcharge_cap != null ? settingsResult.data.surcharge_cap.toString() : ''
        }));
      }
    } catch (err) {
      console.error('Error loading data:', err);
      setError('Failed to load estimates');
    } finally {
      setLoading(false);
    }
  };

  const loadDraft = (editEstimateFn?: (id: string) => void) => {
    try {
      const draftStr = localStorage.getItem('estimate_draft');
      if (draftStr) {
        const draft = JSON.parse(draftStr);
        const draftAge = Date.now() - new Date(draft.timestamp).getTime();
        const oneDay = 24 * 60 * 60 * 1000;

        if (draftAge < oneDay) {
          if (draft.editingId && editEstimateFn) {
            editEstimateFn(draft.editingId);
          } else if (!draft.editingId) {
            setDraftToRestore(draft);
            setShowRestoreDraftModal(true);
          }
        } else {
          localStorage.removeItem('estimate_draft');
        }
      }
    } catch (err) {
      console.error('Error loading draft:', err);
      localStorage.removeItem('estimate_draft');
    }
  };

  const handleRestoreDraft = () => {
    if (draftToRestore) {
      setFormData(draftToRestore.formData);
      const restoredTasks = draftToRestore.tasks.map((task: any) => ({
        ...task,
        lineItems: (task.lineItems || []).map((item: any) => ({
          ...item,
          is_taxable: item.is_taxable ?? true
        }))
      }));
      setTasks(restoredTasks);
      const allTaskIndexes = restoredTasks.map((_: any, index: number) => index);
      setExpandedTasks(new Set(allTaskIndexes));
      if (draftToRestore.editingId) {
        setEditingIdSync(draftToRestore.editingId);
      }
      setShowForm(true);
    }
    setShowRestoreDraftModal(false);
    setDraftToRestore(null);
  };

  const handleDeclineDraft = () => {
    localStorage.removeItem('estimate_draft');
    setShowRestoreDraftModal(false);
    setDraftToRestore(null);
  };

  const handleSaveNewCustomer = async () => {
    const isBusiness = newCustomerForm.customer_type === 'business';
    if (isBusiness && !newCustomerForm.business_name.trim()) return;
    if (!isBusiness && !newCustomerForm.first_name.trim() && !newCustomerForm.last_name.trim()) return;
    setSavingNewCustomer(true);
    try {
      const { data: profileData } = await supabase
        .from('user_profiles')
        .select('company_id')
        .eq('user_id', userId)
        .maybeSingle();
      const { data, error } = await supabase
        .from('customers')
        .insert({
          customer_type: newCustomerForm.customer_type,
          first_name: isBusiness ? null : newCustomerForm.first_name.trim() || null,
          last_name: isBusiness ? null : newCustomerForm.last_name.trim() || null,
          business_name: isBusiness ? newCustomerForm.business_name.trim() : null,
          email: newCustomerForm.email.trim() || null,
          phone: newCustomerForm.phone.trim() || null,
          address_line1: newCustomerForm.address_line1.trim() || null,
          address_line2: newCustomerForm.address_line2.trim() || null,
          city: newCustomerForm.city.trim() || null,
          state: newCustomerForm.state.trim() || null,
          zip_code: newCustomerForm.zip_code.trim() || null,
          is_active: true,
          company_id: profileData?.company_id || null
        })
        .select('id, customer_type, first_name, last_name, business_name, email, phone')
        .single();
      if (error) throw error;
      const updated = [...customers, data].sort((a, b) => (a.last_name || a.business_name || '').localeCompare(b.last_name || b.business_name || ''));
      setCustomers(updated);
      const displayName = isBusiness
        ? data.business_name
        : `${data.first_name || ''} ${data.last_name || ''}`.trim();
      setFormData(prev => ({ ...prev, customer_name: displayName, customer_email: data.email || '', customer_phone: data.phone || '', vessel_id: '' }));
      setCustomerSearch(displayName);
      setYachtCustomerSearch(displayName);
      setSelectedCustomerId(data.id);
      setCustomerVessels([]);
      setShowNewCustomerForm(false);
      setNewCustomerForm({ customer_type: 'individual', first_name: '', last_name: '', business_name: '', email: '', phone: '', address_line1: '', address_line2: '', city: '', state: '', zip_code: '' });
    } catch (err) {
      showError('Failed to save customer');
    } finally {
      setSavingNewCustomer(false);
    }
  };

  const loadVesselEquipment = async (equipmentId: string, source: 'yacht' | 'customer'): Promise<void> => {
    const engineTable = source === 'yacht' ? 'yacht_engines' : 'customer_vessel_engines';
    const generatorTable = source === 'yacht' ? 'yacht_generators' : 'customer_vessel_generators';
    const foreignKey = source === 'yacht' ? 'yacht_id' : 'vessel_id';
    const [enginesRes, gensRes] = await Promise.all([
      supabase.from(engineTable).select('*').eq(foreignKey, equipmentId).order('sort_order', { ascending: true }),
      supabase.from(generatorTable).select('*').eq(foreignKey, equipmentId).order('sort_order', { ascending: true })
    ]);
    if (enginesRes.error) throw enginesRes.error;
    if (gensRes.error) throw gensRes.error;
    setVesselEngines(enginesRes.data || []);
    setVesselGenerators(gensRes.data || []);
    setShowVesselPartsSummary((enginesRes.data?.length || 0) > 0 || (gensRes.data?.length || 0) > 0);
  };

  const loadCustomerVessels = async (customerId: string): Promise<any[]> => {
    try {
      const { data, error } = await supabase
        .from('customer_vessels')
        .select('id, vessel_name, manufacturer, model, year')
        .eq('customer_id', customerId)
        .eq('is_active', true)
        .order('vessel_name');
      if (error) throw error;
      const vessels = data || [];
      setCustomerVessels(vessels);
      return vessels;
    } catch (err) {
      setCustomerVessels([]);
      return [];
    }
  };

  const handleSaveNewVessel = async () => {
    if (!newVesselForm.vessel_name.trim() || !selectedCustomerId) return;
    setSavingNewVessel(true);
    try {
      const { data: profileData } = await supabase
        .from('user_profiles')
        .select('company_id')
        .eq('user_id', userId)
        .maybeSingle();
      const { data, error } = await supabase
        .from('customer_vessels')
        .insert({
          customer_id: selectedCustomerId,
          vessel_name: newVesselForm.vessel_name.trim(),
          manufacturer: newVesselForm.manufacturer.trim() || null,
          model: newVesselForm.model.trim() || null,
          year: newVesselForm.year ? parseInt(newVesselForm.year) : null,
          is_active: true,
          company_id: profileData?.company_id || null
        })
        .select('id, vessel_name, manufacturer, model, year')
        .single();
      if (error) throw error;
      setCustomerVessels(prev => [...prev, data].sort((a, b) => a.vessel_name.localeCompare(b.vessel_name)));
      setFormData(prev => ({ ...prev, vessel_id: data.id }));
      setShowNewVesselForm(false);
      setNewVesselForm({ vessel_name: '', manufacturer: '', model: '', year: '' });
    } catch (err) {
      showError('Failed to save vessel');
    } finally {
      setSavingNewVessel(false);
    }
  };

  const handleYachtChange = async (yachtId: string) => {
    const selectedYacht = yachts.find(y => y.id === yachtId);
    const marinaName = selectedYacht?.marina_name || '';

    let repairManager = managers.find(
      m => m.yacht_id === yachtId && m.can_approve_repairs === true
    );

    if (!repairManager && yachtId) {
      const { data: managerData } = await supabase
        .from('user_profiles')
        .select('id, yacht_id, first_name, last_name, can_approve_repairs, email, phone')
        .eq('yacht_id', yachtId)
        .eq('role', 'manager')
        .eq('can_approve_repairs', true)
        .eq('is_active', true)
        .maybeSingle();
      if (managerData) repairManager = managerData;
    }

    const managerName = repairManager
      ? `${repairManager.first_name} ${repairManager.last_name}`.trim()
      : '';
    const managerEmail = repairManager?.email || '';
    const managerPhone = repairManager?.phone || '';

    setFormData(prev => ({
      ...prev,
      yacht_id: yachtId,
      marina_name: marinaName,
      manager_name: managerName,
      manager_email: managerEmail,
      manager_phone: managerPhone
    }));
  };

  const handleAddTask = () => {
    if (!taskFormData.task_name.trim()) {
      setError('Task name is required');
      return;
    }

    if (editingTaskIndex !== null) {
      const updatedTasks = [...tasks];
      updatedTasks[editingTaskIndex] = {
        ...updatedTasks[editingTaskIndex],
        task_name: taskFormData.task_name,
        task_overview: taskFormData.task_overview,
        vessel_id: taskFormData.vessel_id || null,
        vessel_source: taskFormData.vessel_id ? (formData.is_retail_customer ? 'customer_vessel' : 'yacht') : null
      };
      setTasks(updatedTasks);
      setEditingTaskIndex(null);
    } else {
      const newTask: EstimateTask = {
        task_name: taskFormData.task_name,
        task_overview: taskFormData.task_overview,
        task_order: tasks.length,
        apply_surcharge: true,
        vessel_id: taskFormData.vessel_id || null,
        vessel_source: taskFormData.vessel_id ? (formData.is_retail_customer ? 'customer_vessel' : 'yacht') : null,
        lineItems: []
      };
      setTasks([...tasks, newTask]);
      setExpandedTasks(new Set([...expandedTasks, tasks.length]));
    }

    setTaskFormData({ task_name: '', task_overview: '', vessel_id: '' });
    setShowTaskForm(false);
  };

  const handleEditTask = (index: number) => {
    const task = tasks[index];
    setTaskFormData({
      task_name: task.task_name,
      task_overview: task.task_overview,
      vessel_id: task.vessel_id || ''
    });
    setEditingTaskIndex(index);
    setTaskFormPosition('bottom');
    setShowTaskForm(true);
  };

  const handleDeleteTask = (index: number) => {
    setTasks(tasks.filter((_, i) => i !== index));
    const newExpanded = new Set(expandedTasks);
    newExpanded.delete(index);
    setExpandedTasks(newExpanded);
  };

  const toggleTaskExpanded = (index: number) => {
    const newExpanded = new Set(expandedTasks);
    if (newExpanded.has(index)) {
      newExpanded.delete(index);
    } else {
      newExpanded.add(index);
    }
    setExpandedTasks(newExpanded);
  };

  const handleAddLineItem = () => {
    if (activeTaskIndex === null) return;

    const quantity = parseFloat(lineItemFormData.quantity);
    const unit_price = parseFloat(lineItemFormData.unit_price);

    const updatedTasks = tasks.map((t, i) => i === activeTaskIndex ? { ...t, lineItems: t.lineItems ? [...t.lineItems] : [] } : t);

    const newLineItem: EstimateLineItem = {
      line_type: lineItemFormData.line_type,
      description: lineItemFormData.description,
      quantity,
      unit_price,
      total_price: quantity * unit_price,
      is_taxable: lineItemFormData.is_taxable,
      labor_code_id: lineItemFormData.labor_code_id || null,
      part_id: lineItemFormData.part_id || null,
      line_order: updatedTasks[activeTaskIndex].lineItems.length,
      work_details: lineItemFormData.work_details || null,
      ...(lineItemFormData.mercury_part_id ? { mercury_part_id: lineItemFormData.mercury_part_id } : {}),
      ...(lineItemFormData.marine_wholesale_part_id ? { marine_wholesale_part_id: lineItemFormData.marine_wholesale_part_id } : {}),
      ...(lineItemFormData.part_source !== 'custom' ? { part_source: lineItemFormData.part_source } : {})
    } as any;

    updatedTasks[activeTaskIndex] = {
      ...updatedTasks[activeTaskIndex],
      lineItems: [...updatedTasks[activeTaskIndex].lineItems, newLineItem]
    };
    setTasks(updatedTasks);

    setLineItemFormData({
      line_type: 'labor',
      description: '',
      quantity: '1',
      unit_price: '0',
      is_taxable: true,
      labor_code_id: '',
      part_id: '',
      part_number_search: '',
      work_details: '',
      mercury_part_id: '',
      marine_wholesale_part_id: '',
      part_source: 'custom',
      core_charge_amount: '0',
      container_charge_amount: '0',
      part_cost: ''
    });
    setShowLineItemForm(false);
    setActiveTaskIndex(null);
    setFilteredParts([]);
    setShowPartDropdown(false);
  };

  const handleRemoveLineItem = (taskIndex: number, lineIndex: number) => {
    const updatedTasks = tasks.map((t, i) =>
      i === taskIndex ? { ...t, lineItems: t.lineItems.filter((_, j) => j !== lineIndex) } : t
    );
    setTasks(updatedTasks);
  };

  const handleEditLineItem = async (taskIndex: number, lineIndex: number) => {
    const item = tasks[taskIndex].lineItems[lineIndex];
    let partCost = '';
    if (item.part_id && item.line_type === 'part') {
      const { data: partData } = await supabase
        .from('parts_inventory')
        .select('unit_cost')
        .eq('id', item.part_id)
        .maybeSingle();
      if (partData?.unit_cost != null) partCost = String(partData.unit_cost);
    }
    setLineItemFormData({
      line_type: item.line_type,
      description: item.description,
      quantity: String(item.quantity),
      unit_price: String(item.unit_price),
      is_taxable: item.is_taxable ?? true,
      labor_code_id: item.labor_code_id || '',
      part_id: item.part_id || '',
      part_number_search: '',
      work_details: item.work_details || '',
      mercury_part_id: '',
      part_source: 'custom',
      core_charge_amount: '0',
      container_charge_amount: '0',
      part_cost: partCost
    });
    setEditingLineItemIndex(lineIndex);
    setActiveTaskIndex(taskIndex);
    setShowLineItemForm(true);
  };

  const handleSaveEditLineItem = () => {
    if (activeTaskIndex === null || editingLineItemIndex === null) return;
    const quantity = parseFloat(lineItemFormData.quantity);
    const unit_price = parseFloat(lineItemFormData.unit_price);
    const updatedTasks = tasks.map((t, i) =>
      i === activeTaskIndex
        ? {
            ...t,
            lineItems: t.lineItems.map((item, j) =>
              j === editingLineItemIndex
                ? {
                    ...item,
                    line_type: lineItemFormData.line_type,
                    description: lineItemFormData.description,
                    quantity,
                    unit_price,
                    total_price: quantity * unit_price,
                    is_taxable: lineItemFormData.is_taxable,
                    labor_code_id: lineItemFormData.labor_code_id || null,
                    part_id: lineItemFormData.part_id || null,
                    work_details: lineItemFormData.work_details || null
                  }
                : item
            )
          }
        : t
    );
    setTasks(updatedTasks);
    setLineItemFormData({
      line_type: 'labor',
      description: '',
      quantity: '1',
      unit_price: '0',
      is_taxable: true,
      labor_code_id: '',
      part_id: '',
      part_number_search: '',
      work_details: '',
      mercury_part_id: '',
      part_source: 'custom',
      core_charge_amount: '0',
      container_charge_amount: '0',
      part_cost: ''
    });
    setShowLineItemForm(false);
    setActiveTaskIndex(null);
    setEditingLineItemIndex(null);
    setFilteredParts([]);
    setShowPartDropdown(false);
  };

  const handleAddPackage = async () => {
    if (activeTaskIndex === null || !selectedPackageId) return;

    try {
      const [packageLaborRes, packagePartsRes] = await Promise.all([
        supabase
          .from('estimate_package_labor')
          .select(`
            *,
            labor_code:labor_codes(id, code, name, hourly_rate, is_taxable)
          `)
          .eq('package_id', selectedPackageId),
        supabase
          .from('estimate_package_parts')
          .select(`
            *,
            part:parts_inventory(id, part_number, name, unit_price, is_taxable)
          `)
          .eq('package_id', selectedPackageId)
      ]);

      if (packageLaborRes.error) throw packageLaborRes.error;
      if (packagePartsRes.error) throw packagePartsRes.error;

      const existingItems = tasks[activeTaskIndex].lineItems || [];
      const currentLineOrder = existingItems.length;
      const selectedPkg = packages.find(p => p.id === selectedPackageId);
      const packageName = selectedPkg?.name || 'Package';
      const packageDescription = selectedPkg?.description || null;

      const newItems: EstimateLineItem[] = [{
        line_type: 'labor',
        description: '',
        quantity: 0,
        unit_price: 0,
        total_price: 0,
        is_taxable: false,
        labor_code_id: null,
        part_id: null,
        line_order: currentLineOrder,
        work_details: packageDescription,
        package_header: packageName
      }];

      packageLaborRes.data?.forEach((labor: any, index: number) => {
        newItems.push({
          line_type: 'labor',
          description: labor.description || labor.labor_code?.name || '',
          quantity: labor.hours,
          unit_price: labor.rate,
          total_price: labor.hours * labor.rate,
          is_taxable: labor.labor_code?.is_taxable || false,
          labor_code_id: labor.labor_code_id,
          part_id: null,
          line_order: currentLineOrder + 1 + index,
          work_details: null
        });
      });

      const laborItemCount = packageLaborRes.data?.length || 0;
      packagePartsRes.data?.forEach((part: any, index: number) => {
        const partDescription =
          (part.part_number_display && part.description_display)
            ? `${part.part_number_display} - ${part.description_display}`
            : (part.part?.part_number && part.part?.name)
              ? `${part.part.part_number} - ${part.part.name}`
              : part.part_number_display || part.description_display || '';
        newItems.push({
          line_type: 'part',
          description: partDescription,
          quantity: part.quantity,
          unit_price: part.unit_price,
          total_price: part.quantity * part.unit_price,
          is_taxable: (part.part_source === 'mercury' || part.part_source === 'marine_wholesale') ? true : (part.part_source === 'inventory' ? (part.part?.is_taxable ?? part.is_taxable ?? false) : (part.is_taxable ?? false)),
          labor_code_id: null,
          part_id: part.part_id,
          line_order: currentLineOrder + 1 + laborItemCount + index,
          work_details: null
        });
      });

      const updatedTasks = tasks.map((t, i) =>
        i === activeTaskIndex
          ? { ...t, lineItems: [...(t.lineItems || []), ...newItems] }
          : t
      );

      setTasks(updatedTasks);
      setShowPackageModal(false);
      setSelectedPackageId('');
      setActiveTaskIndex(null);
      showSuccess('Package added successfully');
    } catch (error) {
      console.error('Error adding package:', error);
      showError('Failed to add package');
    }
  };

  const handleAddSalvagePackage = async () => {
    if (activeTaskIndex === null || !selectedSalvagePackageId) return;

    try {
      const [itemsRes, laborRes] = await Promise.all([
        supabase
          .from('salvage_asset_package_items')
          .select(`
            *,
            asset:salvage_assets(id, name, unit_cost, category)
          `)
          .eq('package_id', selectedSalvagePackageId),
        supabase
          .from('salvage_asset_package_labor')
          .select(`
            *,
            labor_code:labor_codes(id, code, name, hourly_rate, is_taxable)
          `)
          .eq('package_id', selectedSalvagePackageId)
      ]);

      if (itemsRes.error) throw itemsRes.error;
      if (laborRes.error) throw laborRes.error;

      const existingItems = tasks[activeTaskIndex].lineItems || [];
      const currentLineOrder = existingItems.length;
      const selectedPkg = salvagePackages.find(p => p.id === selectedSalvagePackageId);
      const packageName = selectedPkg?.name || 'Salvage Package';
      const packageDescription = selectedPkg?.description || null;

      const newItems: EstimateLineItem[] = [{
        line_type: 'labor',
        description: '',
        quantity: 0,
        unit_price: 0,
        total_price: 0,
        is_taxable: false,
        labor_code_id: null,
        part_id: null,
        line_order: currentLineOrder,
        work_details: packageDescription,
        package_header: packageName
      }];

      laborRes.data?.forEach((labor: any, index: number) => {
        newItems.push({
          line_type: 'labor',
          description: labor.description || labor.labor_code?.name || '',
          quantity: labor.hours,
          unit_price: labor.rate,
          total_price: labor.hours * labor.rate,
          is_taxable: labor.labor_code?.is_taxable || false,
          labor_code_id: labor.labor_code_id,
          part_id: null,
          line_order: currentLineOrder + 1 + index,
          work_details: null
        });
      });

      const laborItemCount = laborRes.data?.length || 0;
      itemsRes.data?.forEach((item: any, index: number) => {
        const unitPrice = item.unit_price != null ? item.unit_price : (item.asset?.unit_cost || 0);
        const description = item.asset?.name || 'Salvage Asset';
        newItems.push({
          line_type: 'part',
          description,
          quantity: item.quantity,
          unit_price: unitPrice,
          total_price: item.quantity * unitPrice,
          is_taxable: false,
          labor_code_id: null,
          part_id: null,
          line_order: currentLineOrder + 1 + laborItemCount + index,
          work_details: item.asset?.category || null
        });
      });

      const updatedTasks = tasks.map((t, i) =>
        i === activeTaskIndex
          ? { ...t, lineItems: [...(t.lineItems || []), ...newItems] }
          : t
      );

      setTasks(updatedTasks);
      setShowSalvagePackageModal(false);
      setSelectedSalvagePackageId('');
      setActiveTaskIndex(null);
      showSuccess('Salvage package added successfully');
    } catch (error) {
      console.error('Error adding salvage package:', error);
      showError('Failed to add salvage package');
    }
  };

  const handleAddSalvageAsset = () => {
    if (activeTaskIndex === null || !selectedSalvageAssetId) return;

    const asset = salvageAssets.find(a => a.id === selectedSalvageAssetId);
    if (!asset) return;

    const qty = parseFloat(salvageAssetQty) || 1;
    const unitPrice = parseFloat(asset.unit_cost) || 0;
    const existingItems = tasks[activeTaskIndex].lineItems || [];
    const currentLineOrder = existingItems.length;

    const newItem: EstimateLineItem = {
      line_type: 'part',
      description: asset.name,
      quantity: qty,
      unit_price: unitPrice,
      total_price: qty * unitPrice,
      is_taxable: false,
      labor_code_id: null,
      part_id: null,
      line_order: currentLineOrder,
      work_details: asset.category || null
    };

    const updatedTasks = tasks.map((t, i) =>
      i === activeTaskIndex
        ? { ...t, lineItems: [...(t.lineItems || []), newItem] }
        : t
    );

    setTasks(updatedTasks);
    setShowSalvageAssetModal(false);
    setSelectedSalvageAssetId('');
    setSalvageAssetQty('1');
    setActiveTaskIndex(null);
    showSuccess('Salvage asset added successfully');
  };

  const handleSavePackageHeaderEdit = () => {
    if (!editingPackageHeader) return;
    const { taskIndex, lineIndex } = editingPackageHeader;
    const updatedTasks = tasks.map((t, i) =>
      i === taskIndex
        ? {
            ...t,
            lineItems: t.lineItems.map((item, j) =>
              j === lineIndex
                ? { ...item, package_header: packageHeaderEditValue.trim() || 'Package' }
                : item
            )
          }
        : t
    );
    setTasks(updatedTasks);
    setEditingPackageHeader(null);
    setPackageHeaderEditValue('');
  };

  const extractServiceParts = (record: any): ServicePartEntry[] => {
    const result: ServicePartEntry[] = [];
    for (const field of SERVICE_PART_FIELDS) {
      const isIncluded = record[field.includeField] !== false;
      if (isIncluded && record[field.fieldName]) {
        result.push({
          key: field.fieldName,
          label: field.label,
          partNumber: record[field.fieldName],
          isTaxable: true,
        });
      }
      for (let ai = 0; ai < field.altFields.length; ai++) {
        const altField = field.altFields[ai];
        const altIncludeField = field.altIncludeFields[ai];
        const altIncluded = record[altIncludeField] !== false;
        if (altIncluded && record[altField]) {
          result.push({
            key: altField,
            label: `${field.label} Alt ${ai + 1}`,
            partNumber: record[altField],
            isTaxable: true,
          });
        }
      }
    }
    return result;
  };

  const normalizePartNumber = (partNumber: string): string => partNumber.toLowerCase().replace(/[^a-z0-9]/g, '');

  const resolveServicePartPricing = async (serviceParts: ServicePartEntry[]) => {
    const pricing = new Map<string, {
      unitPrice: number;
      isTaxable: boolean;
      partId: string | null;
      mercuryPartId: string | null;
      partSource: 'inventory' | 'mercury' | 'custom';
    }>();
    const inventoryFallbacks = new Map<string, { partId: string; unitPrice: number; isTaxable: boolean }>();
    const unresolvedPartNumbers = new Set<string>();

    for (const servicePart of serviceParts) {
      const inventoryPart = findInventoryPartByNumber(servicePart.partNumber, parts);
      const inventoryPrice = inventoryPart ? Number(inventoryPart.unit_price) : 0;
      if (inventoryPart && inventoryPrice > 0) {
        pricing.set(servicePart.key, {
          unitPrice: inventoryPrice,
          isTaxable: inventoryPart.is_taxable,
          partId: inventoryPart.id,
          mercuryPartId: null,
          partSource: 'inventory',
        });
      } else {
        if (inventoryPart) {
          inventoryFallbacks.set(servicePart.key, {
            partId: inventoryPart.id,
            unitPrice: inventoryPrice,
            isTaxable: inventoryPart.is_taxable,
          });
        }
        unresolvedPartNumbers.add(servicePart.partNumber);
      }
    }

    if (unresolvedPartNumbers.size > 0) {
      const { data: mercuryData, error: mercuryError } = await supabase
        .from('mercury_marine_parts')
        .select('id, part_number, msrp')
        .eq('is_active', true)
        .in('part_number', [...unresolvedPartNumbers]);
      if (mercuryError) throw mercuryError;

      const mercuryByPartNumber = new Map(
        (mercuryData || []).map((part) => [normalizePartNumber(part.part_number), part])
      );

      for (const servicePart of serviceParts) {
        if (pricing.has(servicePart.key)) continue;
        const mercuryPart = mercuryByPartNumber.get(normalizePartNumber(servicePart.partNumber));
        if (mercuryPart) {
          pricing.set(servicePart.key, {
            unitPrice: Number(mercuryPart.msrp) || 0,
            isTaxable: true,
            partId: null,
            mercuryPartId: mercuryPart.id,
            partSource: 'mercury',
          });
        } else {
          const inventoryFallback = inventoryFallbacks.get(servicePart.key);
          pricing.set(servicePart.key, {
            unitPrice: inventoryFallback?.unitPrice || 0,
            isTaxable: inventoryFallback?.isTaxable ?? true,
            partId: inventoryFallback?.partId || null,
            mercuryPartId: null,
            partSource: inventoryFallback ? 'inventory' : 'custom',
          });
        }
      }
    }

    return pricing;
  };

  const extractServicePartsGrouped = (record: any): { fieldName: string; label: string; primary: string; alt1: string; alt2: string }[] => {
    const result: { fieldName: string; label: string; primary: string; alt1: string; alt2: string }[] = [];
    for (const field of SERVICE_PART_FIELDS) {
      const isIncluded = record[field.includeField] !== false;
      const primary = isIncluded && record[field.fieldName] ? record[field.fieldName] : '';
      const alt1Included = field.altIncludeFields[0] ? record[field.altIncludeFields[0]] !== false : true;
      const alt2Included = field.altIncludeFields[1] ? record[field.altIncludeFields[1]] !== false : true;
      const alt1 = alt1Included && record[field.altFields[0]] ? record[field.altFields[0]] : '';
      const alt2 = alt2Included && record[field.altFields[1]] ? record[field.altFields[1]] : '';
      if (primary || alt1 || alt2) {
        result.push({ fieldName: field.fieldName, label: field.label, primary, alt1, alt2 });
      }
    }
    return result;
  };

  const openServicePartsModal = (type: 'engine' | 'generator', record: any, label: string) => {
    const extractedParts = extractServiceParts(record);
    if (extractedParts.length === 0) {
      showSuccess('No service parts saved for this ' + type);
      return;
    }
    const initialSelections: Record<string, boolean> = {};
    for (const part of extractedParts) {
      initialSelections[part.key] = true;
    }
    setServicePartsSelections(initialSelections);
    setServicePartsTarget({ type, label, parts: extractedParts });
    setServicePartsQuickMode(false);
    setShowServicePartsModal(true);
  };

  const handleAddServicePartsToTask = async (taskIndex: number) => {
    if (!servicePartsTarget) return;

    try {
      const pricing = await resolveServicePartPricing(servicePartsTarget.parts);
      const updatedTasks = tasks.map((t, i) => i === taskIndex ? { ...t, lineItems: t.lineItems ? [...t.lineItems] : [] } : t);
      let lineOrder = updatedTasks[taskIndex].lineItems.length;
      const newItems: EstimateLineItem[] = [];

      for (const part of servicePartsTarget.parts) {
        if (!servicePartsSelections[part.key] || !part.partNumber) continue;
        const partPricing = pricing.get(part.key);
        if (!partPricing) continue;
        const contextLabel = servicePartsTarget.label;

        newItems.push({
          line_type: 'part',
          description: `${part.partNumber} - ${part.label} (${contextLabel})`,
          quantity: 1,
          unit_price: partPricing.unitPrice,
          total_price: partPricing.unitPrice,
          is_taxable: partPricing.isTaxable,
          labor_code_id: null,
          part_id: partPricing.partId,
          mercury_part_id: partPricing.mercuryPartId,
          part_source: partPricing.partSource,
          line_order: lineOrder,
          work_details: null,
        });
        lineOrder++;
      }

      if (newItems.length === 0) {
        showSuccess('No parts selected to add');
        return;
      }

      updatedTasks[taskIndex] = {
        ...updatedTasks[taskIndex],
        lineItems: [...updatedTasks[taskIndex].lineItems, ...newItems]
      };
      setTasks(updatedTasks);
      setShowServicePartsModal(false);
      setServicePartsTarget(null);
      setServicePartsSelections({});
      setExpandedTasks(new Set([...expandedTasks, taskIndex]));
      showSuccess(`${newItems.length} service part${newItems.length !== 1 ? 's' : ''} added`);
    } catch (error) {
      console.error('Error pricing service parts:', error);
      showError('Failed to load service part pricing');
    }
  };

  const handleQuickFullService = (type: 'engine' | 'generator', record: any, label: string) => {
    const extractedParts = extractServiceParts(record);
    if (extractedParts.length === 0) {
      showSuccess('No service parts saved for this ' + type);
      return;
    }
    const initialSelections: Record<string, boolean> = {};
    for (const part of extractedParts) {
      initialSelections[part.key] = true;
    }
    setServicePartsSelections(initialSelections);
    setServicePartsTarget({ type, label, parts: extractedParts });
    setServicePartsQuickMode(true);
    setShowServicePartsModal(true);
  };

  const handleConfirmQuickFullService = async () => {
    if (!servicePartsTarget) return;

    try {
      const pricing = await resolveServicePartPricing(servicePartsTarget.parts);
      const newTask: EstimateTask = {
        task_name: `${servicePartsTarget.label} Service`,
        task_overview: `Full service for ${servicePartsTarget.label} (${servicePartsTarget.type})`,
        task_order: tasks.length,
        apply_surcharge: true,
        lineItems: []
      };
      let lineOrder = 0;
      for (const part of servicePartsTarget.parts) {
        if (!servicePartsSelections[part.key] || !part.partNumber) continue;
        const partPricing = pricing.get(part.key);
        if (!partPricing) continue;
        newTask.lineItems.push({
          line_type: 'part',
          description: `${part.partNumber} - ${part.label} (${servicePartsTarget.label})`,
          quantity: 1,
          unit_price: partPricing.unitPrice,
          total_price: partPricing.unitPrice,
          is_taxable: partPricing.isTaxable,
          labor_code_id: null,
          part_id: partPricing.partId,
          mercury_part_id: partPricing.mercuryPartId,
          part_source: partPricing.partSource,
          line_order: lineOrder,
          work_details: null,
        });
        lineOrder++;
      }
      if (newTask.lineItems.length === 0) {
        showSuccess('No parts selected to add');
        return;
      }
      const newTaskIndex = tasks.length;
      setTasks([...tasks, newTask]);
      setExpandedTasks(new Set([...expandedTasks, newTaskIndex]));
      setShowServicePartsModal(false);
      setServicePartsTarget(null);
      setServicePartsSelections({});
      setServicePartsQuickMode(false);
      showSuccess(`Created "${servicePartsTarget.label} Service" task with ${newTask.lineItems.length} parts`);
    } catch (error) {
      console.error('Error pricing quick service parts:', error);
      showError('Failed to load service part pricing');
    }
  };

  const handleLaborCodeChange = (laborCodeId: string) => {
    const laborCode = laborCodes.find(lc => lc.id === laborCodeId);
    if (laborCode) {
      setLineItemFormData({
        ...lineItemFormData,
        labor_code_id: laborCodeId,
        description: laborCode.name,
        unit_price: laborCode.hourly_rate.toString(),
        is_taxable: laborCode.is_taxable
      });
    }
  };

  const handlePartChange = (partId: string) => {
    const part = parts.find(p => p.id === partId);
    if (part) {
      setLineItemFormData({
        ...lineItemFormData,
        part_id: partId,
        part_number_search: part.part_number,
        description: `${part.part_number} - ${part.name}`,
        unit_price: part.unit_price.toString(),
        is_taxable: part.is_taxable
      });
    }
  };

  const wholesaleSearchRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const mercurySearchRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const handlePartNumberSearch = (searchValue: string) => {
    setLineItemFormData({
      ...lineItemFormData,
      part_number_search: searchValue,
      part_id: '',
      mercury_part_id: '',
      marine_wholesale_part_id: ''
    });

    if (wholesaleSearchRef.current) clearTimeout(wholesaleSearchRef.current);
    if (mercurySearchRef.current) clearTimeout(mercurySearchRef.current);

    if (searchValue.trim()) {
      const searchLower = searchValue.toLowerCase().replace(/[-\s]/g, '');

      const inventoryParts: any[] = [];
      for (const p of parts) {
        const partNum = p.part_number.toLowerCase().replace(/[-\s]/g, '');
        const altNum = (p.alternative_part_numbers || '').toLowerCase().replace(/[-\s]/g, '');
        const name = p.name.toLowerCase();
        const matches = partNum.includes(searchLower) ||
          name.includes(searchValue.toLowerCase()) ||
          p.part_number.toLowerCase().includes(searchValue.toLowerCase()) ||
          (altNum && (altNum.includes(searchLower) || (p.alternative_part_numbers || '').toLowerCase().includes(searchValue.toLowerCase())));
        if (matches) {
          inventoryParts.push({ ...p, source: 'inventory', _is_alt: false });
          if (p.alternative_part_numbers) {
            inventoryParts.push({
              ...p,
              id: p.id + '_alt',
              part_number: p.alternative_part_numbers,
              alternative_part_numbers: p.part_number,
              source: 'inventory',
              _is_alt: true,
              _real_id: p.id
            });
          }
        }
      }

      setFilteredParts(inventoryParts);
      setShowPartDropdown(inventoryParts.length > 0);

      mercurySearchRef.current = setTimeout(async () => {
        const { data: mercuryData } = await supabase
          .from('mercury_marine_parts')
          .select('id, part_number, description, msrp, dealer_price, item_status, core_charge, container_charge, superseded_part_number, is_active')
          .eq('is_active', true)
          .or(`part_number.ilike.%${searchValue}%,description.ilike.%${searchValue}%`)
          .order('part_number')
          .limit(50);

        const mercuryFiltered = (mercuryData || []).map(p => ({ ...p, source: 'mercury', name: p.description }));

        wholesaleSearchRef.current = setTimeout(async () => {
          const { data: wholesaleData } = await supabase
            .from('marine_wholesale_parts')
            .select('id, sku, mfg_part_number, description, list_price, cost')
            .eq('is_active', true)
            .or(`sku.ilike.%${searchValue}%,mfg_part_number.ilike.%${searchValue}%,description.ilike.%${searchValue}%`)
            .order('sku')
            .limit(50);

          const wholesaleFiltered = (wholesaleData || []).map(p => ({
            ...p,
            source: 'marine_wholesale',
            part_number: p.sku,
            name: p.description
          }));

          const combined = [...inventoryParts, ...mercuryFiltered, ...wholesaleFiltered];
          setFilteredParts(combined);
          setShowPartDropdown(combined.length > 0);
        }, 0);

        const combined = [...inventoryParts, ...mercuryFiltered];
        setFilteredParts(combined);
        setShowPartDropdown(combined.length > 0);
      }, 300);
    } else {
      setFilteredParts([]);
      setShowPartDropdown(false);
    }
  };

  const handleSelectPartFromDropdown = (part: any) => {
    if (part.source === 'mercury') {
      setLineItemFormData({
        ...lineItemFormData,
        mercury_part_id: part.id,
        marine_wholesale_part_id: '',
        part_id: '',
        part_number_search: part.part_number,
        description: `${part.part_number} - ${part.description}`,
        unit_price: part.msrp.toString(),
        is_taxable: true,
        part_source: 'mercury',
        core_charge_amount: part.core_charge?.toString() || '0',
        container_charge_amount: part.container_charge?.toString() || '0',
        part_cost: part.dealer_price?.toString() || ''
      });
    } else if (part.source === 'marine_wholesale') {
      setLineItemFormData({
        ...lineItemFormData,
        marine_wholesale_part_id: part.id,
        mercury_part_id: '',
        part_id: '',
        part_number_search: part.sku,
        description: `${part.sku} - ${part.description}`,
        unit_price: part.list_price?.toString() || '0',
        is_taxable: true,
        part_source: 'marine_wholesale',
        core_charge_amount: '0',
        container_charge_amount: '0',
        part_cost: part.cost?.toString() || ''
      });
    } else {
      const realId = part._real_id || part.id;
      setLineItemFormData({
        ...lineItemFormData,
        part_id: realId,
        mercury_part_id: '',
        marine_wholesale_part_id: '',
        part_number_search: part.part_number,
        description: `${part.part_number} - ${part.name}`,
        unit_price: part.unit_price.toString(),
        is_taxable: part.is_taxable,
        part_source: 'inventory',
        core_charge_amount: '0',
        container_charge_amount: '0',
        part_cost: part.unit_cost?.toString() || ''
      });
    }
    setShowPartDropdown(false);
    setFilteredParts([]);
  };

  const calculateSubtotal = (taskList: EstimateTask[] = tasks) => {
    return taskList.reduce((sum, task) =>
      sum + task.lineItems.reduce((taskSum, item) => taskSum + item.total_price, 0), 0
    );
  };

  const calculateTaxableSubtotal = (taskList: EstimateTask[] = tasks) => {
    return taskList.reduce((sum, task) =>
      sum + task.lineItems.reduce((taskSum, item) =>
        item.is_taxable ? taskSum + item.total_price : taskSum, 0), 0
    );
  };

  const calculateSurchargeableSubtotal = (taskList: EstimateTask[] = tasks) => {
    return taskList.reduce((sum, task) => {
      if (!task.apply_surcharge) return sum;
      return sum + task.lineItems.reduce((taskSum, item) => taskSum + item.total_price, 0);
    }, 0);
  };

  const calculateDiscount = (taskList: EstimateTask[] = tasks) => {
    const pct = parseFloat(formData.discount_percentage || '0');
    if (!pct || pct <= 0) return 0;
    return calculateSubtotal(taskList) * (pct / 100);
  };

  const calculateDiscountedSubtotal = (taskList: EstimateTask[] = tasks) => {
    return calculateSubtotal(taskList) - calculateDiscount(taskList);
  };

  const calculateDiscountedTaxableSubtotal = (taskList: EstimateTask[] = tasks) => {
    const subtotal = calculateSubtotal(taskList);
    const taxableSubtotal = calculateTaxableSubtotal(taskList);
    if (subtotal === 0) return 0;
    const discountRatio = calculateDiscountedSubtotal(taskList) / subtotal;
    return taxableSubtotal * discountRatio;
  };

  const calculateSalesTax = (taskList: EstimateTask[] = tasks) => {
    return calculateDiscountedTaxableSubtotal(taskList) * parseFloat(formData.sales_tax_rate || '0');
  };

  const calculateShopSupplies = (taskList: EstimateTask[] = tasks) => {
    if (!formData.apply_shop_supplies) return 0;
    return calculateDiscountedSubtotal(taskList) * parseFloat(formData.shop_supplies_rate || '0');
  };

  const calculateParkFees = (taskList: EstimateTask[] = tasks) => {
    if (!formData.apply_park_fees) return 0;
    return calculateDiscountedSubtotal(taskList) * parseFloat(formData.park_fees_rate || '0');
  };

  const calculateSurcharge = (taskList: EstimateTask[] = tasks) => {
    const subtotal = calculateSubtotal(taskList);
    const discountedSurchargeable = subtotal === 0 ? 0 :
      calculateSurchargeableSubtotal(taskList) * (calculateDiscountedSubtotal(taskList) / subtotal);
    const calculated = discountedSurchargeable * parseFloat(formData.surcharge_rate || '0');
    const cap = formData.surcharge_cap !== '' ? parseFloat(formData.surcharge_cap) : null;
    return cap != null && calculated > cap ? cap : calculated;
  };

  const calculateTotal = (taskList: EstimateTask[] = tasks) => {
    const discountedSubtotal = calculateDiscountedSubtotal(taskList);
    const salesTax = calculateSalesTax(taskList);
    const shopSupplies = calculateShopSupplies(taskList);
    const parkFees = calculateParkFees(taskList);
    const surcharge = calculateSurcharge(taskList);
    return discountedSubtotal + salesTax + shopSupplies + parkFees + surcharge;
  };

  // Shared save used by both the form submit and the Approve flow. The Approve
  // button must save pending edits before converting, otherwise the work order
  // is created from the last saved version and misses recent changes.
  const savePromiseRef = useRef<Promise<string | null> | null>(null);

  const saveEstimate = (silent: boolean): Promise<string | null> => {
    if (savePromiseRef.current) return savePromiseRef.current;
    const p = (async (): Promise<string | null> => {
      const currentTasks = tasksRef.current;
      try {
        if (currentTasks.length === 0) {
          const msg = 'Please add at least one task';
          setError(msg);
          throw new Error(msg);
        }

        const hasLineItems = currentTasks.some(task => task.lineItems.length > 0);
        if (!hasLineItems) {
          const msg = 'Please add at least one line item to a task';
          setError(msg);
          throw new Error(msg);
        }

        setError(null);
        setIsSubmitting(true);

      const { data: userProfile } = await supabase
        .from('user_profiles')
        .select('company_id, selected_company_id')
        .eq('user_id', userId)
        .maybeSingle();
      const userCompanyId = userProfile?.selected_company_id || userProfile?.company_id || null;

      const subtotal = calculateSubtotal(currentTasks);
      const discountPercentage = formData.discount_percentage !== '' ? parseFloat(formData.discount_percentage) : null;
      const discountAmount = calculateDiscount(currentTasks) > 0 ? calculateDiscount(currentTasks) : null;
      const salesTaxRate = parseFloat(formData.sales_tax_rate);
      const salesTaxAmount = calculateSalesTax(currentTasks);
      const shopSuppliesRate = parseFloat(formData.shop_supplies_rate);
      const shopSuppliesAmount = calculateShopSupplies(currentTasks);
      const parkFeesRate = parseFloat(formData.park_fees_rate);
      const parkFeesAmount = calculateParkFees(currentTasks);
      const surchargeRate = parseFloat(formData.surcharge_rate);
      const surchargeCap = formData.surcharge_cap !== '' ? parseFloat(formData.surcharge_cap) : null;
      const surchargeAmount = calculateSurcharge(currentTasks);
      const totalAmount = calculateTotal(currentTasks);

      let estimate;

      const currentEditingId = editingIdRef.current;

      if (currentEditingId) {
        // Update existing estimate header
        const estimateData = {
          yacht_id: formData.is_retail_customer ? null : formData.yacht_id,
          customer_vessel_id: formData.is_retail_customer ? (formData.vessel_id || null) : null,
          customer_name: formData.customer_name || null,
          customer_email: formData.customer_email || null,
          customer_phone: formData.customer_phone || null,
          is_retail_customer: formData.is_retail_customer,
          marina_name: formData.is_retail_customer ? null : formData.marina_name || null,
          manager_name: formData.is_retail_customer ? null : formData.manager_name || null,
          manager_email: formData.is_retail_customer ? null : formData.manager_email || null,
          manager_phone: formData.is_retail_customer ? null : formData.manager_phone || null,
          subtotal,
          discount_percentage: discountPercentage,
          discount_amount: discountAmount,
          sales_tax_rate: salesTaxRate,
          sales_tax_amount: salesTaxAmount,
          shop_supplies_rate: shopSuppliesRate,
          shop_supplies_amount: shopSuppliesAmount,
          park_fees_rate: parkFeesRate,
          park_fees_amount: parkFeesAmount,
          surcharge_rate: surchargeRate,
          surcharge_cap: surchargeCap,
          surcharge_amount: surchargeAmount,
          total_amount: totalAmount,
          notes: formData.notes || null,
          customer_notes: formData.customer_notes || null,
          work_title: formData.work_title || null,
          deposit_required: formData.deposit_required,
          deposit_percentage: formData.deposit_required && formData.deposit_type === 'percentage' ? parseFloat(formData.deposit_percentage) || null : null,
          deposit_amount: formData.deposit_required && formData.deposit_type === 'fixed' ? parseFloat(formData.deposit_amount) || null : null,
          trip_inspection_id: formData.trip_inspection_id || null,
          is_offseason: formData.is_offseason
        };

        const { data, error: estimateError } = await supabase
          .from('estimates')
          .update(estimateData)
          .eq('id', currentEditingId)
          .select()
          .single();

        if (estimateError) throw estimateError;
        estimate = data;

        // Atomically replace all tasks and line items via a single SECURITY DEFINER function.
        // This prevents the duplication bug where a silent delete failure causes new items
        // to stack on top of old ones.
        const tasksJson = currentTasks.map((task, i) => ({
          task_name: task.task_name,
          task_overview: task.task_overview,
          task_order: i,
          apply_surcharge: task.apply_surcharge,
          vessel_id: task.vessel_id || '',
          vessel_source: task.vessel_source || '',
          lineItems: task.lineItems.map((item: any) => ({
            line_type: item.line_type,
            description: item.description,
            quantity: item.quantity,
            unit_price: item.unit_price,
            total_price: item.total_price,
            is_taxable: item.is_taxable ?? true,
            labor_code_id: item.labor_code_id || '',
            part_id: item.part_id || '',
            mercury_part_id: item.mercury_part_id || '',
            marine_wholesale_part_id: item.marine_wholesale_part_id || '',
            part_source: item.part_source || '',
            core_charge_amount: item.core_charge_amount || '',
            container_charge_amount: item.container_charge_amount || '',
            accounting_code_id: item.accounting_code_id || '',
            work_details: item.work_details || '',
            package_header: item.package_header || ''
          }))
        }));

        const { error: replaceError } = await supabase
          .rpc('replace_estimate_line_items', {
            p_estimate_id: currentEditingId,
            p_user_id: userId,
            p_tasks: tasksJson
          });

        if (replaceError) throw new Error(`Failed to save line items: ${replaceError.message}`);
      } else {
        // Create new estimate
        const estimateNumber = await generateEstimateNumber();
        const estimateData = {
          estimate_number: estimateNumber,
          yacht_id: formData.is_retail_customer ? null : formData.yacht_id,
          customer_vessel_id: formData.is_retail_customer ? (formData.vessel_id || null) : null,
          customer_name: formData.customer_name || null,
          customer_email: formData.customer_email || null,
          customer_phone: formData.customer_phone || null,
          is_retail_customer: formData.is_retail_customer,
          marina_name: formData.is_retail_customer ? null : formData.marina_name || null,
          manager_name: formData.is_retail_customer ? null : formData.manager_name || null,
          manager_email: formData.is_retail_customer ? null : formData.manager_email || null,
          manager_phone: formData.is_retail_customer ? null : formData.manager_phone || null,
          status: 'draft',
          subtotal,
          discount_percentage: discountPercentage,
          discount_amount: discountAmount,
          sales_tax_rate: salesTaxRate,
          sales_tax_amount: salesTaxAmount,
          shop_supplies_rate: shopSuppliesRate,
          shop_supplies_amount: shopSuppliesAmount,
          park_fees_rate: parkFeesRate,
          park_fees_amount: parkFeesAmount,
          surcharge_rate: surchargeRate,
          surcharge_cap: surchargeCap,
          surcharge_amount: surchargeAmount,
          total_amount: totalAmount,
          notes: formData.notes || null,
          customer_notes: formData.customer_notes || null,
          work_title: formData.work_title || null,
          created_by: userId,
          deposit_required: formData.deposit_required,
          deposit_percentage: formData.deposit_required && formData.deposit_type === 'percentage' ? parseFloat(formData.deposit_percentage) || null : null,
          deposit_amount: formData.deposit_required && formData.deposit_type === 'fixed' ? parseFloat(formData.deposit_amount) || null : null,
          trip_inspection_id: formData.trip_inspection_id || null,
          company_id: userCompanyId,
          is_offseason: formData.is_offseason
        };

        const { data, error: estimateError } = await supabase
          .from('estimates')
          .insert(estimateData)
          .select()
          .single();

        if (estimateError) throw estimateError;
        estimate = data;
      }

      // For new estimates, insert tasks and line items.
      // For existing estimates, the atomic replace_estimate_line_items function
      // already handled this — so skip the insert loop entirely.
      if (!currentEditingId) {
        const taskCompanyId = estimate.company_id || userCompanyId;
        for (let i = 0; i < currentTasks.length; i++) {
          const task = currentTasks[i];
          const taskId = crypto.randomUUID();

          const { error: taskError } = await supabase
            .from('estimate_tasks')
            .insert({
              id: taskId,
              estimate_id: estimate.id,
              task_name: task.task_name,
              task_overview: task.task_overview,
              task_order: i,
              apply_surcharge: task.apply_surcharge,
              vessel_id: task.vessel_id || null,
              vessel_source: task.vessel_source || null,
              company_id: taskCompanyId
            });

          if (taskError) throw new Error(`Failed to save task "${task.task_name}": ${taskError.message}`);

          if (task.lineItems.length > 0) {
            const lineItemsToInsert = task.lineItems.map((item: any, index) => ({
              estimate_id: estimate.id,
              task_id: taskId,
              line_type: item.line_type,
              description: item.description,
              quantity: item.quantity,
              unit_price: item.unit_price,
              total_price: item.total_price,
              is_taxable: item.is_taxable ?? true,
              labor_code_id: item.labor_code_id || null,
              part_id: item.part_id || null,
              mercury_part_id: item.mercury_part_id || null,
              marine_wholesale_part_id: item.marine_wholesale_part_id || null,
              part_source: item.part_source || null,
              core_charge_amount: item.core_charge_amount || null,
              container_charge_amount: item.container_charge_amount || null,
              accounting_code_id: item.accounting_code_id || null,
              work_details: item.work_details || null,
              package_header: item.package_header || null,
              line_order: index,
              company_id: taskCompanyId
            }));

            const { error: lineItemsError } = await supabase
              .from('estimate_line_items')
              .insert(lineItemsToInsert);

            if (lineItemsError) {
              throw new Error(`Failed to save line items for task "${task.task_name}": ${lineItemsError.message}`);
            }
          }
        }
      }

      showSuccess(currentEditingId ? 'Estimate updated successfully!' : 'Estimate created successfully! Use the Approve button to convert it to a work order and adjust inventory.');

      // If this estimate is linked to a salvage report, generate and attach the PDF
      try {
        const estimateIdForPdf = currentEditingId || estimate.id;
        const { data: estData } = await supabase
          .from('estimates')
          .select('*, yachts(name, manufacturer, model)')
          .eq('id', estimateIdForPdf)
          .maybeSingle();
        const companyInfo = await getCompanyInfoForPdf(estData?.company_id);
        if (estData) {
          const { data: tasksData } = await supabase
            .from('estimate_tasks')
            .select('*')
            .eq('estimate_id', estimateIdForPdf)
            .order('task_order');
          const tasksWithItems = await Promise.all(
            (tasksData || []).map(async (task) => {
              const { data: items } = await supabase
                .from('estimate_line_items')
                .select('*')
                .eq('task_id', task.id)
                .order('line_order');
              return { ...task, lineItems: items || [] };
            })
          );
          const yachtName = estData.yachts?.name || null;
          const yachtMake = estData.yachts?.manufacturer || null;
          const yachtModel = estData.yachts?.model || null;
          const { data: salvagePhotosData } = await supabase.from('estimate_photos').select('*').eq('estimate_id', estimateIdForPdf).order('created_at', { ascending: false });
          const pdf = await generateEstimatePDF(estData, tasksWithItems, yachtName, companyInfo, yachtMake, yachtModel, undefined, salvagePhotosData || []);
          await attachPdfToEstimateSalvageReport(estimateIdForPdf, pdf, `${estData.estimate_number} - Estimate.pdf`);
        }
      } catch (salvageErr) {
        console.warn('Failed to attach estimate PDF to salvage report:', salvageErr);
      }

      localStorage.removeItem('estimate_draft');
      if (currentEditingId) {
        await resetForm();
        await loadData();
      } else {
        await loadData();
        await handleEditEstimate(estimate.id);
      }

      return estimate.id;
    } catch (err: any) {
      console.error('Error saving estimate:', err);
      setError(err.message || 'Failed to save estimate');
      return null;
    } finally {
      setIsSubmitting(false);
      savePromiseRef.current = null;
    }
    })();

    savePromiseRef.current = p;

    if (!silent) {
      p.catch(() => {});
    }

    return p;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveEstimate(false);
  };

  const generateEstimateNumber = async () => {
    const { data, error } = await supabase.rpc('generate_estimate_number');
    if (error) throw error;
    return data;
  };

  const loadEstimatePhotos = async (estimateId: string) => {
    const { data, error } = await supabase
      .from('estimate_photos')
      .select('*')
      .eq('estimate_id', estimateId)
      .order('created_at', { ascending: false });
    if (error) {
      console.error('Error loading estimate photos:', error);
      return;
    }
    setEstimatePhotos(data || []);
  };

  const handlePhotoUpload = async (file: File) => {
    if (!editingId) return;
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp', 'image/heic', 'image/heif'];
    if (!validTypes.includes(file.type) && !file.type.startsWith('image/')) {
      showError('Please select an image file (JPG, PNG, GIF, WebP)');
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      showError('Image must be under 50MB');
      return;
    }

    setPhotoUploading(true);
    try {
      const fileExt = file.name.split('.').pop() || 'jpg';
      const timestamp = Date.now();
      const randomString = Math.random().toString(36).substring(2, 15);
      const filePath = `${userId}/${timestamp}-${randomString}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from('estimate-photos')
        .upload(filePath, file, { cacheControl: '3600', upsert: false });

      if (uploadError) throw uploadError;

      const { data: urlData } = supabase.storage
        .from('estimate-photos')
        .getPublicUrl(filePath);

      const { data: userProfile } = await supabase
        .from('user_profiles')
        .select('company_id, selected_company_id')
        .eq('user_id', userId)
        .maybeSingle();
      const userCompanyId = userProfile?.selected_company_id || userProfile?.company_id || null;

      const { data: photoRecord, error: insertError } = await supabase
        .from('estimate_photos')
        .insert({
          estimate_id: editingId,
          photo_url: urlData.publicUrl,
          caption: '',
          category: photoCategory,
          company_id: userCompanyId,
          created_by: userId
        })
        .select()
        .single();

      if (insertError) throw insertError;

      setEstimatePhotos(prev => [photoRecord, ...prev]);
      showSuccess('Photo uploaded successfully');
    } catch (err: any) {
      console.error('Error uploading photo:', err);
      showError(err.message || 'Failed to upload photo');
    } finally {
      setPhotoUploading(false);
      if (photoFileInputRef.current) {
        photoFileInputRef.current.value = '';
      }
    }
  };

  const handlePhotoDelete = async (photoId: string, photoUrl: string) => {
    try {
      const { error: deleteError } = await supabase
        .from('estimate_photos')
        .delete()
        .eq('id', photoId);

      if (deleteError) throw deleteError;

      const urlParts = photoUrl.split('/estimate-photos/');
      if (urlParts.length === 2) {
        await supabase.storage.from('estimate-photos').remove([urlParts[1]]);
      }

      setEstimatePhotos(prev => prev.filter(p => p.id !== photoId));
      showSuccess('Photo deleted');
    } catch (err: any) {
      console.error('Error deleting photo:', err);
      showError(err.message || 'Failed to delete photo');
    }
  };

  const handlePhotoCaptionUpdate = async (photoId: string, caption: string) => {
    try {
      const { error } = await supabase
        .from('estimate_photos')
        .update({ caption })
        .eq('id', photoId);

      if (error) throw error;

      setEstimatePhotos(prev => prev.map(p => p.id === photoId ? { ...p, caption } : p));
    } catch (err: any) {
      console.error('Error updating caption:', err);
      showError('Failed to update caption');
    }
  };

  const handlePhotoCategoryUpdate = async (photoId: string, category: string) => {
    try {
      const { error } = await supabase
        .from('estimate_photos')
        .update({ category })
        .eq('id', photoId);

      if (error) throw error;

      setEstimatePhotos(prev => prev.map(p => p.id === photoId ? { ...p, category } : p));
    } catch (err: any) {
      console.error('Error updating category:', err);
      showError('Failed to update category');
    }
  };

  const handleCancel = () => {
    if (editingId) {
      resetForm();
      return;
    }
    const hasDraft = tasks.length > 0 || formData.yacht_id || formData.customer_name;

    if (hasDraft) {
      setShowCancelModal(true);
    } else {
      resetForm();
    }
  };

  const handleConfirmCancel = () => {
    setShowCancelModal(false);
    resetForm();
  };

  const resetForm = async () => {
    const settingsResult = await supabase
      .from('estimate_settings')
      .select('*')
      .maybeSingle();

    const defaultRates = settingsResult.data ? {
      sales_tax_rate: settingsResult.data.sales_tax_rate.toString(),
      shop_supplies_rate: settingsResult.data.shop_supplies_rate.toString(),
      park_fees_rate: settingsResult.data.park_fees_rate.toString(),
      surcharge_rate: settingsResult.data.surcharge_rate.toString(),
      surcharge_cap: settingsResult.data.surcharge_cap != null ? settingsResult.data.surcharge_cap.toString() : ''
    } : {
      sales_tax_rate: '0.08',
      shop_supplies_rate: '0.05',
      park_fees_rate: '0.02',
      surcharge_rate: '0.03',
      surcharge_cap: ''
    };

    setFormData({
      is_retail_customer: false,
      yacht_id: '',
      customer_name: '',
      customer_email: '',
      customer_phone: '',
      marina_name: '',
      manager_name: '',
      ...defaultRates,
      apply_shop_supplies: true,
      apply_park_fees: true,
      notes: '',
      customer_notes: DEFAULT_CUSTOMER_NOTES,
      work_title: '',
      is_offseason: false
    });
    setCustomerSearch('');
    setShowCustomerDropdown(false);
    setTasks([]);
    setShowForm(false);
    setEditingIdSync(null);
    setShowTaskForm(false);
    setEditingTaskIndex(null);
    setExpandedTasks(new Set());
    setExistingRepairRequestId(null);
    setRepairRequestDeposit(null);
    setEstimatePhotos([]);
    setPhotoCategory('general');
    localStorage.removeItem('estimate_draft');
  };

  const handleEditEstimate = async (estimateId: string) => {
    try {
      setLoading(true);
      setError(null);

      // Clear any existing draft since we're editing a saved estimate
      localStorage.removeItem('estimate_draft');

      // Load estimate with tasks and line items
      const { data: estimate, error: estimateError } = await supabase
        .from('estimates')
        .select('*')
        .eq('id', estimateId)
        .maybeSingle();

      if (estimateError) throw estimateError;
      if (!estimate) {
        setLoading(false);
        return;
      }

      // If estimate has yacht_id but no marina/manager info, fetch them from yacht and manager
      let marinaName = estimate.marina_name || '';
      let managerName = estimate.manager_name || '';
      let managerEmail = estimate.manager_email || '';
      let managerPhone = estimate.manager_phone || '';

      if (estimate.yacht_id && (!marinaName || !managerName || !managerEmail || !managerPhone)) {
        // Load yacht data
        const { data: yachtData } = await supabase
          .from('yachts')
          .select('marina_name')
          .eq('id', estimate.yacht_id)
          .maybeSingle();

        if (yachtData && !marinaName) {
          marinaName = yachtData.marina_name || '';
        }

        // Load manager with repair approval
        const { data: managerData } = await supabase
          .from('user_profiles')
          .select('first_name, last_name, email, phone')
          .eq('yacht_id', estimate.yacht_id)
          .eq('role', 'manager')
          .eq('can_approve_repairs', true)
          .eq('is_active', true)
          .maybeSingle();

        if (managerData) {
          if (!managerName) {
            managerName = `${managerData.first_name} ${managerData.last_name}`.trim();
          }
          if (!managerEmail) {
            managerEmail = managerData.email || '';
          }
          if (!managerPhone) {
            managerPhone = managerData.phone || '';
          }
        }
      }

      // Load tasks first
      const { data: tasksData, error: tasksError } = await supabase
        .from('estimate_tasks')
        .select('*')
        .eq('estimate_id', estimateId)
        .order('task_order');

      if (tasksError) throw tasksError;

      console.log('Loaded tasks data:', tasksData);

      // Load line items for all tasks
      const { data: allLineItems, error: lineItemsError } = await supabase
        .from('estimate_line_items')
        .select('*')
        .eq('estimate_id', estimateId)
        .order('line_order');

      if (lineItemsError) throw lineItemsError;

      console.log('Loaded line items:', allLineItems);

      // Set editing ID first so auto-save captures it correctly
      setEditingIdSync(estimateId);

      // Set form data
      setFormData({
        is_retail_customer: estimate.is_retail_customer,
        yacht_id: estimate.yacht_id || '',
        customer_name: estimate.customer_name || '',
        customer_email: estimate.customer_email || '',
        customer_phone: estimate.customer_phone || '',
        marina_name: marinaName,
        manager_name: managerName,
        manager_email: managerEmail,
        manager_phone: managerPhone,
        sales_tax_rate: estimate.sales_tax_rate.toString(),
        shop_supplies_rate: estimate.shop_supplies_rate.toString(),
        park_fees_rate: estimate.park_fees_rate.toString(),
        surcharge_rate: estimate.surcharge_rate.toString(),
        surcharge_cap: estimate.surcharge_cap != null ? estimate.surcharge_cap.toString() : '',
        apply_shop_supplies: estimate.shop_supplies_amount > 0,
        apply_park_fees: estimate.park_fees_amount > 0,
        discount_percentage: estimate.discount_percentage != null ? estimate.discount_percentage.toString() : '',
        notes: estimate.notes || '',
        customer_notes: estimate.customer_notes || '',
        work_title: estimate.work_title || '',
        status: estimate.status,
        deposit_required: estimate.deposit_required,
        deposit_type: estimate.deposit_amount ? 'fixed' : 'percentage',
        deposit_percentage: estimate.deposit_percentage?.toString() || '',
        deposit_amount: estimate.deposit_amount?.toString() || '',
        vessel_id: estimate.customer_vessel_id || '',
        trip_inspection_id: estimate.trip_inspection_id || '',
        is_offseason: estimate.is_offseason || false
      });

      // If retail customer, find matching customer and load their vessels
      if (estimate.is_retail_customer && estimate.customer_name) {
        setCustomerSearch(estimate.customer_name);
        const matchingCustomer = customers.find(c => {
          const displayName = `${c.first_name} ${c.last_name}`.trim();
          return displayName === estimate.customer_name || c.company_name === estimate.customer_name;
        });
        if (matchingCustomer) {
          setSelectedCustomerId(matchingCustomer.id);
          await loadCustomerVessels(matchingCustomer.id);
        } else {
          const { data: customerData } = await supabase
            .from('customers')
            .select('id')
            .or(`company_name.eq.${estimate.customer_name}`)
            .maybeSingle();
          if (customerData) {
            setSelectedCustomerId(customerData.id);
            await loadCustomerVessels(customerData.id);
          }
        }
      }

      // Group line items by task_id
      const lineItemsByTask: Record<string, any[]> = {};
      (allLineItems || []).forEach((item: any) => {
        if (item.task_id) {
          if (!lineItemsByTask[item.task_id]) {
            lineItemsByTask[item.task_id] = [];
          }
          lineItemsByTask[item.task_id].push(item);
        }
      });

      console.log('Line items grouped by task:', lineItemsByTask);

      // Set tasks with line items
      const loadedTasks: EstimateTask[] = (tasksData || []).map(task => {
        const taskLineItems = (lineItemsByTask[task.id] || [])
          .sort((a: any, b: any) => a.line_order - b.line_order)
          .map((item: any) => ({
            id: item.id,
            task_id: item.task_id,
            line_type: item.line_type,
            description: item.description,
            quantity: item.quantity,
            unit_price: item.unit_price,
            total_price: item.total_price,
            is_taxable: item.is_taxable,
            labor_code_id: item.labor_code_id,
            part_id: item.part_id,
            line_order: item.line_order,
            work_details: item.work_details,
            package_header: item.package_header || undefined
          }));

        console.log(`Task "${task.task_name}" (${task.id}) has ${taskLineItems.length} line items`);

        return {
          id: task.id,
          task_name: task.task_name,
          task_overview: task.task_overview,
          task_order: task.task_order,
          apply_surcharge: task.apply_surcharge,
          vessel_id: task.vessel_id || null,
          vessel_source: task.vessel_source || null,
          lineItems: taskLineItems
        };
      });

      setTasks(loadedTasks);

      // Expand all tasks
      const allTaskIndexes = loadedTasks.map((_, index) => index);
      setExpandedTasks(new Set(allTaskIndexes));

      // Check if a repair request already exists for this estimate
      const { data: existingRR } = await supabase
        .from('repair_requests')
        .select('id, deposit_payment_status, deposit_amount, deposit_paid_at, deposit_payment_method_type')
        .eq('estimate_id', estimateId)
        .maybeSingle();
      setExistingRepairRequestId(existingRR?.id || null);
      setRepairRequestDeposit(existingRR ? {
        status: existingRR.deposit_payment_status,
        amount: existingRR.deposit_amount,
        paid_at: existingRR.deposit_paid_at,
        method: existingRR.deposit_payment_method_type,
      } : null);

      await loadEstimatePhotos(estimateId);

      setShowForm(true);
      setLoading(false);
    } catch (err) {
      console.error('Error loading estimate:', err);
      setError('Failed to load estimate');
      setLoading(false);
    }
  };

  const handleArchiveEstimate = (estimateId: string) => {
    setEstimateToArchive(estimateId);
    setShowArchiveModal(true);
  };

  const handleConfirmArchive = async () => {
    if (!estimateToArchive) return;

    setShowArchiveModal(false);

    try {
      setError(null);

      const { error: archiveError } = await supabase
        .from('estimates')
        .update({ archived: true })
        .eq('id', estimateToArchive);

      if (archiveError) throw archiveError;

      showSuccess('Estimate archived successfully');
      localStorage.removeItem('estimate_draft');
      await resetForm();
      await loadData();
      setEstimateToArchive(null);
    } catch (err) {
      console.error('Error archiving estimate:', err);
      showError('Failed to archive estimate');
    }
  };

  const handleRestoreEstimate = async (estimateId: string) => {
    try {
      setError(null);

      const { error: restoreError } = await supabase
        .from('estimates')
        .update({ archived: false })
        .eq('id', estimateId);

      if (restoreError) throw restoreError;

      showSuccess('Estimate restored successfully');
      await loadArchivedEstimates();
    } catch (err) {
      console.error('Error restoring estimate:', err);
      showError('Failed to restore estimate');
    }
  };

  const loadArchivedEstimates = async () => {
    try {
      setLoading(true);
      setError(null);

      const { data, error } = await supabase
        .from('estimates')
        .select('*, yachts(name), repair_requests(id, status)')
        .eq('archived', true)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setEstimates(data || []);
    } catch (err) {
      console.error('Error loading archived estimates:', err);
      setError('Failed to load archived estimates');
    } finally {
      setLoading(false);
    }
  };

  const openApproveModal = (estimateId: string) => {
    setEstimateToApprove(estimateId);
    setShowApproveModal(true);
  };

  const handleApproveEstimate = async () => {
    if (!estimateToApprove) return;

    setShowApproveModal(false);

    try {
      setError(null);
      setLoading(true);

      // Save any pending edits first so the work order is created from the
      // latest saved version of the estimate, not an older snapshot.
      if (editingId === estimateToApprove) {
        const savedId = await saveEstimate(true);
        if (!savedId) {
          setError('Could not save the estimate. Please fix any errors and try approving again.');
          return;
        }
      }

      const { count: taskCount } = await supabase
        .from('estimate_tasks')
        .select('*', { count: 'exact', head: true })
        .eq('estimate_id', estimateToApprove);

      const { count: lineItemCount } = await supabase
        .from('estimate_line_items')
        .select('*', { count: 'exact', head: true })
        .eq('estimate_id', estimateToApprove);

      if (!taskCount || taskCount === 0) {
        throw new Error('This estimate has no tasks. Please open and re-save the estimate before approving.');
      }
      if (!lineItemCount || lineItemCount === 0) {
        throw new Error('This estimate has no line items. Please open and re-save the estimate before approving.');
      }

      const { data, error } = await supabase
        .rpc('approve_estimate', {
          p_estimate_id: estimateToApprove,
          p_user_id: userId
        });

      if (error) throw error;

      await loadData();

      // If this estimate is linked to a salvage report, generate and attach the work order PDF
      try {
        const { data: woData } = await supabase
          .from('work_orders')
          .select('*, yachts(name, manufacturer, model), estimates(subtotal, discount_percentage, discount_amount, sales_tax_rate, sales_tax_amount, shop_supplies_rate, shop_supplies_amount, park_fees_rate, park_fees_amount, surcharge_rate, surcharge_amount, total_amount, notes, customer_notes)')
          .eq('estimate_id', estimateToApprove)
          .maybeSingle();
        if (woData) {
          const companyInfo = await getCompanyInfoForPdf(woData.company_id);
          const { data: woTasks } = await supabase
            .from('work_order_tasks')
            .select('*')
            .eq('work_order_id', woData.id)
            .order('task_order');
          const tasksWithItems = await Promise.all(
            (woTasks || []).map(async (task) => {
              const { data: items } = await supabase
                .from('work_order_line_items')
                .select('*')
                .eq('task_id', task.id)
                .order('line_order');
              return { ...task, lineItems: items || [] };
            })
          );
          const yachtName = woData.yachts?.name || null;
          const woPdf = await generateWorkOrderPDF(woData, tasksWithItems, yachtName, companyInfo);
          await attachPdfToWorkOrderSalvageReport(woData.id, woPdf, `${woData.work_order_number} - Work Order.pdf`);
        }
      } catch (salvageErr) {
        console.warn('Failed to attach work order PDF to salvage report:', salvageErr);
      }

      if (data?.low_stock_alerts && data.low_stock_alerts.length > 0) {
        const alerts = data.low_stock_alerts;
        const negativeStock = alerts.filter((a: any) => a.is_negative);
        const lowStock = alerts.filter((a: any) => !a.is_negative);

        let alertMessage = `Estimate approved and converted to Work Order ${data.work_order_number}!\n\n`;

        if (negativeStock.length > 0) {
          alertMessage += 'CRITICAL - NEGATIVE INVENTORY:\n';
          negativeStock.forEach((alert: any) => {
            alertMessage += `• ${alert.part_number} - ${alert.part_name}: ${alert.current_quantity} (ORDER IMMEDIATELY)\n`;
          });
          alertMessage += '\n';
        }

        if (lowStock.length > 0) {
          alertMessage += 'LOW STOCK - REORDER NEEDED:\n';
          lowStock.forEach((alert: any) => {
            alertMessage += `• ${alert.part_number} - ${alert.part_name}: ${alert.current_quantity} remaining\n`;
          });
        }

        showSuccess(alertMessage);
      } else {
        showSuccess(`Estimate approved and converted to Work Order ${data.work_order_number}!`);
      }
    } catch (err: any) {
      console.error('Error approving estimate:', err);
      const errorMessage = err.message || 'Failed to approve estimate';
      setError(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const openDenyModal = (estimateId: string) => {
    setEstimateToDeny(estimateId);
    setShowDenyModal(true);
  };

  const handleDenyEstimate = async () => {
    if (!estimateToDeny) return;

    setShowDenyModal(false);

    try {
      setError(null);
      setLoading(true);

      const { error } = await supabase
        .rpc('deny_estimate', {
          p_estimate_id: estimateToDeny,
          p_user_id: userId
        });

      if (error) throw error;

      showSuccess('Estimate has been denied and archived.');
      await loadData();
    } catch (err: any) {
      console.error('Error denying estimate:', err);
      setError(err.message || 'Failed to deny estimate');
      showError('Error: ' + (err.message || 'Failed to deny estimate'));
    } finally {
      setLoading(false);
    }
  };

  const handlePrintEstimate = async (estimateId: string, showPartNumbers: boolean) => {
    try {
      setError(null);
      setShowPrintModal(false);

      const { data: estimateData, error: estimateError } = await supabase
        .from('estimates')
        .select('*, yachts(name, manufacturer, model)')
        .eq('id', estimateId)
        .single();

      if (estimateError) throw estimateError;

      const companyInfo = await getCompanyInfoForPdf(estimateData.company_id);

      const { data: tasksData, error: tasksError } = await supabase
        .from('estimate_tasks')
        .select('*')
        .eq('estimate_id', estimateId)
        .order('task_order');

      if (tasksError) throw tasksError;

      const tasksWithLineItems = await Promise.all(
        tasksData.map(async (task) => {
          const { data: lineItemsData, error: lineItemsError } = await supabase
            .from('estimate_line_items')
            .select('*')
            .eq('task_id', task.id)
            .order('line_order');

          if (lineItemsError) throw lineItemsError;

          return {
            ...task,
            lineItems: lineItemsData
          };
        })
      );

      const yachtName = estimateData.yachts?.name || null;
      const yachtMake = estimateData.yachts?.manufacturer || null;
      const yachtModel = estimateData.yachts?.model || null;
      const { data: printPhotosData } = await supabase.from('estimate_photos').select('*').eq('estimate_id', estimateId).order('created_at', { ascending: false });
      let pdf = await generateEstimatePDF(estimateData, tasksWithLineItems, yachtName, companyInfo, yachtMake, yachtModel, showPartNumbers, printPhotosData || []);

      if (estimateData.trip_inspection_id) {
        const { data: inspectionData } = await supabase
          .from('trip_inspections')
          .select('*, yachts(name)')
          .eq('id', estimateData.trip_inspection_id)
          .maybeSingle();

        if (inspectionData) {
          if (inspectionData.inspector_id) {
            const { data: inspectorData } = await supabase
              .from('user_profiles')
              .select('first_name, last_name')
              .eq('user_id', inspectionData.inspector_id)
              .maybeSingle();
            if (inspectorData) (inspectionData as any).user_profiles = inspectorData;
          }

          const { data: photosData } = await supabase
            .from('inspection_photos')
            .select('*')
            .eq('inspection_id', inspectionData.id);

          pdf = await generateTripInspectionPDF(inspectionData, photosData || [], pdf);
        }
      }

      const pdfBlob = pdf.output('blob');
      const pdfUrl = URL.createObjectURL(pdfBlob);
      window.open(pdfUrl, '_blank');
    } catch (err) {
      console.error('Error printing estimate:', err);
      setError('Failed to print estimate');
    }
  };

  const handleResendToAdmin = async (estimateId: string, repairRequestId: string) => {
    try {
      setSendingToAdmin(true);
      const { data: estimateData, error: estimateError } = await supabase
        .from('estimates')
        .select('*, yachts(name, manufacturer, model)')
        .eq('id', estimateId)
        .single();
      if (estimateError) throw estimateError;

      if (!estimateData.is_retail_customer && estimateData.yacht_id) {
        const { data: yachtManagers } = await supabase
          .from('user_profiles')
          .select('first_name, last_name, email, notification_email')
          .eq('yacht_id', estimateData.yacht_id)
          .eq('can_approve_repairs', true)
          .eq('is_active', true);

        const repairManagers = (yachtManagers || [])
          .map((m: any) => ({
            email: (m.notification_email || m.email || '').trim(),
            name: `${m.first_name || ''} ${m.last_name || ''}`.trim(),
          }))
          .filter((m: any) => m.email);

        if (repairManagers.length === 0) {
          showError('No repair managers found for this yacht');
          return;
        }
        const { data: { session } } = await supabase.auth.getSession();
        const apiUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-repair-estimate-email`;
        let sent = 0;
        for (const manager of repairManagers) {
          const resp = await fetch(apiUrl, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${session?.access_token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              repairRequestId,
              recipientEmail: manager.email,
              recipientName: manager.name
            })
          });
          if (resp.ok) sent++;
        }
        showSuccess(`Estimate PDF resent to ${sent} manager(s)`);
      } else {
        showError('No yacht managers to resend to');
      }
    } catch (err: any) {
      showError('Failed to resend: ' + (err.message || 'Unknown error'));
    } finally {
      setSendingToAdmin(false);
    }
  };

  const handleSendToAdmin = async (estimateId: string) => {
    try {
      setSendingToAdmin(true);
      setError(null);

      const { data: estimateData, error: estimateError } = await supabase
        .from('estimates')
        .select('*, yachts(name, manufacturer, model, company_id)')
        .eq('id', estimateId)
        .single();

      if (estimateError) throw estimateError;

      const companyInfo = await getCompanyInfoForPdf(estimateData.company_id);

      const { data: tasksData, error: tasksError } = await supabase
        .from('estimate_tasks')
        .select('*')
        .eq('estimate_id', estimateId)
        .order('task_order');

      if (tasksError) throw tasksError;

      if (!tasksData || tasksData.length === 0) {
        throw new Error('This estimate has no tasks. Please save the estimate with tasks and line items before sending to admin.');
      }

      const tasksWithLineItems = await Promise.all(
        (tasksData || []).map(async (task) => {
          const { data: lineItemsData, error: lineItemsError } = await supabase
            .from('estimate_line_items')
            .select('*')
            .eq('task_id', task.id)
            .order('line_order');

          if (lineItemsError) throw lineItemsError;

          return { ...task, lineItems: lineItemsData };
        })
      );

      const totalLineItems = tasksWithLineItems.reduce((sum, t) => sum + (t.lineItems?.length || 0), 0);
      if (totalLineItems === 0) {
        throw new Error('This estimate has no line items. Please save the estimate with line items before sending to admin.');
      }

      const yachtName = estimateData.yachts?.name || null;
      const yachtMake = estimateData.yachts?.manufacturer || null;
      const yachtModel = estimateData.yachts?.model || null;
      const { data: sendPhotosData } = await supabase.from('estimate_photos').select('*').eq('estimate_id', estimateId).order('created_at', { ascending: false });
      let pdf = await generateEstimatePDF(estimateData, tasksWithLineItems, yachtName, companyInfo, yachtMake, yachtModel, undefined, sendPhotosData || []);

      if (estimateData.trip_inspection_id) {
        const { data: inspectionData } = await supabase
          .from('trip_inspections')
          .select('*, yachts(name)')
          .eq('id', estimateData.trip_inspection_id)
          .maybeSingle();

        if (inspectionData) {
          if (inspectionData.inspector_id) {
            const { data: inspectorData } = await supabase
              .from('user_profiles')
              .select('first_name, last_name')
              .eq('user_id', inspectionData.inspector_id)
              .maybeSingle();
            if (inspectorData) (inspectionData as any).user_profiles = inspectorData;
          }

          const { data: photosData } = await supabase
            .from('inspection_photos')
            .select('*')
            .eq('inspection_id', inspectionData.id);

          pdf = await generateTripInspectionPDF(inspectionData, photosData || [], pdf);
        }
      }

      const pdfBlob = pdf.output('blob');
      const fileName = `estimate_${estimateData.estimate_number}.pdf`;
      const filePath = `estimates/${estimateId}/${fileName}`;

      const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });

      const { data: uploadData, error: uploadError } = await supabase.storage
        .from('estimate-pdfs')
        .upload(filePath, pdfFile, { upsert: true, cacheControl: '3600' });

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from('estimate-pdfs')
        .getPublicUrl(filePath);

      const totalFormatted = `$${(estimateData.total_amount || 0).toFixed(2)}`;
      const customerDisplay = estimateData.customer_name || yachtName || 'Unknown';
      const description = `Estimate ${estimateData.estimate_number} for ${customerDisplay}. Total: ${totalFormatted}. Created from the estimating system.`;

      const resolvedCompanyId = estimateData.company_id || estimateData.yachts?.company_id || null;

      const isRetail = estimateData.is_retail_customer === true && !estimateData.yacht_id;

      const insertPayload: Record<string, any> = {
        submitted_by: userId,
        company_id: resolvedCompanyId,
        title: `Estimate ${estimateData.estimate_number}`,
        description,
        file_url: publicUrl,
        file_name: fileName,
        estimate_pdf_url: publicUrl,
        estimate_pdf_name: fileName,
        estimate_id: estimateId,
        status: 'pending',
        is_retail_customer: isRetail,
        estimated_repair_cost: totalFormatted
      };

      if (!isRetail && estimateData.yacht_id) {
        insertPayload.yacht_id = estimateData.yacht_id;
      } else if (isRetail) {
        insertPayload.customer_name = estimateData.customer_name || customerDisplay;
        insertPayload.customer_email = estimateData.customer_email || null;
        insertPayload.customer_phone = estimateData.customer_phone || null;
      }

      const { data: newRR, error: rrError } = await supabase
        .from('repair_requests')
        .insert(insertPayload)
        .select('id')
        .single();

      if (rrError) throw rrError;

      await supabase.from('admin_notifications').insert({
        user_id: userId,
        yacht_id: estimateData.yacht_id || null,
        notification_type: 'repair_request',
        reference_id: newRR.id,
        message: `New repair request created from Estimate ${estimateData.estimate_number} for ${customerDisplay}. Total: ${totalFormatted}.`,
        company_id: resolvedCompanyId
      });

      if (!estimateData.is_retail_customer && estimateData.yacht_id) {
        const { data: yachtManagers } = await supabase
          .from('user_profiles')
          .select('first_name, last_name, email, notification_email')
          .eq('yacht_id', estimateData.yacht_id)
          .eq('can_approve_repairs', true)
          .eq('is_active', true);

        const repairManagers = (yachtManagers || [])
          .map((m: any) => ({
            email: (m.notification_email || m.email || '').trim(),
            name: `${m.first_name || ''} ${m.last_name || ''}`.trim(),
          }))
          .filter((m: any) => m.email);

        if (repairManagers.length > 0) {
          const recipientList = repairManagers.map((m: any) => m.email).join(', ');
          await supabase.from('repair_requests').update({ notification_recipients: recipientList }).eq('id', newRR.id);

          const { data: { session } } = await supabase.auth.getSession();
          const apiUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-repair-estimate-email`;
          for (const manager of repairManagers) {
            await fetch(apiUrl, {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${session?.access_token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                repairRequestId: newRR.id,
                recipientEmail: manager.email,
                recipientName: manager.name
              })
            });
          }
        }
      }

      setExistingRepairRequestId(newRR.id);
      showSuccess(`Repair request created from Estimate ${estimateData.estimate_number}`);
    } catch (err: any) {
      console.error('Error sending estimate to admin:', err);
      showError('Failed to create repair request: ' + (err.message || 'Unknown error'));
    } finally {
      setSendingToAdmin(false);
    }
  };

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      draft: 'bg-gray-100 text-gray-800',
      sent: 'bg-blue-100 text-blue-800',
      approved: 'bg-green-100 text-green-800',
      rejected: 'bg-red-100 text-red-800',
      converted: 'bg-purple-100 text-purple-800'
    };
    return colors[status] || colors.draft;
  };

  if (loading) {
    return <div className="p-8 text-center">Loading estimates...</div>;
  }

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-2xl font-bold text-gray-900">Estimates</h2>
        <button
          onClick={() => {
            setEditingIdSync(null);
            setFormData({
              is_retail_customer: false,
              yacht_id: '',
              vessel_id: '',
              customer_name: '',
              customer_email: '',
              customer_phone: '',
              marina_name: '',
              manager_name: '',
              manager_email: '',
              manager_phone: '',
              sales_tax_rate: formData.sales_tax_rate,
              shop_supplies_rate: formData.shop_supplies_rate,
              park_fees_rate: formData.park_fees_rate,
              surcharge_rate: formData.surcharge_rate,
              surcharge_cap: formData.surcharge_cap,
              apply_shop_supplies: true,
              apply_park_fees: true,
              discount_percentage: '',
              notes: '',
              customer_notes: DEFAULT_CUSTOMER_NOTES,
              deposit_required: false,
              deposit_type: 'percentage',
              deposit_percentage: '',
              status: 'draft',
              deposit_amount: ''
            });
            setTasks([]);
            setShowTaskForm(false);
            setEditingTaskIndex(null);
            setExpandedTasks(new Set());
            localStorage.removeItem('estimate_draft');
            setExistingRepairRequestId(null);
            setRepairRequestDeposit(null);
            setShowForm(true);
          }}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
        >
          <Plus className="w-4 h-4" />
          New Estimate
        </button>
      </div>

      {error && (
        <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-red-700">
          <AlertCircle className="w-5 h-5" />
          {error}
        </div>
      )}

      {showForm && (
        <div className="mb-6 bg-white border border-gray-200 rounded-lg p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold">
              {editingId ? 'Edit Estimate' : 'New Estimate'}
            </h3>
            <div className="flex items-center gap-2">
              {showAutoSaveIndicator && (
                <div className="flex items-center gap-2 text-sm text-green-600">
                  <Check className="w-4 h-4" />
                  <span>Draft saved</span>
                </div>
              )}
              <button
                type="button"
                onClick={handleCancel}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Action Buttons */}
          {editingId && (
            <div className="flex flex-wrap items-center gap-3 mb-4 pb-4 border-b border-gray-200">
              <button
                type="button"
                onClick={() => setShowPrintModal(true)}
                className="px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 flex items-center gap-2 text-sm font-medium"
              >
                <Printer className="w-4 h-4" />
                Print Estimate
              </button>
              {existingRepairRequestId ? (
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleResendToAdmin(editingId, existingRepairRequestId)}
                    disabled={sendingToAdmin}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center gap-2 text-sm font-medium transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <CheckCircle className="w-4 h-4" />
                    {sendingToAdmin ? 'Sending...' : 'Sent to Admin'}
                  </button>
                  {repairRequestDeposit?.status === 'paid' && repairRequestDeposit.amount ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-green-100 text-green-800 border border-green-300 rounded-lg text-xs font-semibold">
                      <CheckCircle className="w-3.5 h-3.5" />
                      Deposit Paid ${Number(repairRequestDeposit.amount).toFixed(2)}
                      {repairRequestDeposit.paid_at && (
                        <span className="text-green-600 font-normal">
                          · {new Date(repairRequestDeposit.paid_at).toLocaleDateString('en-US', { timeZone: 'America/Phoenix' })}
                        </span>
                      )}
                    </span>
                  ) : repairRequestDeposit?.status === 'pending' ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-yellow-100 text-yellow-800 border border-yellow-300 rounded-lg text-xs font-semibold">
                      Deposit Pending
                    </span>
                  ) : null}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSendToAdmin(editingId)}
                  disabled={sendingToAdmin}
                  className="px-4 py-2 bg-blue-700 text-white rounded-lg hover:bg-blue-800 disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-2 text-sm font-medium"
                >
                  <ClipboardList className="w-4 h-4" />
                  {sendingToAdmin ? 'Sending...' : 'Send to Admin'}
                </button>
              )}
              {(formData.status === 'draft' || formData.status === 'sent') && (
                <>
                  <button
                    type="button"
                    onClick={() => openApproveModal(editingId)}
                    className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 flex items-center gap-2 text-sm font-medium"
                  >
                    <CheckCircle className="w-4 h-4" />
                    Approve & Convert to Work Order
                  </button>
                  <button
                    type="button"
                    onClick={() => openDenyModal(editingId)}
                    className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 flex items-center gap-2 text-sm font-medium"
                  >
                    <XCircle className="w-4 h-4" />
                    Deny Estimate
                  </button>
                </>
              )}
              {formData.status === 'draft' && (
                <button
                  type="button"
                  onClick={() => handleArchiveEstimate(editingId)}
                  className="px-4 py-2 bg-orange-600 text-white rounded-lg hover:bg-orange-700 flex items-center gap-2 text-sm font-medium ml-auto"
                >
                  <Archive className="w-4 h-4" />
                  Archive Estimate
                </button>
              )}
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Work Title</label>
              <input
                type="text"
                value={formData.work_title}
                onChange={(e) => setFormData({ ...formData, work_title: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900"
                placeholder="e.g., Annual Service, Engine Repair, Survey Items..."
              />
            </div>

            <div className="flex items-center gap-3 bg-teal-50 border border-teal-200 rounded-lg px-4 py-3">
              <label className="flex items-center gap-3 cursor-pointer select-none">
                <div
                  onClick={() => setFormData({ ...formData, is_offseason: !formData.is_offseason })}
                  className={`relative inline-flex items-center w-11 h-6 rounded-full transition-colors ${formData.is_offseason ? 'bg-teal-600' : 'bg-gray-300'}`}
                >
                  <span className={`inline-block w-4 h-4 bg-white rounded-full shadow transition-transform ${formData.is_offseason ? 'translate-x-6' : 'translate-x-1'}`} />
                </div>
                <span className="text-sm font-medium text-gray-700">Off-Season Repair</span>
              </label>
              <p className="text-xs text-gray-500">Tag this estimate as off-season work. The tag is removed automatically once approved.</p>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Customer Type *</label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setFormData(prev => ({ ...prev, is_retail_customer: false, vessel_id: '' }));
                    setVesselEngines([]);
                    setVesselGenerators([]);
                    setShowVesselPartsSummary(false);
                  }}
                  className={`py-2.5 px-4 rounded-lg font-medium text-sm transition-all border ${
                    !formData.is_retail_customer
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  Yacht Customer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFormData(prev => ({ ...prev, is_retail_customer: true, yacht_id: '', trip_inspection_id: '' }));
                    setVesselEngines([]);
                    setVesselGenerators([]);
                    setShowVesselPartsSummary(false);
                  }}
                  className={`py-2.5 px-4 rounded-lg font-medium text-sm transition-all border ${
                    formData.is_retail_customer
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  Walk-In Customer
                </button>
              </div>
            </div>

            {formData.is_retail_customer ? (
              <div className="space-y-3 border border-gray-200 rounded-lg p-4 bg-gray-50">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-gray-800">Walk-In Customer Information</h4>
                  <button
                    type="button"
                    onClick={() => { setShowNewCustomerForm(true); setShowCustomerDropdown(false); }}
                    className="flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-700 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-lg transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    New Customer
                  </button>
                </div>

                {formData.customer_name && !showNewCustomerForm ? (
                  <div className="flex items-center justify-between bg-white border border-blue-200 rounded-lg px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <User className="w-4 h-4 text-blue-500 flex-shrink-0" />
                      <div>
                        <p className="text-sm font-medium text-gray-900">{formData.customer_name}</p>
                        <p className="text-xs text-gray-500">{[formData.customer_email, formData.customer_phone].filter(Boolean).join(' · ')}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => { setFormData(prev => ({ ...prev, customer_name: '', customer_email: '', customer_phone: '', vessel_id: '' })); setCustomerSearch(''); setSelectedCustomerId(''); setCustomerVessels([]); setShowNewVesselForm(false); }}
                      className="text-gray-400 hover:text-gray-600 ml-2"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : !showNewCustomerForm ? (
                  <div className="relative customer-search-container">
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                      <input
                        type="text"
                        placeholder="Search by name, email, or phone..."
                        value={customerSearch}
                        onChange={(e) => { setCustomerSearch(e.target.value); setShowCustomerDropdown(true); }}
                        onFocus={() => setShowCustomerDropdown(true)}
                        autoComplete="off"
                        className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 bg-white text-gray-900 placeholder-gray-400"
                      />
                    </div>
                    {showCustomerDropdown && (() => {
                      const search = customerSearch.toLowerCase();
                      const filtered = customers.filter(c => {
                        if (!search) return true;
                        const fullName = c.customer_type === 'business'
                          ? (c.business_name || '').toLowerCase()
                          : `${c.first_name || ''} ${c.last_name || ''}`.toLowerCase();
                        return fullName.includes(search) || (c.email || '').toLowerCase().includes(search) || (c.phone || '').includes(search);
                      });
                      return (
                        <div className="absolute z-50 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-56 overflow-y-auto">
                          {filtered.length === 0 ? (
                            <div className="px-4 py-3 text-sm text-gray-500 text-center">No customers found</div>
                          ) : (
                            filtered.map(c => {
                              const displayName = c.customer_type === 'business'
                                ? c.business_name
                                : `${c.first_name || ''} ${c.last_name || ''}`.trim();
                              return (
                                <button
                                  key={c.id}
                                  type="button"
                                  onClick={async () => {
                                    setCustomerSearch(displayName);
                                    setShowCustomerDropdown(false);
                                    setSelectedCustomerId(c.id);
                                    setCustomerVessels([]);
                                    setShowNewVesselForm(false);
                                    const vessels = await loadCustomerVessels(c.id);
                                    const autoVesselId = vessels.length === 1 ? vessels[0].id : '';
                                    setFormData(prev => ({ ...prev, customer_name: displayName, customer_email: c.email || '', customer_phone: c.phone || '', vessel_id: autoVesselId }));
                                    if (autoVesselId) {
                                      await loadVesselEquipment(autoVesselId, 'customer');
                                    }
                                  }}
                                  className="w-full text-left px-4 py-2.5 hover:bg-blue-50 transition-colors flex items-center gap-3 border-b border-gray-100 last:border-0"
                                >
                                  <User className="w-4 h-4 text-gray-400 flex-shrink-0" />
                                  <div>
                                    <p className="text-sm font-medium text-gray-900">{displayName}</p>
                                    {c.email && <p className="text-xs text-gray-500">{c.email}</p>}
                                    {c.phone && <p className="text-xs text-gray-400">{c.phone}</p>}
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>
                      );
                    })()}
                  </div>
                ) : null}

                {showNewCustomerForm && (
                  <div className="rounded-xl border border-blue-500/40 bg-[#0f1e3a] p-5 space-y-4 shadow-lg">
                    <div className="flex items-center justify-between">
                      <h5 className="text-sm font-semibold text-white">Quick Add Customer</h5>
                      <button
                        type="button"
                        onClick={() => { setShowNewCustomerForm(false); setNewCustomerForm({ customer_type: 'individual', first_name: '', last_name: '', business_name: '', email: '', phone: '', address_line1: '', address_line2: '', city: '', state: '', zip_code: '' }); }}
                        className="text-gray-400 hover:text-white transition-colors"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 rounded-lg overflow-hidden border border-[#1e3560]">
                      <button
                        type="button"
                        onClick={() => setNewCustomerForm({ ...newCustomerForm, customer_type: 'individual', business_name: '' })}
                        className={`py-2 text-sm font-medium transition-colors ${newCustomerForm.customer_type === 'individual' ? 'bg-blue-600 text-white' : 'bg-[#162040] text-gray-400 hover:text-gray-200'}`}
                      >
                        Individual
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewCustomerForm({ ...newCustomerForm, customer_type: 'business', first_name: '', last_name: '' })}
                        className={`py-2 text-sm font-medium transition-colors ${newCustomerForm.customer_type === 'business' ? 'bg-blue-600 text-white' : 'bg-[#162040] text-gray-400 hover:text-gray-200'}`}
                      >
                        Business
                      </button>
                    </div>

                    {newCustomerForm.customer_type === 'individual' ? (
                      <div className="grid grid-cols-2 gap-3">
                        <input
                          type="text"
                          value={newCustomerForm.first_name}
                          onChange={(e) => setNewCustomerForm({ ...newCustomerForm, first_name: e.target.value })}
                          placeholder="First Name"
                          className="px-3 py-2.5 rounded-lg bg-[#162040] border border-[#1e3560] text-white placeholder-gray-500 text-sm focus:outline-none focus:border-blue-500"
                        />
                        <input
                          type="text"
                          value={newCustomerForm.last_name}
                          onChange={(e) => setNewCustomerForm({ ...newCustomerForm, last_name: e.target.value })}
                          placeholder="Last Name"
                          className="px-3 py-2.5 rounded-lg bg-[#162040] border border-[#1e3560] text-white placeholder-gray-500 text-sm focus:outline-none focus:border-blue-500"
                        />
                      </div>
                    ) : (
                      <input
                        type="text"
                        value={newCustomerForm.business_name}
                        onChange={(e) => setNewCustomerForm({ ...newCustomerForm, business_name: e.target.value })}
                        placeholder="Business Name"
                        className="w-full px-3 py-2.5 rounded-lg bg-[#162040] border border-[#1e3560] text-white placeholder-gray-500 text-sm focus:outline-none focus:border-blue-500"
                      />
                    )}

                    <input
                      type="email"
                      value={newCustomerForm.email}
                      onChange={(e) => setNewCustomerForm({ ...newCustomerForm, email: e.target.value })}
                      placeholder="Email"
                      className="w-full px-3 py-2.5 rounded-lg bg-[#162040] border border-[#1e3560] text-white placeholder-gray-500 text-sm focus:outline-none focus:border-blue-500"
                    />

                    <input
                      type="tel"
                      value={newCustomerForm.phone}
                      onChange={(e) => setNewCustomerForm({ ...newCustomerForm, phone: e.target.value })}
                      placeholder="Phone"
                      className="w-full px-3 py-2.5 rounded-lg bg-[#162040] border border-[#1e3560] text-white placeholder-gray-500 text-sm focus:outline-none focus:border-blue-500"
                    />

                    <input
                      type="text"
                      value={newCustomerForm.address_line1}
                      onChange={(e) => setNewCustomerForm({ ...newCustomerForm, address_line1: e.target.value })}
                      placeholder="Address"
                      className="w-full px-3 py-2.5 rounded-lg bg-[#162040] border border-[#1e3560] text-white placeholder-gray-500 text-sm focus:outline-none focus:border-blue-500"
                    />

                    <input
                      type="text"
                      value={newCustomerForm.address_line2}
                      onChange={(e) => setNewCustomerForm({ ...newCustomerForm, address_line2: e.target.value })}
                      placeholder="Apt / Suite (optional)"
                      className="w-full px-3 py-2.5 rounded-lg bg-[#162040] border border-[#1e3560] text-white placeholder-gray-500 text-sm focus:outline-none focus:border-blue-500"
                    />

                    <div className="grid grid-cols-2 gap-3">
                      <input
                        type="text"
                        value={newCustomerForm.city}
                        onChange={(e) => setNewCustomerForm({ ...newCustomerForm, city: e.target.value })}
                        placeholder="City"
                        className="px-3 py-2.5 rounded-lg bg-[#162040] border border-[#1e3560] text-white placeholder-gray-500 text-sm focus:outline-none focus:border-blue-500"
                      />
                      <input
                        type="text"
                        value={newCustomerForm.state}
                        onChange={(e) => setNewCustomerForm({ ...newCustomerForm, state: e.target.value })}
                        placeholder="State"
                        className="px-3 py-2.5 rounded-lg bg-[#162040] border border-[#1e3560] text-white placeholder-gray-500 text-sm focus:outline-none focus:border-blue-500"
                      />
                    </div>

                    <input
                      type="text"
                      value={newCustomerForm.zip_code}
                      onChange={(e) => setNewCustomerForm({ ...newCustomerForm, zip_code: e.target.value })}
                      placeholder="ZIP Code"
                      className="w-full px-3 py-2.5 rounded-lg bg-[#162040] border border-[#1e3560] text-white placeholder-gray-500 text-sm focus:outline-none focus:border-blue-500"
                    />

                    <button
                      type="button"
                      onClick={handleSaveNewCustomer}
                      disabled={savingNewCustomer || (newCustomerForm.customer_type === 'business' ? !newCustomerForm.business_name.trim() : !newCustomerForm.first_name.trim() && !newCustomerForm.last_name.trim())}
                      className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors"
                    >
                      {savingNewCustomer ? 'Saving...' : 'Add Customer'}
                    </button>
                  </div>
                )}

                {selectedCustomerId && !showNewCustomerForm && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-medium text-gray-600">Select Vessel</label>
                      {!showNewVesselForm && (
                        <button
                          type="button"
                          onClick={() => setShowNewVesselForm(true)}
                          className="flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-700 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-lg transition-colors"
                        >
                          + New Vessel
                        </button>
                      )}
                    </div>

                    {showNewVesselForm && (
                      <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-3 mb-3 shadow-sm">
                        <div className="flex items-center justify-between">
                          <h5 className="text-sm font-semibold text-gray-800">Quick Add Vessel</h5>
                          <button
                            type="button"
                            onClick={() => { setShowNewVesselForm(false); setNewVesselForm({ vessel_name: '', manufacturer: '', model: '', year: '' }); }}
                            className="text-gray-400 hover:text-gray-600 transition-colors"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        <input
                          type="text"
                          placeholder="Vessel Name *"
                          value={newVesselForm.vessel_name}
                          onChange={(e) => setNewVesselForm({ ...newVesselForm, vessel_name: e.target.value })}
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900 placeholder-gray-400 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <div className="grid grid-cols-2 gap-3">
                          <input
                            type="text"
                            placeholder="Manufacturer"
                            value={newVesselForm.manufacturer}
                            onChange={(e) => setNewVesselForm({ ...newVesselForm, manufacturer: e.target.value })}
                            className="px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900 placeholder-gray-400 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                          <input
                            type="text"
                            placeholder="Model"
                            value={newVesselForm.model}
                            onChange={(e) => setNewVesselForm({ ...newVesselForm, model: e.target.value })}
                            className="px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900 placeholder-gray-400 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                        <input
                          type="number"
                          placeholder="Year"
                          value={newVesselForm.year}
                          onChange={(e) => setNewVesselForm({ ...newVesselForm, year: e.target.value })}
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900 placeholder-gray-400 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <button
                          type="button"
                          onClick={handleSaveNewVessel}
                          disabled={savingNewVessel || !newVesselForm.vessel_name.trim()}
                          className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors"
                        >
                          {savingNewVessel ? 'Saving...' : 'Add Vessel'}
                        </button>
                      </div>
                    )}

                    <select
                      value={formData.vessel_id}
                      onChange={async (e) => {
                        const vesselId = e.target.value;
                        setFormData(prev => ({ ...prev, vessel_id: vesselId }));
                        if (vesselId) {
                          try {
                            await loadVesselEquipment(vesselId, 'customer');
                          } catch (loadError) {
                            console.error('Error loading customer vessel equipment:', loadError);
                            setVesselEngines([]);
                            setVesselGenerators([]);
                            setShowVesselPartsSummary(false);
                          }
                        } else {
                          setVesselEngines([]);
                          setVesselGenerators([]);
                          setShowVesselPartsSummary(false);
                        }
                      }}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white focus:ring-2 focus:ring-blue-500 focus:outline-none text-sm text-gray-900"
                    >
                      <option value="">Select a vessel</option>
                      {customerVessels.map((vessel: any) => (
                        <option key={vessel.id} value={vessel.id}>
                          {vessel.vessel_name}{vessel.manufacturer && vessel.model ? ` (${vessel.manufacturer} ${vessel.model})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="border border-gray-200 rounded-lg p-4 bg-gray-50">
                  <h4 className="text-sm font-semibold text-gray-800 mb-3">Customer Information</h4>
                  {!formData.customer_name && <div className="relative yacht-customer-search-container mb-3">
                    <label className="block text-sm font-medium text-gray-700 mb-1">Search Customer Database</label>
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                      <input
                        type="text"
                        placeholder="Search by name, email, or phone..."
                        value={yachtCustomerSearch}
                        onChange={(e) => { setYachtCustomerSearch(e.target.value); setShowYachtCustomerDropdown(true); }}
                        onFocus={() => setShowYachtCustomerDropdown(true)}
                        className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 bg-white text-gray-900 placeholder-gray-400"
                      />
                    </div>
                    {showYachtCustomerDropdown && (() => {
                      const search = yachtCustomerSearch.toLowerCase();
                      const filtered = customers.filter(c => {
                        if (!search) return true;
                        const fullName = c.customer_type === 'business'
                          ? (c.business_name || '').toLowerCase()
                          : `${c.first_name || ''} ${c.last_name || ''}`.toLowerCase();
                        return fullName.includes(search) || (c.email || '').toLowerCase().includes(search) || (c.phone || '').includes(search);
                      });
                      return (
                        <div className="absolute z-50 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-56 overflow-y-auto">
                          {filtered.length === 0 ? (
                            <div className="px-4 py-3 text-sm text-gray-500 text-center">No customers found</div>
                          ) : (
                            filtered.map(c => {
                              const displayName = c.customer_type === 'business'
                                ? c.business_name
                                : `${c.first_name || ''} ${c.last_name || ''}`.trim();
                              return (
                                <button
                                  key={c.id}
                                  type="button"
                                  onClick={() => {
                                    setFormData({ ...formData, customer_name: displayName, customer_email: c.email || '', customer_phone: c.phone || '' });
                                    setYachtCustomerSearch(displayName);
                                    setShowYachtCustomerDropdown(false);
                                  }}
                                  className="w-full text-left px-4 py-2.5 hover:bg-blue-50 transition-colors flex items-center gap-3 border-b border-gray-100 last:border-0"
                                >
                                  <User className="w-4 h-4 text-gray-400 flex-shrink-0" />
                                  <div>
                                    <p className="text-sm font-medium text-gray-900">{displayName}</p>
                                    {c.email && <p className="text-xs text-gray-500">{c.email}</p>}
                                    {c.phone && <p className="text-xs text-gray-400">{c.phone}</p>}
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>
                      );
                    })()}
                  </div>}

                  {formData.customer_name && (
                    <div className="flex items-center justify-between bg-white border border-blue-200 rounded-lg px-3 py-2.5 mt-2">
                      <div className="flex items-center gap-2">
                        <User className="w-4 h-4 text-blue-500 flex-shrink-0" />
                        <div>
                          <p className="text-sm font-medium text-gray-900">{formData.customer_name}</p>
                          <p className="text-xs text-gray-500">{[formData.customer_email, formData.customer_phone].filter(Boolean).join(' · ')}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => { setFormData({ ...formData, customer_name: '', customer_email: '', customer_phone: '' }); setYachtCustomerSearch(''); }}
                        className="text-gray-400 hover:text-gray-600 ml-2"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Yacht * {yachts.length > 0 && <span className="text-xs text-gray-700">({yachts.length} available)</span>}
                </label>
                <select
                  required
                  value={formData.yacht_id}
                  onChange={(e) => handleYachtChange(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 bg-white text-gray-900"
                >
                  <option value="" className="text-gray-700">Select a yacht</option>
                  {yachts.length === 0 ? (
                    <option value="" disabled>No yachts available</option>
                  ) : (
                    yachts.map((yacht) => (
                      <option key={yacht.id} value={yacht.id} className="text-gray-900">{yacht.name}</option>
                    ))
                  )}
                </select>
                {yachts.length === 0 && (
                  <p className="mt-1 text-sm text-red-600">No active yachts found. Please check your permissions.</p>
                )}
                </div>

                {formData.yacht_id && availableInspections.length > 0 && (
                  <div className="mt-4">
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Attach Trip Inspection <span className="text-xs text-gray-500">(optional)</span>
                    </label>
                    <select
                      value={formData.trip_inspection_id}
                      onChange={(e) => setFormData({ ...formData, trip_inspection_id: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 bg-white text-gray-900"
                    >
                      <option value="">No inspection attached</option>
                      {availableInspections.map((insp) => (
                        <option key={insp.id} value={insp.id}>
                          {new Date(insp.inspection_date).toLocaleDateString()} - {insp.inspection_type || 'Inspection'} ({insp.overall_condition || 'N/A'})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {formData.yacht_id && (
                  <div className="mt-4 bg-blue-50 p-4 rounded-lg border border-blue-200">
                    <h4 className="text-sm font-semibold text-blue-900 mb-3">Repair Approval Manager</h4>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Marina Name</label>
                        <input
                          type="text"
                          value={formData.marina_name}
                          onChange={(e) => setFormData({ ...formData, marina_name: e.target.value })}
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900 focus:ring-2 focus:ring-blue-500"
                          placeholder="Marina name"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Manager Name</label>
                        <input
                          type="text"
                          value={formData.manager_name}
                          onChange={(e) => setFormData({ ...formData, manager_name: e.target.value })}
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900 focus:ring-2 focus:ring-blue-500"
                          placeholder="Manager name"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Manager Email</label>
                        <input
                          type="email"
                          value={formData.manager_email}
                          onChange={(e) => setFormData({ ...formData, manager_email: e.target.value })}
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900 focus:ring-2 focus:ring-blue-500"
                          placeholder="manager@example.com"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Manager Phone</label>
                        <input
                          type="tel"
                          value={formData.manager_phone}
                          onChange={(e) => setFormData({ ...formData, manager_phone: e.target.value })}
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900 focus:ring-2 focus:ring-blue-500"
                          placeholder="(555) 123-4567"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {(vesselEngines.length > 0 || vesselGenerators.length > 0) && (
              <div className="mt-4 border border-blue-200 rounded-lg bg-blue-50 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowVesselPartsSummary(!showVesselPartsSummary)}
                  className="w-full px-4 py-3 flex items-center justify-between hover:bg-blue-100 transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <ClipboardList className="w-4 h-4 text-blue-600" />
                    <span className="text-sm font-semibold text-blue-900">
                      Vessel Service Parts ({vesselEngines.length} engine{vesselEngines.length !== 1 ? 's' : ''}, {vesselGenerators.length} generator{vesselGenerators.length !== 1 ? 's' : ''})
                    </span>
                  </div>
                  {showVesselPartsSummary ? <ChevronUp className="w-4 h-4 text-blue-600" /> : <ChevronDown className="w-4 h-4 text-blue-600" />}
                </button>
                {showVesselPartsSummary && (
                  <div className="px-4 pb-4 space-y-3">
                    {vesselEngines.map((engine, idx) => {
                      const label = engine.label || `Engine ${idx + 1}`;
                      const parts = extractServicePartsGrouped(engine);
                      return (
                        <div key={`engine-${idx}`} className="bg-white rounded-lg border border-gray-200 p-3">
                          <div className="flex items-center justify-between mb-2">
                            <div>
                              <span className="text-xs font-semibold text-gray-700 uppercase tracking-wide">{label}</span>
                              {engine.model_number && <span className="ml-2 text-xs text-gray-500">{engine.model_number}</span>}
                              {engine.serial_number && <span className="ml-2 text-xs text-gray-400">S/N: {engine.serial_number}</span>}
                            </div>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => openServicePartsModal('engine', engine, label)}
                                className="text-xs px-2.5 py-1 bg-blue-600 text-white rounded hover:bg-blue-700 font-medium"
                              >
                                Add Parts to Task
                              </button>
                              <button
                                type="button"
                                onClick={() => handleQuickFullService('engine', engine, label)}
                                className="text-xs px-2.5 py-1 bg-green-600 text-white rounded hover:bg-green-700 font-medium"
                              >
                                Quick Full Service
                              </button>
                            </div>
                          </div>
                          {parts.length > 0 ? (
                            <div className="grid grid-cols-2 gap-1.5">
                              {parts.map((part) => (
                                <div key={part.fieldName} className="text-xs">
                                  <span className="font-medium text-gray-700">{part.label}:</span>{' '}
                                  <span className="text-gray-900">{part.primary || '-'}</span>
                                  {part.alt1 && <span className="text-gray-500"> | Alt1: {part.alt1}</span>}
                                  {part.alt2 && <span className="text-gray-500"> | Alt2: {part.alt2}</span>}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-gray-400">No service parts saved</p>
                          )}
                        </div>
                      );
                    })}
                    {vesselGenerators.map((gen, idx) => {
                      const label = gen.label || `Generator ${idx + 1}`;
                      const parts = extractServicePartsGrouped(gen);
                      return (
                        <div key={`gen-${idx}`} className="bg-white rounded-lg border border-gray-200 p-3">
                          <div className="flex items-center justify-between mb-2">
                            <div>
                              <span className="text-xs font-semibold text-gray-700 uppercase tracking-wide">{label}</span>
                              {gen.model_number && <span className="ml-2 text-xs text-gray-500">{gen.model_number}</span>}
                              {gen.serial_number && <span className="ml-2 text-xs text-gray-400">S/N: {gen.serial_number}</span>}
                            </div>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => openServicePartsModal('generator', gen, label)}
                                className="text-xs px-2.5 py-1 bg-blue-600 text-white rounded hover:bg-blue-700 font-medium"
                              >
                                Add Parts to Task
                              </button>
                              <button
                                type="button"
                                onClick={() => handleQuickFullService('generator', gen, label)}
                                className="text-xs px-2.5 py-1 bg-green-600 text-white rounded hover:bg-green-700 font-medium"
                              >
                                Quick Full Service
                              </button>
                            </div>
                          </div>
                          {parts.length > 0 ? (
                            <div className="grid grid-cols-2 gap-1.5">
                              {parts.map((part) => (
                                <div key={part.fieldName} className="text-xs">
                                  <span className="font-medium text-gray-700">{part.label}:</span>{' '}
                                  <span className="text-gray-900">{part.primary || '-'}</span>
                                  {part.alt1 && <span className="text-gray-500"> | Alt1: {part.alt1}</span>}
                                  {part.alt2 && <span className="text-gray-500"> | Alt2: {part.alt2}</span>}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-gray-400">No service parts saved</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Tasks Section */}
            <div className="border-t pt-4">
              <div className="flex justify-between items-center mb-3">
                <h4 className="text-md font-semibold text-gray-900">Tasks</h4>
                <button
                  type="button"
                  onClick={() => {
                    setShowTaskForm(true);
                    setTaskFormPosition('top');
                    setEditingTaskIndex(null);
                    setTaskFormData({ task_name: '', task_overview: '' });
                  }}
                  className="text-sm text-blue-600 hover:text-blue-700 flex items-center gap-1"
                >
                  <Plus className="w-4 h-4" />
                  Add Task
                </button>
              </div>

              {showTaskForm && taskFormPosition === 'top' && (
                <div className="mb-4 p-4 bg-gray-50 rounded-lg space-y-3">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Task Name *</label>
                    <input
                      type="text"
                      required
                      value={taskFormData.task_name}
                      onChange={(e) => setTaskFormData({ ...taskFormData, task_name: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900"
                      placeholder="e.g., Engine Service, Hull Cleaning, etc."
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Vessel</label>
                    <select
                      value={taskFormData.vessel_id}
                      onChange={(e) => setTaskFormData({ ...taskFormData, vessel_id: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900"
                    >
                      <option value="">{formData.is_retail_customer ? 'Main vessel on this estimate' : 'Estimate vessel (default)'}</option>
                      {formData.is_retail_customer
                        ? customerVessels.map((vessel) => (
                            <option key={vessel.id} value={vessel.id}>
                              {vessel.vessel_name}{vessel.manufacturer || vessel.model ? ` (${[vessel.manufacturer, vessel.model].filter(Boolean).join(' ')})` : ''}
                            </option>
                          ))
                        : yachts.map((yacht) => (
                            <option key={yacht.id} value={yacht.id}>{yacht.name}</option>
                          ))}
                    </select>
                    <p className="text-xs text-gray-500 mt-1">Pick a different vessel to tag this task to it — useful when servicing multiple jet skis on one bill.</p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Task Overview</label>
                    <textarea
                      value={taskFormData.task_overview}
                      onChange={(e) => setTaskFormData({ ...taskFormData, task_overview: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900"
                      rows={3}
                      placeholder="Describe what this task involves..."
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowTaskForm(false);
                        setEditingTaskIndex(null);
                        setTaskFormData({ task_name: '', task_overview: '' });
                      }}
                      className="px-3 py-1 text-sm text-gray-700 bg-gray-100 rounded hover:bg-gray-200"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleAddTask}
                      className="px-3 py-1 text-sm text-white bg-blue-600 rounded hover:bg-blue-700"
                    >
                      {editingTaskIndex !== null ? 'Update Task' : 'Add Task'}
                    </button>
                  </div>
                </div>
              )}

              {tasks.length > 0 && (
                <div className="space-y-3">
                  {tasks.map((task, taskIndex) => (
                    <div key={taskIndex} className="border border-gray-300 rounded-lg overflow-hidden">
                      <div className="bg-gray-100 px-4 py-3 flex justify-between items-center">
                        <div className="flex items-center gap-2 flex-1">
                          <button
                            type="button"
                            onClick={() => toggleTaskExpanded(taskIndex)}
                            className="text-gray-600 hover:text-gray-800"
                          >
                            {expandedTasks.has(taskIndex) ? (
                              <ChevronUp className="w-5 h-5" />
                            ) : (
                              <ChevronDown className="w-5 h-5" />
                            )}
                          </button>
                          <div className="flex-1">
                            <h5 className="font-semibold text-gray-900">{task.task_name}</h5>
                            {(() => {
                              let taskVesselLabel = '';
                              if (task.vessel_id && task.vessel_source === 'customer_vessel') {
                                const v = customerVessels.find((cv: any) => cv.id === task.vessel_id);
                                taskVesselLabel = v ? v.vessel_name : '';
                              } else if (task.vessel_id && task.vessel_source === 'yacht') {
                                const y = yachts.find((yy: any) => yy.id === task.vessel_id);
                                taskVesselLabel = y ? y.name : '';
                              }
                              return taskVesselLabel ? (
                                <p className="text-xs font-medium text-blue-700 mt-0.5">Vessel: {taskVesselLabel}</p>
                              ) : null;
                            })()}
                            {task.task_overview && (
                              <p className="text-sm text-gray-600 mt-1">{task.task_overview}</p>
                            )}
                            <p className="text-xs text-gray-700 mt-1">
                              {task.lineItems.length} line item{task.lineItems.length !== 1 ? 's' : ''} -
                              ${task.lineItems.reduce((sum, item) => sum + item.total_price, 0).toFixed(2)}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleEditTask(taskIndex)}
                            className="text-blue-600 hover:text-blue-800"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTask(taskIndex)}
                            className="text-red-600 hover:text-red-800"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {expandedTasks.has(taskIndex) && (
                        <div className="p-4 bg-white">
                          <div className="flex justify-between items-center mb-3">
                            <span className="text-sm font-medium text-gray-700">Line Items</span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTaskIndex(taskIndex);
                                  setShowLineItemForm(true);
                                }}
                                className="text-sm text-blue-600 hover:text-blue-700 flex items-center gap-1"
                              >
                                <Plus className="w-4 h-4" />
                                Add Line
                              </button>
                              {packages.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveTaskIndex(taskIndex);
                                    setShowPackageModal(true);
                                  }}
                                  className="text-sm text-green-600 hover:text-green-700 flex items-center gap-1"
                                >
                                  <Package className="w-4 h-4" />
                                  Add Package
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTaskIndex(taskIndex);
                                  setShowSalvagePackageModal(true);
                                }}
                                className="text-sm text-orange-600 hover:text-orange-700 flex items-center gap-1"
                              >
                                <Package className="w-4 h-4" />
                                Add Salvage Package
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTaskIndex(taskIndex);
                                  setShowSalvageAssetModal(true);
                                }}
                                className="text-sm text-teal-600 hover:text-teal-700 flex items-center gap-1"
                              >
                                <Package className="w-4 h-4" />
                                Add Salvage Asset
                              </button>
                            </div>
                          </div>

                          {task.lineItems.length > 0 && (
                            <>
                              <div className="border border-gray-200 rounded-lg overflow-hidden mb-3">
                                <table className="w-full text-sm">
                                  <thead className="bg-gray-50">
                                    <tr>
                                      <th className="px-3 py-2 text-left text-xs font-medium text-gray-700">Description</th>
                                      <th className="px-3 py-2 text-right text-xs font-medium text-gray-700">Qty</th>
                                      <th className="px-3 py-2 text-right text-xs font-medium text-gray-700">Price</th>
                                      <th className="px-3 py-2 text-right text-xs font-medium text-gray-700">Total</th>
                                      <th className="px-3 py-2 text-right text-xs font-medium text-gray-700">Action</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {task.lineItems.map((item, lineIndex) => (
                                      (item.package_header || (item.line_type === 'labor' && item.description === '' && item.quantity === 0 && item.unit_price === 0)) ? (
                                        <tr key={lineIndex} className="border-t bg-green-50">
                                          <td colSpan={4} className="px-3 py-2">
                                            {editingPackageHeader?.taskIndex === taskIndex && editingPackageHeader?.lineIndex === lineIndex ? (
                                              <div className="flex items-center gap-2">
                                                <Package className="w-3.5 h-3.5 text-green-600 flex-shrink-0" />
                                                <input
                                                  type="text"
                                                  value={packageHeaderEditValue}
                                                  onChange={(e) => setPackageHeaderEditValue(e.target.value)}
                                                  onBlur={handleSavePackageHeaderEdit}
                                                  onKeyDown={(e) => { if (e.key === 'Enter') handleSavePackageHeaderEdit(); if (e.key === 'Escape') { setEditingPackageHeader(null); setPackageHeaderEditValue(''); } }}
                                                  className="text-xs font-semibold text-green-700 uppercase tracking-wide bg-transparent border-b border-green-400 focus:outline-none w-48"
                                                  autoFocus
                                                />
                                              </div>
                                            ) : (
                                              <div
                                                className="flex items-center gap-2 cursor-pointer"
                                                onClick={() => { setEditingPackageHeader({ taskIndex, lineIndex }); setPackageHeaderEditValue(item.package_header || ''); }}
                                                title="Click to rename"
                                              >
                                                <Package className="w-3.5 h-3.5 text-green-600" />
                                                <div>
                                                  <span className="text-xs font-semibold text-green-700 uppercase tracking-wide">{item.package_header || 'Click to name package'}</span>
                                                  {item.work_details && (
                                                    <div className="text-xs text-green-800 font-medium normal-case tracking-normal mt-0.5">{item.work_details}</div>
                                                  )}
                                                </div>
                                              </div>
                                            )}
                                          </td>
                                          <td className="px-3 py-2 text-right align-top">
                                            <button
                                              type="button"
                                              onClick={() => handleRemoveLineItem(taskIndex, lineIndex)}
                                              className="text-red-600 hover:text-red-800"
                                              title="Remove package header"
                                            >
                                              <Trash2 className="w-4 h-4" />
                                            </button>
                                          </td>
                                        </tr>
                                      ) : (
                                      <tr key={lineIndex} className="border-t">
                                        <td className="px-3 py-2">
                                          <div className="flex items-center gap-2">
                                            <span className="text-xs text-gray-700 uppercase">{item.line_type}</span>
                                            {item.is_taxable && (
                                              <span className="text-xs px-1.5 py-0.5 bg-green-100 text-green-700 rounded">Taxable</span>
                                            )}
                                          </div>
                                          <div className="font-medium text-gray-900">{item.description}</div>
                                          {item.line_type === 'part' && item.unit_price === 0 && (
                                            <div className="flex items-center gap-1 text-xs text-amber-700 mt-1">
                                              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                                              <span>No price on file for this part. Enter a unit price before sending.</span>
                                            </div>
                                          )}
                                          {item.work_details && (
                                            <div className="text-xs text-gray-600 mt-1 whitespace-pre-wrap">
                                              {item.work_details}
                                            </div>
                                          )}
                                        </td>
                                        <td className="px-3 py-2 text-right align-top text-gray-900">{item.quantity}</td>
                                        <td className="px-3 py-2 text-right align-top text-gray-900">${item.unit_price.toFixed(2)}</td>
                                        <td className="px-3 py-2 text-right align-top text-gray-900">${item.total_price.toFixed(2)}</td>
                                        <td className="px-3 py-2 text-right align-top">
                                          <div className="flex items-center justify-end gap-2">
                                            <button
                                              type="button"
                                              onClick={() => handleEditLineItem(taskIndex, lineIndex)}
                                              className="text-blue-600 hover:text-blue-800"
                                              title="Edit line item"
                                            >
                                              <Edit2 className="w-4 h-4" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleRemoveLineItem(taskIndex, lineIndex)}
                                              className="text-red-600 hover:text-red-800"
                                              title="Remove line item"
                                            >
                                              <Trash2 className="w-4 h-4" />
                                            </button>
                                          </div>
                                        </td>
                                      </tr>
                                      )
                                    ))}
                                  {task.lineItems.filter(i => !(i.package_header || (i.line_type === 'labor' && i.description === '' && i.quantity === 0 && i.unit_price === 0))).length > 0 && (
                                    <tr className="border-t-2 border-gray-300 bg-gray-50">
                                      <td colSpan={3} className="px-3 py-2 text-right text-sm font-semibold text-gray-700">Task Subtotal</td>
                                      <td className="px-3 py-2 text-right text-sm font-semibold text-gray-900">
                                        ${task.lineItems.filter(i => !(i.package_header || (i.line_type === 'labor' && i.description === '' && i.quantity === 0 && i.unit_price === 0))).reduce((sum, i) => sum + (i.total_price || 0), 0).toFixed(2)}
                                      </td>
                                      <td></td>
                                    </tr>
                                  )}
                                  </tbody>
                                </table>
                              </div>

                              <div className="mt-3 pt-3 border-t border-gray-200">
                                <label className="flex items-center gap-2">
                                  <input
                                    type="checkbox"
                                    checked={task.apply_surcharge}
                                    onChange={(e) => {
                                      const updatedTasks = [...tasks];
                                      updatedTasks[taskIndex].apply_surcharge = e.target.checked;
                                      setTasks(updatedTasks);
                                    }}
                                    className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                                  />
                                  <span className="text-sm font-medium text-gray-700">Apply surcharge to this task</span>
                                </label>
                              </div>
                            </>
                          )}

                          {showLineItemForm && activeTaskIndex === taskIndex && (
                            <div className="mb-4 p-4 bg-gray-50 rounded-lg space-y-3">
                              <p className="text-sm font-semibold text-gray-800">
                                {editingLineItemIndex !== null ? 'Edit Line Item' : 'Add Line Item'}
                              </p>
                              <div className="grid grid-cols-2 gap-3">
                                <div>
                                  <label className="block text-sm font-medium text-gray-700 mb-1">Type</label>
                                  <select
                                    value={lineItemFormData.line_type}
                                    onChange={(e) => setLineItemFormData({ ...lineItemFormData, line_type: e.target.value as any })}
                                    className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900"
                                  >
                                    <option value="labor">Labor</option>
                                    <option value="part">Part</option>
                                  </select>
                                </div>

                                {lineItemFormData.line_type === 'labor' && (
                                  <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Labor Code</label>
                                    <select
                                      value={lineItemFormData.labor_code_id}
                                      onChange={(e) => handleLaborCodeChange(e.target.value)}
                                      className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900"
                                    >
                                      <option value="">Select labor code</option>
                                      {laborCodes.map((lc) => (
                                        <option key={lc.id} value={lc.id}>
                                          {lc.code} - {lc.name} (${lc.hourly_rate}/hr)
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                )}

                                {lineItemFormData.line_type === 'part' && (
                                  <>
                                    <div className="relative part-search-container">
                                      <label className="block text-sm font-medium text-gray-700 mb-1">
                                        Part Number / Name
                                        <span className="ml-2 text-xs text-gray-700">
                                          ({parts.length} inventory + {mercuryPartsCount.toLocaleString()} Mercury + wholesale parts)
                                        </span>
                                      </label>
                                      <input
                                        type="text"
                                        value={lineItemFormData.part_number_search}
                                        onChange={(e) => handlePartNumberSearch(e.target.value)}
                                        onFocus={() => {
                                          if (lineItemFormData.part_number_search.trim() && filteredParts.length > 0) {
                                            setShowPartDropdown(true);
                                          }
                                        }}
                                        placeholder="Start typing part number or name..."
                                        className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900"
                                      />

                                      {showPartDropdown && filteredParts.length > 0 && (
                                        <div className="absolute z-50 w-full mt-1 bg-white border border-gray-300 rounded-lg shadow-lg max-h-60 overflow-y-auto">
                                          {filteredParts.map((part, idx) => (
                                            <button
                                              key={`${part.source}-${part.id}-${idx}`}
                                              type="button"
                                              onClick={() => handleSelectPartFromDropdown(part)}
                                              className="w-full text-left px-3 py-2 hover:bg-blue-50 border-b border-gray-100 last:border-b-0 transition-colors"
                                            >
                                              <div className="flex items-center gap-2 mb-1">
                                                <span className="font-medium text-gray-900">{part.part_number}</span>
                                                <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                                                  part.source === 'mercury'
                                                    ? 'bg-orange-100 text-orange-800'
                                                    : part.source === 'marine_wholesale'
                                                      ? 'bg-teal-100 text-teal-800'
                                                      : 'bg-blue-100 text-blue-800'
                                                }`}>
                                                  {part.source === 'mercury' ? 'Mercury Marine' : part.source === 'marine_wholesale' ? 'Wholesale' : 'Inventory'}
                                                </span>
                                                {part.source === 'inventory' && part._is_alt && (
                                                  <span className="px-1.5 py-0.5 rounded text-xs font-medium bg-amber-100 text-amber-700">Alt #</span>
                                                )}
                                                {part.source === 'inventory' && !part._is_alt && part.alternative_part_numbers && (
                                                  <span className="px-1.5 py-0.5 rounded text-xs font-medium bg-green-100 text-green-700">Primary</span>
                                                )}
                                                {part.source === 'mercury' && part.item_status && (
                                                  <span className="text-xs text-gray-700">({part.item_status})</span>
                                                )}
                                              </div>
                                              <div className="text-sm text-gray-600">
                                                {part.source === 'mercury' ? (part.description || part.name) : part.name}
                                              </div>
                                              {part.source === 'inventory' && part.alternative_part_numbers && (
                                                <div className="text-xs text-gray-400">
                                                  {part._is_alt ? `Primary: ${part.alternative_part_numbers}` : `Alt: ${part.alternative_part_numbers}`}
                                                </div>
                                              )}
                                              <div className="text-sm text-green-600 font-medium">
                                                ${part.source === 'mercury' ? (part.msrp ? part.msrp.toFixed(2) : '0.00') : part.source === 'marine_wholesale' ? (part.list_price ? parseFloat(part.list_price).toFixed(2) : '0.00') : (part.unit_price ? part.unit_price.toFixed(2) : '0.00')}
                                              </div>
                                              {part.source === 'mercury' && (part.core_charge > 0 || part.container_charge > 0) && (
                                                <div className="text-xs text-blue-600 mt-1">
                                                  {part.core_charge > 0 && `Core: $${part.core_charge.toFixed(2)} `}
                                                  {part.container_charge > 0 && `Container: $${part.container_charge.toFixed(2)}`}
                                                </div>
                                              )}
                                              {part.source === 'mercury' && part.superseded_part_number && (
                                                <div className="text-xs text-gray-700 mt-1">
                                                  Superseded by: {part.superseded_part_number}
                                                </div>
                                              )}
                                            </button>
                                          ))}
                                        </div>
                                      )}

                                      {lineItemFormData.part_number_search && !lineItemFormData.part_id && !lineItemFormData.mercury_part_id && !showPartDropdown && filteredParts.length === 0 && (
                                        <p className="text-xs text-orange-600 mt-1">No matching parts found</p>
                                      )}
                                      {(lineItemFormData.part_id || lineItemFormData.mercury_part_id) && (
                                        <div className="text-xs text-green-600 mt-1">
                                          <span>Part selected</span>
                                          {lineItemFormData.mercury_part_id && (
                                            <span className="ml-2 px-2 py-0.5 bg-orange-100 text-orange-800 rounded font-medium">Mercury Marine</span>
                                          )}
                                          {parseFloat(lineItemFormData.core_charge_amount) > 0 && (
                                            <div className="text-blue-600 mt-1">Core charge: ${parseFloat(lineItemFormData.core_charge_amount).toFixed(2)}</div>
                                          )}
                                          {parseFloat(lineItemFormData.container_charge_amount) > 0 && (
                                            <div className="text-blue-600">Container charge: ${parseFloat(lineItemFormData.container_charge_amount).toFixed(2)}</div>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                    <div>
                                      <label className="block text-sm font-medium text-gray-700 mb-1">Or Browse All Parts</label>
                                      <select
                                        value={lineItemFormData.part_id}
                                        onChange={(e) => handlePartChange(e.target.value)}
                                        className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900"
                                      >
                                        <option value="">Select part</option>
                                        {parts.map((part) => (
                                          <option key={part.id} value={part.id}>
                                            {part.part_number} - {part.name} (${part.unit_price})
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  </>
                                )}
                              </div>

                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                                <input
                                  type="text"
                                  required
                                  value={lineItemFormData.description}
                                  onChange={(e) => setLineItemFormData({ ...lineItemFormData, description: e.target.value })}
                                  className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900"
                                />
                              </div>

                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Work Details / Notes</label>
                                <textarea
                                  value={lineItemFormData.work_details}
                                  onChange={(e) => setLineItemFormData({ ...lineItemFormData, work_details: e.target.value })}
                                  className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900"
                                  rows={2}
                                  placeholder="Describe the work performed or additional details..."
                                />
                              </div>

                              <div className="grid grid-cols-3 gap-3">
                                <div>
                                  <label className="block text-sm font-medium text-gray-700 mb-1">
                                    {lineItemFormData.line_type === 'labor' ? 'Hours' : 'Quantity'}
                                  </label>
                                  <input
                                    type="number"
                                    required
                                    step="0.01"
                                    value={lineItemFormData.quantity}
                                    onChange={(e) => setLineItemFormData({ ...lineItemFormData, quantity: e.target.value })}
                                    className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900"
                                  />
                                </div>
                                <div>
                                  <label className="block text-sm font-medium text-gray-700 mb-1">Unit Price ($)</label>
                                  <input
                                    type="number"
                                    required
                                    step="0.01"
                                    value={lineItemFormData.unit_price}
                                    onChange={(e) => setLineItemFormData({ ...lineItemFormData, unit_price: e.target.value })}
                                    className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900"
                                  />
                                </div>
                                <div>
                                  <label className="block text-sm font-medium text-gray-700 mb-1">Total</label>
                                  <input
                                    type="text"
                                    disabled
                                    value={`$${(parseFloat(lineItemFormData.quantity) * parseFloat(lineItemFormData.unit_price)).toFixed(2)}`}
                                    className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-gray-50 text-gray-900"
                                  />
                                </div>
                              </div>

                              {lineItemFormData.line_type === 'part' && lineItemFormData.part_cost !== '' && (
                                <div className="flex items-center gap-2 px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg">
                                  <span className="text-sm font-medium text-amber-800">Part Cost:</span>
                                  <span className="text-sm font-semibold text-amber-900">${parseFloat(lineItemFormData.part_cost).toFixed(2)}</span>
                                  {parseFloat(lineItemFormData.unit_price) > 0 && parseFloat(lineItemFormData.part_cost) > 0 && (
                                    <span className="ml-auto text-xs text-amber-700">
                                      Margin: {(((parseFloat(lineItemFormData.unit_price) - parseFloat(lineItemFormData.part_cost)) / parseFloat(lineItemFormData.unit_price)) * 100).toFixed(1)}%
                                    </span>
                                  )}
                                </div>
                              )}

                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowLineItemForm(false);
                                    setActiveTaskIndex(null);
                                    setEditingLineItemIndex(null);
                                  }}
                                  className="px-3 py-1 text-sm text-gray-700 bg-gray-100 rounded hover:bg-gray-200"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={editingLineItemIndex !== null ? handleSaveEditLineItem : handleAddLineItem}
                                  className="px-3 py-1 text-sm text-white bg-blue-600 rounded hover:bg-blue-700"
                                >
                                  {editingLineItemIndex !== null ? 'Save Changes' : 'Add Line'}
                                </button>
                              </div>
                            </div>
                          )}

                          {task.lineItems.length === 0 && !showLineItemForm && (
                            <p className="text-sm text-gray-700 text-center py-4">No line items yet. Click "Add Line" to add one.</p>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {tasks.length === 0 && !showTaskForm && (
                <p className="text-sm text-gray-700 text-center py-4">No tasks yet. Click "Add Task" to get started.</p>
              )}

              {tasks.length > 0 && !showTaskForm && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowTaskForm(true);
                      setTaskFormPosition('bottom');
                      setEditingTaskIndex(null);
                      setTaskFormData({ task_name: '', task_overview: '' });
                    }}
                    className="text-sm text-blue-600 hover:text-blue-700 flex items-center gap-1"
                  >
                    <Plus className="w-4 h-4" />
                    Add Task
                  </button>
                </div>
              )}

              {showTaskForm && taskFormPosition === 'bottom' && (
                <div className="mt-3 p-4 bg-gray-50 rounded-lg space-y-3">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Task Name *</label>
                    <input
                      type="text"
                      required
                      value={taskFormData.task_name}
                      onChange={(e) => setTaskFormData({ ...taskFormData, task_name: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900"
                      placeholder="e.g., Engine Service, Hull Cleaning, etc."
                      autoFocus
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Vessel</label>
                    <select
                      value={taskFormData.vessel_id}
                      onChange={(e) => setTaskFormData({ ...taskFormData, vessel_id: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900"
                    >
                      <option value="">{formData.is_retail_customer ? 'Main vessel on this estimate' : 'Estimate vessel (default)'}</option>
                      {formData.is_retail_customer
                        ? customerVessels.map((vessel) => (
                            <option key={vessel.id} value={vessel.id}>
                              {vessel.vessel_name}{vessel.manufacturer || vessel.model ? ` (${[vessel.manufacturer, vessel.model].filter(Boolean).join(' ')})` : ''}
                            </option>
                          ))
                        : yachts.map((yacht) => (
                            <option key={yacht.id} value={yacht.id}>{yacht.name}</option>
                          ))}
                    </select>
                    <p className="text-xs text-gray-500 mt-1">Pick a different vessel to tag this task to it — useful when servicing multiple jet skis on one bill.</p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Task Overview</label>
                    <textarea
                      value={taskFormData.task_overview}
                      onChange={(e) => setTaskFormData({ ...taskFormData, task_overview: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900"
                      rows={3}
                      placeholder="Describe what this task involves..."
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowTaskForm(false);
                        setEditingTaskIndex(null);
                        setTaskFormData({ task_name: '', task_overview: '' });
                      }}
                      className="px-3 py-1 text-sm text-gray-700 bg-gray-100 rounded hover:bg-gray-200"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleAddTask}
                      className="px-3 py-1 text-sm text-white bg-blue-600 rounded hover:bg-blue-700"
                    >
                      Add Task
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Taxes & Surcharges Section */}
            {tasks.length > 0 && (
              <div className="border-t pt-1">
                <h4 className="text-xs font-semibold text-gray-900 mb-1">Taxes & Surcharges</h4>
                <div className="mb-1 p-1.5 bg-blue-50 border border-blue-200 rounded">
                  <p className="text-xs text-blue-800">
                    <strong>Note:</strong> Sales tax is only applied to line items marked as taxable.
                  </p>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-gray-700">Sales Tax Rate (%)</label>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max="100"
                          value={(parseFloat(formData.sales_tax_rate) * 100).toFixed(2)}
                          onChange={(e) => setFormData({ ...formData, sales_tax_rate: (parseFloat(e.target.value) / 100).toString() })}
                          className="w-16 px-1.5 py-0.5 text-right border border-gray-300 rounded text-xs text-gray-900"
                        />
                        <span className="text-xs text-gray-700">= ${calculateSalesTax().toFixed(2)}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          id="apply_shop_supplies"
                          checked={formData.apply_shop_supplies}
                          onChange={(e) => setFormData({ ...formData, apply_shop_supplies: e.target.checked })}
                          className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 w-3 h-3"
                        />
                        <label htmlFor="apply_shop_supplies" className="text-xs font-medium text-gray-700">Shop Supplies (%)</label>
                      </div>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max="100"
                          value={(parseFloat(formData.shop_supplies_rate) * 100).toFixed(2)}
                          onChange={(e) => setFormData({ ...formData, shop_supplies_rate: (parseFloat(e.target.value) / 100).toString() })}
                          disabled={!formData.apply_shop_supplies}
                          className="w-16 px-1.5 py-0.5 text-right border border-gray-300 rounded text-xs text-gray-900 disabled:bg-gray-100"
                        />
                        <span className="text-xs text-gray-700">= ${calculateShopSupplies().toFixed(2)}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-red-700">Discount (%)</label>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max="100"
                          placeholder="0.00"
                          value={formData.discount_percentage}
                          onChange={(e) => setFormData({ ...formData, discount_percentage: e.target.value })}
                          className="w-16 px-1.5 py-0.5 text-right border border-red-300 rounded text-xs text-red-700 bg-red-50 focus:border-red-500 focus:ring-1 focus:ring-red-500"
                        />
                        <span className="text-xs text-red-700">= -${calculateDiscount().toFixed(2)}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          id="apply_park_fees"
                          checked={formData.apply_park_fees}
                          onChange={(e) => setFormData({ ...formData, apply_park_fees: e.target.checked })}
                          className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 w-3 h-3"
                        />
                        <label htmlFor="apply_park_fees" className="text-xs font-medium text-gray-700">Park Fees (%)</label>
                      </div>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max="100"
                          value={(parseFloat(formData.park_fees_rate) * 100).toFixed(2)}
                          onChange={(e) => setFormData({ ...formData, park_fees_rate: (parseFloat(e.target.value) / 100).toString() })}
                          disabled={!formData.apply_park_fees}
                          className="w-16 px-1.5 py-0.5 text-right border border-gray-300 rounded text-xs text-gray-900 disabled:bg-gray-100"
                        />
                        <span className="text-xs text-gray-700">= ${calculateParkFees().toFixed(2)}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-gray-700">Surcharge (%)</label>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max="100"
                          value={(parseFloat(formData.surcharge_rate) * 100).toFixed(2)}
                          onChange={(e) => setFormData({ ...formData, surcharge_rate: (parseFloat(e.target.value) / 100).toString() })}
                          className="w-16 px-1.5 py-0.5 text-right border border-gray-300 rounded text-xs text-gray-900"
                        />
                        <span className="text-xs text-gray-700">= ${calculateSurcharge().toFixed(2)}</span>
                      </div>
                    </div>
                    {formData.surcharge_cap !== '' && (
                      <div className="flex items-center justify-between">
                        <label className="text-xs text-gray-500">Surcharge Cap</label>
                        <span className="text-xs text-gray-500">${parseFloat(formData.surcharge_cap).toFixed(2)} max</span>
                      </div>
                    )}
                  </div>

                  <div className="bg-gray-50 rounded p-2">
                    <h5 className="text-xs font-semibold text-gray-900 mb-1">Estimate Summary</h5>
                    <div className="space-y-0.5">
                      <div className="flex justify-between text-xs text-gray-900">
                        <span>Subtotal:</span>
                        <span className="font-medium">${calculateSubtotal().toFixed(2)}</span>
                      </div>
                      {calculateDiscount() > 0 && (
                        <div className="flex justify-between text-xs text-red-700 font-medium">
                          <span>Discount ({formData.discount_percentage}%):</span>
                          <span>-${calculateDiscount().toFixed(2)}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-xs text-gray-600">
                        <span>Sales Tax:</span>
                        <span>${calculateSalesTax().toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-xs text-gray-600">
                        <span>Shop Supplies:</span>
                        <span>${calculateShopSupplies().toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-xs text-gray-600">
                        <span>Park Fees:</span>
                        <span>${calculateParkFees().toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-xs text-gray-600">
                        <span>Surcharge:</span>
                        <span>${calculateSurcharge().toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-sm font-bold border-t pt-1 mt-1 text-gray-900">
                        <span>Total:</span>
                        <span>${calculateTotal().toFixed(2)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="bg-blue-50 border border-blue-200 rounded p-3 mt-2">
                    <h5 className="text-xs font-semibold text-blue-900 mb-2">Deposit Settings</h5>
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          id="deposit_required"
                          checked={formData.deposit_required}
                          onChange={(e) => setFormData({ ...formData, deposit_required: e.target.checked })}
                          className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                        />
                        <label htmlFor="deposit_required" className="text-xs font-medium text-gray-700">
                          Require Deposit to Start Work
                        </label>
                      </div>

                      {formData.deposit_required && (
                        <>
                          <div className="flex items-center gap-2 pl-6">
                            <label className="flex items-center gap-1">
                              <input
                                type="radio"
                                name="deposit_type"
                                value="percentage"
                                checked={formData.deposit_type === 'percentage'}
                                onChange={() => setFormData({ ...formData, deposit_type: 'percentage', deposit_amount: '' })}
                                className="text-blue-600 focus:ring-blue-500"
                              />
                              <span className="text-xs text-gray-700">Percentage</span>
                            </label>
                            <label className="flex items-center gap-1">
                              <input
                                type="radio"
                                name="deposit_type"
                                value="fixed"
                                checked={formData.deposit_type === 'fixed'}
                                onChange={() => setFormData({ ...formData, deposit_type: 'fixed', deposit_percentage: '' })}
                                className="text-blue-600 focus:ring-blue-500"
                              />
                              <span className="text-xs text-gray-700">Fixed Amount</span>
                            </label>
                          </div>

                          {formData.deposit_type === 'percentage' ? (
                            <div className="flex items-center gap-2 pl-6">
                              <label className="text-xs text-gray-700">Percentage:</label>
                              <input
                                type="number"
                                step="1"
                                min="0"
                                max="100"
                                value={formData.deposit_percentage}
                                onChange={(e) => setFormData({ ...formData, deposit_percentage: e.target.value })}
                                placeholder="50"
                                className="w-20 px-2 py-1 text-xs border border-gray-300 rounded"
                              />
                              <span className="text-xs text-gray-700">
                                % = ${formData.deposit_percentage ? ((calculateTotal() * parseFloat(formData.deposit_percentage)) / 100).toFixed(2) : '0.00'}
                              </span>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 pl-6">
                              <label className="text-xs text-gray-700">Amount:</label>
                              <span className="text-xs text-gray-700">$</span>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={formData.deposit_amount}
                                onChange={(e) => setFormData({ ...formData, deposit_amount: e.target.value })}
                                placeholder="0.00"
                                className="w-24 px-2 py-1 text-xs text-gray-900 border border-gray-300 rounded"
                              />
                            </div>
                          )}

                          <div className="text-xs text-gray-600 pl-6 italic">
                            Deposit will be collected when work order is created
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Internal Notes</label>
                <textarea
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900"
                  rows={2}
                  style={{ color: '#111827' }}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Customer Terms & Conditions
                  <span className="text-xs text-gray-700 ml-2">(Printed at bottom of estimate)</span>
                </label>
                <textarea
                  value={formData.customer_notes}
                  onChange={(e) => setFormData({ ...formData, customer_notes: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900 text-sm"
                  rows={6}
                  style={{ color: '#111827' }}
                />
              </div>
            </div>

            {editingId && (
              <div className="border border-gray-200 rounded-lg p-4 bg-gray-50">
                <div className="flex items-center gap-2 mb-3">
                  <Camera className="w-5 h-5 text-gray-700" />
                  <h3 className="text-sm font-semibold text-gray-900">Supporting Photos</h3>
                  <span className="text-xs text-gray-500">({estimatePhotos.length})</span>
                </div>
                <p className="text-xs text-gray-500 mb-3">Upload photos to document damage, parts needed, or work that supports the charges on this estimate.</p>

                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <input
                    ref={photoFileInputRef}
                    type="file"
                    accept="image/jpeg,image/jpg,image/png,image/gif,image/webp,image/heic,image/heif"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) handlePhotoUpload(f); }}
                    className="hidden"
                  />
                  <select
                    value={photoCategory}
                    onChange={(e) => setPhotoCategory(e.target.value as 'damage' | 'parts' | 'work_needed' | 'general')}
                    className="px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white text-gray-900"
                    style={{ color: '#111827' }}
                  >
                    <option value="general">General</option>
                    <option value="damage">Damage</option>
                    <option value="parts">Parts</option>
                    <option value="work_needed">Work Needed</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => photoFileInputRef.current?.click()}
                    disabled={photoUploading}
                    className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-sm font-medium"
                  >
                    {photoUploading ? <><Upload className="w-4 h-4 animate-pulse" /> Uploading...</> : <><Upload className="w-4 h-4" /> Add Photo</>}
                  </button>
                </div>

                {estimatePhotos.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {estimatePhotos.map((photo) => (
                      <div key={photo.id} className="border border-gray-200 rounded-lg overflow-hidden bg-white">
                        <div className="relative group">
                          <img src={photo.photo_url} alt={photo.caption || 'Estimate photo'} className="w-full h-32 object-cover" />
                          <button
                            type="button"
                            onClick={() => handlePhotoDelete(photo.id, photo.photo_url)}
                            className="absolute top-1 right-1 bg-red-600 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                            title="Delete photo"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="p-2 space-y-1.5">
                          <select
                            value={photo.category}
                            onChange={(e) => handlePhotoCategoryUpdate(photo.id, e.target.value)}
                            className="w-full px-1.5 py-1 text-xs border border-gray-300 rounded bg-white text-gray-900"
                            style={{ color: '#111827' }}
                          >
                            <option value="general">General</option>
                            <option value="damage">Damage</option>
                            <option value="parts">Parts</option>
                            <option value="work_needed">Work Needed</option>
                          </select>
                          <input
                            type="text"
                            value={photo.caption || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setEstimatePhotos(prev => prev.map(p => p.id === photo.id ? { ...p, caption: val } : p));
                            }}
                            onBlur={(e) => handlePhotoCaptionUpdate(photo.id, e.target.value)}
                            placeholder="Add caption..."
                            className="w-full px-1.5 py-1 text-xs border border-gray-300 rounded bg-white text-gray-900"
                            style={{ color: '#111827' }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-6 text-gray-400 text-sm border border-dashed border-gray-300 rounded-lg">
                    <ImageIcon className="w-8 h-8 mx-auto mb-2 opacity-50" />
                    No photos uploaded yet
                  </div>
                )}
              </div>
            )}

            {!editingId && (
              <div className="border border-gray-200 rounded-lg p-4 bg-gray-50">
                <div className="flex items-center gap-2 mb-1">
                  <Camera className="w-5 h-5 text-gray-400" />
                  <h3 className="text-sm font-semibold text-gray-500">Supporting Photos</h3>
                </div>
                <p className="text-xs text-gray-400">Save this estimate first, then you'll be able to upload photos that document damage, parts, or work needed.</p>
              </div>
            )}

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={handleCancel}
                className="px-4 py-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Check className="w-4 h-4" />
                {isSubmitting ? 'Saving...' : 'Save Estimate'}
              </button>
            </div>
          </form>
        </div>
      )}

      {!showForm && (
        <>
          {/* Tabs */}
          <div className="bg-white border border-gray-200 rounded-t-lg">
            <div className="flex border-b border-gray-200">
              <button
                onClick={() => {
                  setActiveTab('active');
                  loadData();
                }}
                className={`px-6 py-3 text-sm font-medium ${
                  activeTab === 'active'
                    ? 'text-blue-600 border-b-2 border-blue-600'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                Active Estimates
              </button>
              <button
                onClick={() => {
                  setActiveTab('archived');
                  loadArchivedEstimates();
                }}
                className={`px-6 py-3 text-sm font-medium ${
                  activeTab === 'archived'
                    ? 'text-blue-600 border-b-2 border-blue-600'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                <Archive className="w-4 h-4 inline mr-2" />
                Archived
              </button>
              <button
                onClick={() => setOffseasonFilter(prev => prev === 'hide_offseason' ? 'offseason_only' : prev === 'offseason_only' ? 'all' : 'hide_offseason')}
                className={`px-6 py-3 text-sm font-medium ml-auto ${
                  offseasonFilter !== 'all'
                    ? 'text-teal-600 border-b-2 border-teal-600'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {offseasonFilter === 'hide_offseason' ? 'Hide Off-Season' : offseasonFilter === 'offseason_only' ? 'Off-Season Only' : 'Show All'}
              </button>
            </div>
          </div>

          <div className="bg-white border-x border-b border-gray-200 rounded-b-lg overflow-hidden">
            <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-700 uppercase">Estimate #</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-700 uppercase">Work Title</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-700 uppercase">Customer</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-700 uppercase">Vessel</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-700 uppercase">Status</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-gray-700 uppercase">Total</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-gray-700 uppercase">Date</th>
                <th className="px-6 py-3 text-center text-xs font-medium text-gray-700 uppercase">Actions</th>
              </tr>
            </thead>
          <tbody className="divide-y divide-gray-200">
            {estimates.filter(e => {
              if (offseasonFilter === 'offseason_only') return e.is_offseason;
              if (offseasonFilter === 'hide_offseason') return !e.is_offseason;
              return true;
            }).map((estimate) => (
              <tr key={estimate.id} className="hover:bg-gray-50">
                <td className="px-6 py-4 whitespace-nowrap">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-gray-600" />
                    <span className="font-medium text-gray-900">{estimate.estimate_number}</span>
                  </div>
                </td>
                <td className="px-6 py-4">
                  <div className="text-sm font-medium text-gray-900">
                    {estimate.work_title || '—'}
                  </div>
                </td>
                <td className="px-6 py-4">
                  <div className="text-sm font-medium text-gray-900">
                    {estimate.customer_name || (() => {
                      if (estimate.yacht_id) {
                        const repairManager = managers.find(m => m.yacht_id === estimate.yacht_id);
                        return repairManager ? `${repairManager.first_name} ${repairManager.last_name}`.trim() : '—';
                      }
                      return '—';
                    })()}
                  </div>
                </td>
                <td className="px-6 py-4">
                  {estimate.is_retail_customer ? (
                    estimate.customer_vessels ? (
                      <div>
                        <div className="text-sm font-medium text-gray-900">{estimate.customer_vessels.vessel_name}</div>
                        {(estimate.customer_vessels.manufacturer || estimate.customer_vessels.model || estimate.customer_vessels.year) && (
                          <div className="text-xs text-gray-500">
                            {[estimate.customer_vessels.manufacturer, estimate.customer_vessels.model, estimate.customer_vessels.year].filter(Boolean).join(' ')}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="text-sm text-gray-400">—</span>
                    )
                  ) : (
                    <div>
                      <div className="text-sm font-medium text-gray-900">{estimate.yachts?.name || '—'}</div>
                      {(estimate.yachts?.manufacturer || estimate.yachts?.model || estimate.yachts?.year) && (
                        <div className="text-xs text-gray-500">
                          {[estimate.yachts?.manufacturer, estimate.yachts?.model, estimate.yachts?.year].filter(Boolean).join(' ')}
                        </div>
                      )}
                    </div>
                  )}
                </td>
                <td className="px-6 py-4">
                  <div className="flex flex-col gap-1">
                    <span className={`px-2 py-1 text-xs font-medium rounded-full w-fit ${getStatusColor(estimate.status)}`}>
                      {estimate.status}
                    </span>
                    {estimate.repair_requests && estimate.repair_requests.length > 0 && (
                      <span className="px-2 py-1 text-xs font-medium rounded-full w-fit bg-amber-100 text-amber-800">
                        sent to admin
                      </span>
                    )}
                    {estimate.is_offseason && (
                      <span className="px-2 py-1 text-xs font-medium rounded-full w-fit bg-teal-100 text-teal-800">
                        off-season
                      </span>
                    )}
                    {(estimate.repair_request_deposit_status === 'paid' || estimate.repair_requests?.some(r => r.deposit_payment_status === 'paid')) && (
                      <span className="px-2 py-1 text-xs font-medium rounded-full w-fit bg-green-100 text-green-800">
                        deposit paid
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-6 py-4 text-right text-sm font-medium text-gray-900">
                  ${estimate.total_amount.toFixed(2)}
                </td>
                <td className="px-6 py-4 text-right text-sm text-gray-700">
                  {new Date(estimate.created_at).toLocaleDateString('en-US', { timeZone: 'America/Phoenix' })}
                </td>
                <td className="px-6 py-4 text-center">
                  {activeTab === 'active' ? (
                    <div className="flex items-center justify-center gap-2">
                      <button
                        onClick={() => handleEditEstimate(estimate.id)}
                        className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm font-medium"
                      >
                        Open
                      </button>
                      {onCreateSalvageReport && (
                        <button
                          onClick={() => onCreateSalvageReport(estimate.id)}
                          className="px-3 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 text-xs font-medium"
                          title="Create Salvage Report"
                        >
                          Salvage
                        </button>
                      )}
                    </div>
                  ) : (
                    <button
                      onClick={() => handleRestoreEstimate(estimate.id)}
                      className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 text-sm font-medium flex items-center gap-2 mx-auto"
                    >
                      <RotateCcw className="w-4 h-4" />
                      Restore
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
          </div>
        </>
      )}

      {showApproveModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4 shadow-xl">
            <h3 className="text-lg font-semibold text-gray-900 mb-4">
              Approve Estimate
            </h3>
            <p className="text-gray-700 mb-6">
              Approve this estimate and convert it to a work order? This will adjust parts inventory.
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => {
                  setShowApproveModal(false);
                  setEstimateToApprove(null);
                }}
                className="px-4 py-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleApproveEstimate}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
              >
                Approve
              </button>
            </div>
          </div>
        </div>
      )}

      {showDenyModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4 shadow-xl">
            <h3 className="text-lg font-semibold text-gray-900 mb-4">
              Deny Estimate
            </h3>
            <p className="text-gray-700 mb-6">
              Deny this estimate? It will be marked as rejected and archived.
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => {
                  setShowDenyModal(false);
                  setEstimateToDeny(null);
                }}
                className="px-4 py-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleDenyEstimate}
                className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors"
              >
                Deny
              </button>
            </div>
          </div>
        </div>
      )}

      {showRestoreDraftModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4 shadow-xl">
            <h3 className="text-lg font-semibold text-gray-900 mb-4">
              Restore Draft
            </h3>
            <p className="text-gray-700 mb-6">
              You have an unsaved estimate draft. Would you like to restore it?
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={handleDeclineDraft}
                className="px-4 py-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors"
              >
                No
              </button>
              <button
                onClick={handleRestoreDraft}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
              >
                Yes, Restore
              </button>
            </div>
          </div>
        </div>
      )}

      {showCancelModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4 shadow-xl">
            <h3 className="text-lg font-semibold text-gray-900 mb-4">
              Cancel Estimate
            </h3>
            <p className="text-gray-700 mb-6">
              Are you sure you want to cancel? Your draft will be saved and you can restore it later.
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setShowCancelModal(false)}
                className="px-4 py-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors"
              >
                No, Keep Editing
              </button>
              <button
                onClick={handleConfirmCancel}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
              >
                Yes, Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {showPrintModal && editingId && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-sm w-full mx-4 shadow-xl">
            <h3 className="text-lg font-semibold text-gray-900 mb-4 flex items-center gap-2">
              <Printer className="w-5 h-5 text-gray-600" />
              Print Options
            </h3>
            <div className="mb-6">
              <label className="flex items-center gap-3 cursor-pointer select-none">
                <div
                  onClick={() => setPrintWithPartNumbers(v => !v)}
                  className={`relative inline-flex items-center w-11 h-6 rounded-full transition-colors ${printWithPartNumbers ? 'bg-blue-600' : 'bg-gray-300'}`}
                >
                  <span className={`inline-block w-4 h-4 bg-white rounded-full shadow transition-transform ${printWithPartNumbers ? 'translate-x-6' : 'translate-x-1'}`} />
                </div>
                <span className="text-sm font-medium text-gray-700">Include part numbers</span>
              </label>
              <p className="text-xs text-gray-500 mt-1 ml-14">
                {printWithPartNumbers ? 'Part numbers will be shown in the description' : 'Only part names will be shown'}
              </p>
            </div>
            <div className="flex gap-3 justify-end">
              <button
                type="button"
                onClick={() => setShowPrintModal(false)}
                className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handlePrintEstimate(editingId, printWithPartNumbers)}
                className="px-4 py-2 text-sm font-medium text-white bg-gray-600 rounded-lg hover:bg-gray-700 flex items-center gap-2"
              >
                <Printer className="w-4 h-4" />
                Print
              </button>
            </div>
          </div>
        </div>
      )}

      {showArchiveModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4 shadow-xl">
            <h3 className="text-lg font-semibold text-gray-900 mb-4">
              Archive Estimate
            </h3>
            <p className="text-gray-700 mb-6">
              Archive this estimate? You can restore it later from the Archived tab if needed.
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => {
                  setShowArchiveModal(false);
                  setEstimateToArchive(null);
                }}
                className="px-4 py-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmArchive}
                className="px-4 py-2 bg-orange-600 text-white rounded-lg hover:bg-orange-700 transition-colors"
              >
                Archive
              </button>
            </div>
          </div>
        </div>
      )}

      {showPackageModal && ReactDOM.createPortal(
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[9999]">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full">
            <div className="flex items-center justify-between p-6 border-b border-gray-200">
              <div className="flex items-center gap-2">
                <Package className="w-6 h-6 text-green-600" />
                <h3 className="text-xl font-bold text-gray-900">Add Package</h3>
              </div>
              <button
                onClick={() => {
                  setShowPackageModal(false);
                  setSelectedPackageId('');
                  setActiveTaskIndex(null);
                }}
                className="text-gray-600 hover:text-gray-600"
              >
                <X className="w-6 h-6" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Select Package
                </label>
                <select
                  value={selectedPackageId}
                  onChange={(e) => setSelectedPackageId(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 text-gray-900 bg-white"
                  required
                >
                  <option value="">Choose a package...</option>
                  {packages.map((pkg) => (
                    <option key={pkg.id} value={pkg.id}>
                      {pkg.name}
                    </option>
                  ))}
                </select>
                {selectedPackageId && packages.find(p => p.id === selectedPackageId)?.description && (
                  <p className="mt-2 text-sm text-gray-600">
                    {packages.find(p => p.id === selectedPackageId)?.description}
                  </p>
                )}
              </div>
            </div>
            <div className="flex gap-3 p-6 border-t border-gray-200">
              <button
                type="button"
                onClick={() => {
                  setShowPackageModal(false);
                  setSelectedPackageId('');
                  setActiveTaskIndex(null);
                }}
                className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddPackage}
                disabled={!selectedPackageId}
                className="flex-1 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Add Package
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {showSalvagePackageModal && ReactDOM.createPortal(
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[9999]">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full">
            <div className="flex items-center justify-between p-6 border-b border-gray-200">
              <div className="flex items-center gap-2">
                <Package className="w-6 h-6 text-orange-600" />
                <h3 className="text-xl font-bold text-gray-900">Add Salvage Package</h3>
              </div>
              <button
                onClick={() => {
                  setShowSalvagePackageModal(false);
                  setSelectedSalvagePackageId('');
                  setActiveTaskIndex(null);
                }}
                className="text-gray-600 hover:text-gray-600"
              >
                <X className="w-6 h-6" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Select Salvage Package
                </label>
                <select
                  value={selectedSalvagePackageId}
                  onChange={(e) => setSelectedSalvagePackageId(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 text-gray-900 bg-white"
                  required
                >
                  <option value="">Choose a salvage package...</option>
                  {salvagePackages.map((pkg) => (
                    <option key={pkg.id} value={pkg.id}>
                      {pkg.name}
                    </option>
                  ))}
                </select>
                {salvagePackages.length === 0 && (
                  <p className="mt-2 text-sm text-orange-600">
                    No salvage packages have been created yet. Create one from the Salvage Asset Manager first, then it will appear here.
                  </p>
                )}
                {selectedSalvagePackageId && salvagePackages.find(p => p.id === selectedSalvagePackageId)?.description && (
                  <p className="mt-2 text-sm text-gray-600">
                    {salvagePackages.find(p => p.id === selectedSalvagePackageId)?.description}
                  </p>
                )}
              </div>
            </div>
            <div className="flex gap-3 p-6 border-t border-gray-200">
              <button
                type="button"
                onClick={() => {
                  setShowSalvagePackageModal(false);
                  setSelectedSalvagePackageId('');
                  setActiveTaskIndex(null);
                }}
                className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddSalvagePackage}
                disabled={!selectedSalvagePackageId}
                className="flex-1 px-4 py-2 bg-orange-600 text-white rounded-lg hover:bg-orange-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Add Salvage Package
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {showSalvageAssetModal && ReactDOM.createPortal(
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[9999]">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full">
            <div className="flex items-center justify-between p-6 border-b border-gray-200">
              <div className="flex items-center gap-2">
                <Package className="w-6 h-6 text-teal-600" />
                <h3 className="text-xl font-bold text-gray-900">Add Salvage Asset</h3>
              </div>
              <button
                onClick={() => {
                  setShowSalvageAssetModal(false);
                  setSelectedSalvageAssetId('');
                  setSalvageAssetQty('1');
                  setActiveTaskIndex(null);
                }}
                className="text-gray-600 hover:text-gray-600"
              >
                <X className="w-6 h-6" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Select Salvage Asset
                </label>
                <select
                  value={selectedSalvageAssetId}
                  onChange={(e) => setSelectedSalvageAssetId(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 text-gray-900 bg-white"
                  required
                >
                  <option value="">Choose a salvage asset...</option>
                  {salvageAssets.map((asset) => (
                    <option key={asset.id} value={asset.id}>
                      {asset.name} ({asset.category || 'Uncategorized'}) - ${parseFloat(asset.unit_cost).toFixed(2)}
                    </option>
                  ))}
                </select>
              </div>
              {selectedSalvageAssetId && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Quantity
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={salvageAssetQty}
                    onChange={(e) => setSalvageAssetQty(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 text-gray-900 bg-white"
                  />
                </div>
              )}
            </div>
            <div className="flex gap-3 p-6 border-t border-gray-200">
              <button
                type="button"
                onClick={() => {
                  setShowSalvageAssetModal(false);
                  setSelectedSalvageAssetId('');
                  setSalvageAssetQty('1');
                  setActiveTaskIndex(null);
                }}
                className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddSalvageAsset}
                disabled={!selectedSalvageAssetId}
                className="flex-1 px-4 py-2 bg-teal-600 text-white rounded-lg hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Add Salvage Asset
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {showServicePartsModal && servicePartsTarget && ReactDOM.createPortal(
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[9999]">
          <div className="bg-white rounded-lg shadow-xl max-w-lg w-full max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between p-6 border-b border-gray-200">
              <div className="flex items-center gap-2">
                <ClipboardList className="w-6 h-6 text-blue-600" />
                <h3 className="text-xl font-bold text-gray-900">
                  Service Parts - {servicePartsTarget.label}
                </h3>
              </div>
              <button
                onClick={() => {
                  setShowServicePartsModal(false);
                  setServicePartsTarget(null);
                  setServicePartsSelections({});
                  setServicePartsQuickMode(false);
                }}
                className="text-gray-600 hover:text-gray-600"
              >
                <X className="w-6 h-6" />
              </button>
            </div>
            <div className="p-6 space-y-3">
              <p className="text-sm text-gray-600">
                Check the parts you want to include. Each part number variant is listed separately.
              </p>
              {servicePartsTarget.parts.map((part) => {
                const checked = servicePartsSelections[part.key] !== false;
                return (
                  <div key={part.key} className="flex items-center gap-3 p-2.5 border border-gray-200 rounded-lg bg-gray-50">
                    <label className="flex items-center gap-2 flex-1">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => setServicePartsSelections(prev => ({
                          ...prev,
                          [part.key]: e.target.checked
                        }))}
                        className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                      />
                      <span className="text-sm font-medium text-gray-800">{part.label}</span>
                    </label>
                    <span className="text-sm text-gray-600 font-mono">{part.partNumber}</span>
                  </div>
                );
              })}
              {!servicePartsQuickMode && tasks.length > 0 && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Add to which task?</label>
                  <select
                    id="service-parts-task-select"
                    defaultValue={tasks.length - 1}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-gray-900"
                  >
                    {tasks.map((task, idx) => (
                      <option key={idx} value={idx}>
                        {task.task_name} ({task.lineItems.length} items)
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <div className="flex gap-3 p-6 border-t border-gray-200">
              <button
                type="button"
                onClick={() => {
                  setShowServicePartsModal(false);
                  setServicePartsTarget(null);
                  setServicePartsSelections({});
                  setServicePartsQuickMode(false);
                }}
                className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50"
              >
                Cancel
              </button>
              {servicePartsQuickMode ? (
                <button
                  type="button"
                  onClick={handleConfirmQuickFullService}
                  className="flex-1 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
                >
                  Create Service Task
                </button>
              ) : (
                <button
                  type="button"
                  disabled={tasks.length === 0}
                  onClick={() => {
                    const selectEl = document.getElementById('service-parts-task-select') as HTMLSelectElement | null;
                    const taskIdx = selectEl ? parseInt(selectEl.value) : 0;
                    handleAddServicePartsToTask(taskIdx);
                  }}
                  className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {tasks.length === 0 ? 'Add a task first' : 'Add Selected Parts'}
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
