import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/api/supabaseClient';
import { base44 } from '@/api/base44Client';
import { productService } from '@/services/productService';
import { useAuth } from '@/lib/AuthContext';
import { actingUserName } from '@/lib/permissions';
import { matchParsedQrToProduct, parseQRPayload } from '@/lib/qrParser';
import { verifyQrAgainstDatasheet, type QrDatasheetVerification } from '@/lib/positiveReleaseCheck';
import {
  activeNames,
  canEditFixedDatasheet,
  cleanBarcode,
  loadProductSettings,
  productDisplayName,
  productStatus,
} from '@/lib/productMaster';
import { loadMachines, loadPackagingItems } from '@/lib/planning';
import ProductDatasheetDialog from '@/components/productmaster/ProductDatasheetDialog';
import { formatQtyBreakdown } from '@/lib/pickStock';
import { useHardwareScanner } from '@/hooks/useHardwareScanner';
import { playScanBeep } from '@/lib/scanFeedback';
import { exportToXlsx } from '@/lib/excelUtils';
import { CameraQRScanner } from '@/components/warehouse/QRScanner';
import {
  DEFAULT_POSITIVE_RELEASES,
  loadQaSection,
  saveQaSection,
} from '@/lib/qaHaccpStore';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { TableScrollBox } from '@/components/ui/TableScrollBox';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { toast } from 'sonner';
import {
  CheckCircle2,
  AlertTriangle,
  Download,
  Pencil,
  Trash2,
  ShieldCheck,
  ShieldAlert,
  Lock,
  Info,
  Plus,
} from 'lucide-react';
import { loadBatchOptions } from '@/lib/masterOptions';
import { fmtDay } from '@/lib/labels';
import { eventStamp, todayStr } from '@/lib/warehouse';
import { createCapaDraft } from '@/lib/capaDraft';

interface PositiveReleaseRecord {
  id: string;
  item_code: string;
  item_name: string;
  display_name?: string;
  batch_number: string;
  production_date: string;
  expiry_date: string;
  barcode: string;
  sku_barcode?: string;
  carton_barcode?: string;
  datasheet_check_status?: 'Matched' | 'Mismatch' | 'Manual';
  datasheet_mismatches?: string[];
  all_parameters_in_control: boolean;
  remarks: string;
  carton: number;
  pcs_per_carton: number;
  loose_pcs: number;
  quantity: number;
  status: 'Released' | 'Not In Control';
  released_by: string;
  released_at: string;
}

const EMPTY_SCAN_FORM = {
  item_code: '',
  item_name: '',
  batch_number: '',
  production_date: '',
  expiry_date: '',
  barcode: '',
  all_parameters_in_control: 'yes' as 'yes' | 'no',
  remarks: '',
  carton: '',
  pcs_per_carton: '24',
  loose_pcs: '',
};

export default function ProductPositiveRelease() {
  const { user } = useAuth();
  const canEditDatasheet = canEditFixedDatasheet(user);
  const [activeTab, setActiveTab] = useState<'scan' | 'datasheet'>('scan');
  const [releases, setReleases] = useState<PositiveReleaseRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // Fixed datasheet filters & edit dialog (restricted to authorized QAQC emails)
  const [dsSearch, setDsSearch] = useState('');
  const [dsBrand, setDsBrand] = useState('all');
  const [dsDialog, setDsDialog] = useState<{ open: boolean; product: any | null }>({
    open: false,
    product: null,
  });
  const [dsMeta, setDsMeta] = useState<{
    machines: any[];
    packagingItems: any[];
    brands: string[];
    customers: string[];
  }>({
    machines: [],
    packagingItems: [],
    brands: [],
    customers: [],
  });

  const [qrInput, setQrInput] = useState('');
  const [decodedSummary, setDecodedSummary] = useState<any | null>(null);
  const [verification, setVerification] = useState<QrDatasheetVerification | null>(null);
  const [scanForm, setScanForm] = useState(EMPTY_SCAN_FORM);

  const [editTarget, setEditTarget] = useState<PositiveReleaseRecord | null>(null);
  const [editForm, setEditForm] = useState({
    carton: '',
    loose_pcs: '',
    all_parameters_in_control: 'yes' as 'yes' | 'no',
    remarks: '',
  });

  const [opts, setOpts] = useState<{ products: any[]; batches: any[]; batchRecords: any[] }>({
    products: [],
    batches: [],
    batchRecords: [],
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [relData, products, bats, batchRecList, machineRows, itemRows, settingsDoc] = await Promise.all([
        loadQaSection('positive_releases', DEFAULT_POSITIVE_RELEASES, { throwOnError: true }),
        productService.getActiveProducts(),
        loadBatchOptions(),
        base44.entities.BatchRecord.list({ sort: '-created_at', limit: 2000, throwOnError: true }),
        canEditDatasheet ? loadMachines() : Promise.resolve([]),
        canEditDatasheet ? loadPackagingItems() : Promise.resolve([]),
        canEditDatasheet
          ? loadProductSettings()
          : Promise.resolve({ brands: [], channels: [] }),
      ]);
      setReleases(Array.isArray(relData) ? relData : []);
      const activeProducts = Array.isArray(products)
        ? products.filter((p) => p.active !== false && p.status !== 'Inactive' && !p.hidden)
        : [];
      setOpts({
        products: activeProducts,
        batches: bats,
        batchRecords: Array.isArray(batchRecList) ? batchRecList : [],
      });
      if (canEditDatasheet) {
        setDsMeta({
          machines: Array.isArray(machineRows) ? machineRows : [],
          packagingItems: Array.isArray(itemRows) ? itemRows : [],
          brands: activeNames(settingsDoc?.brands),
          customers: activeNames(settingsDoc?.channels),
        });
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load positive release data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = base44.entities.FormConfig.subscribe((payload) => {
      const changedKey = payload?.new?.key || payload?.old?.key;
      if (changedKey && changedKey !== 'wmg_qa_haccp_positive_releases') return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        loadQaSection('positive_releases', DEFAULT_POSITIVE_RELEASES, { throwOnError: true })
          .then((relData) => {
            if (Array.isArray(relData)) setReleases(relData);
          })
          .catch((err) => {
            console.warn('[ProductPositiveRelease] Realtime reload failed:', err?.message || err);
          });
      }, 300);
    }, 0);
    return () => {
      if (timer) clearTimeout(timer);
      unsub?.();
    };
  }, [canEditDatasheet]);

  const persistReleases = async (next: PositiveReleaseRecord[]) => {
    const prev = releases;
    setReleases(next);
    try {
      await saveQaSection('positive_releases', next);
      return true;
    } catch (err: any) {
      setReleases(prev);
      toast.error(err?.message || 'Failed to sync positive release records.');
      return false;
    }
  };

  const handleQrDecode = (raw: string) => {
    const res = parseQRPayload(raw);
    if (res.ok === false) {
      playScanBeep(false);
      toast.error(res.error);
      return;
    }

    const matchedBatch = res.data.batch_number
      ? opts.batchRecords.find(
          (b) => String(b.batch_number || '').trim().toUpperCase() === res.data.batch_number.toUpperCase()
        )
      : null;

    const check = verifyQrAgainstDatasheet(res.data, opts.products, matchedBatch);
    setVerification(check);

    const matchedProd = check.datasheetProduct || matchParsedQrToProduct(res.data, opts.products);
    const isMatch = check.status === 'Matched';
    playScanBeep(isMatch);

    const resolvedCode =
      matchedProd?.product_code ||
      matchedBatch?.product_code ||
      res.data.item_code ||
      '';
    const resolvedName =
      matchedProd?.product_name ||
      matchedBatch?.product_name ||
      res.data.item_name ||
      '';
    const resolvedDisplayName = matchedProd ? productDisplayName(matchedProd) : resolvedName;
    const resolvedPcsPerCarton =
      Number(matchedProd?.carton_size) ||
      Number(matchedBatch?.pcs_per_carton) ||
      24;
    const resolvedProdDate =
      res.data.manufacturing_date ||
      (matchedBatch?.production_date ? String(matchedBatch.production_date).slice(0, 10) : '');
    const resolvedExpDate =
      res.data.expiry_date ||
      (matchedBatch?.expiry_date ? String(matchedBatch.expiry_date).slice(0, 10) : '');
    const resolvedBarcode =
      res.data.gtin || matchedProd?.carton_barcode || matchedProd?.barcode || matchedBatch?.carton_barcode || '';

    setDecodedSummary({
      batch_number: res.data.batch_number,
      barcode: resolvedBarcode,
      sku_barcode: matchedProd ? cleanBarcode(matchedProd.barcode) : '',
      carton_barcode: matchedProd ? cleanBarcode(matchedProd.carton_barcode) : '',
      production_date: resolvedProdDate,
      expiry_date: resolvedExpDate,
      product_name: resolvedName,
      display_name: resolvedDisplayName,
      item_code: resolvedCode,
    });

    setScanForm({
      ...EMPTY_SCAN_FORM,
      item_code: resolvedCode,
      item_name: resolvedName,
      batch_number: res.data.batch_number || '',
      production_date: resolvedProdDate,
      expiry_date: resolvedExpDate,
      barcode: resolvedBarcode,
      pcs_per_carton: String(resolvedPcsPerCarton),
      carton: matchedBatch?.quantity_cartons ? String(matchedBatch.quantity_cartons) : '',
      all_parameters_in_control: isMatch ? 'yes' : 'no',
      remarks: !isMatch ? check.mismatches.join(' | ') : '',
    });

    if (isMatch) {
      toast.success(`QR verified against Fixed Datasheet: ${resolvedDisplayName || resolvedCode}`);
    } else {
      toast.error(`QR mismatch against Fixed Datasheet: ${check.mismatches[0] || 'Check details below'}`);
    }
  };

  useHardwareScanner((val) => {
    if (activeTab !== 'scan') return;
    setQrInput(val);
    handleQrDecode(val);
  }, true);

  const inControl = scanForm.all_parameters_in_control === 'yes';

  const handleConfirmRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!scanForm.item_code || !scanForm.batch_number || !scanForm.expiry_date) {
      return toast.error('Item code, batch number, and expiry date are required.');
    }
    if (!inControl && !scanForm.remarks.trim()) {
      return toast.error('Please add a remark when parameters are not in control.');
    }
    const cartonNum = Number(scanForm.carton) || 0;
    const pcsPerCartonNum = Number(scanForm.pcs_per_carton) || 24;
    const loosePcsNum = Number(scanForm.loose_pcs) || 0;
    const totalQty = cartonNum * pcsPerCartonNum + loosePcsNum;
    if (totalQty <= 0) {
      return toast.error('Enter cartons or loose pcs.');
    }

    setSaving(true);
    try {
      const dsProd =
        verification?.datasheetProduct ||
        opts.products.find(
          (p) => String(p.product_code || '').trim().toUpperCase() === scanForm.item_code.trim().toUpperCase()
        ) ||
        null;

      const nowIso = new Date().toISOString();
      const record: PositiveReleaseRecord = {
        id: `pr-${Date.now()}`,
        item_code: scanForm.item_code.trim(),
        item_name: scanForm.item_name.trim(),
        display_name: dsProd ? productDisplayName(dsProd) : scanForm.item_name.trim(),
        batch_number: scanForm.batch_number.trim().toUpperCase(),
        production_date: scanForm.production_date || '',
        expiry_date: scanForm.expiry_date,
        barcode: scanForm.barcode || '',
        sku_barcode: dsProd ? cleanBarcode(dsProd.barcode) : '',
        carton_barcode: dsProd ? cleanBarcode(dsProd.carton_barcode) : '',
        datasheet_check_status: verification ? verification.status : 'Manual',
        datasheet_mismatches: verification?.mismatches || [],
        all_parameters_in_control: inControl,
        remarks: scanForm.remarks.trim(),
        carton: cartonNum,
        pcs_per_carton: pcsPerCartonNum,
        loose_pcs: loosePcsNum,
        quantity: totalQty,
        status: inControl ? 'Released' : 'Not In Control',
        released_by: actingUserName(user) || user?.name || user?.email || 'QA/QC',
        released_at: nowIso,
      };

      const ok = await persistReleases([record, ...releases]);
      if (!ok) return;

      try {
        await base44.entities.AuditLog.create({
          event_time: nowIso,
          event_stamp: eventStamp(),
          user_name: record.released_by,
          module: 'Product Positive Release',
          action: inControl ? 'Released' : 'Flagged (Not In Control)',
          record_id: record.id,
          details: `${record.display_name || record.item_name || record.item_code} · Batch ${record.batch_number} · QR Check: ${record.datasheet_check_status} · ${formatQtyBreakdown(totalQty, pcsPerCartonNum)}${record.remarks ? ` · Remarks: ${record.remarks}` : ''}`,
          old_value: '',
          new_value: record.status,
        });
      } catch {
        // Non-blocking audit log
      }

      toast.success(
        inControl
          ? `Confirmed positive release: ${formatQtyBreakdown(totalQty, pcsPerCartonNum)}`
          : `Recorded with deviation (Not In Control): ${formatQtyBreakdown(totalQty, pcsPerCartonNum)}`
      );
      setQrInput('');
      setDecodedSummary(null);
      setVerification(null);
      setScanForm(EMPTY_SCAN_FORM);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to confirm positive release.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editTarget || saving) return;
    const editInControl = editForm.all_parameters_in_control === 'yes';
    if (!editInControl && !editForm.remarks.trim()) {
      return toast.error('Remark is required when parameters are not in control.');
    }
    const pcsPerCtn = Number(editTarget.pcs_per_carton) || 24;
    const nextCtn = Number(editForm.carton) || 0;
    const nextLoose = Number(editForm.loose_pcs) || 0;
    const nextQty = nextCtn * pcsPerCtn + nextLoose;
    if (nextQty <= 0) {
      return toast.error('Enter cartons or loose pcs.');
    }

    setSaving(true);
    try {
      const updated = releases.map((r) =>
        r.id === editTarget.id
          ? {
              ...r,
              carton: nextCtn,
              loose_pcs: nextLoose,
              quantity: nextQty,
              all_parameters_in_control: editInControl,
              status: (editInControl ? 'Released' : 'Not In Control') as 'Released' | 'Not In Control',
              remarks: editForm.remarks.trim(),
            }
          : r
      );
      const ok = await persistReleases(updated);
      if (!ok) return;
      toast.success(`Updated ${editTarget.batch_number}`);
      setEditTarget(null);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: PositiveReleaseRecord) => {
    if (!window.confirm(`Delete positive release record "${item.item_name || item.item_code}" (${item.batch_number})?`)) {
      return;
    }
    const ok = await persistReleases(releases.filter((r) => r.id !== item.id));
    if (ok) toast.success('Record deleted.');
  };

  const handlePlaceHold = async (item: PositiveReleaseRecord) => {
    try {
      const existing = await base44.entities.ProductHold.filter(
        { batch_number: item.batch_number, deleted: { $ne: true } },
        { limit: 5, throwOnError: true }
      );
      const active = (existing?.items || []).find(
        (h: any) => !['Released', 'Completed', 'Verified'].includes(h.status)
      );
      if (active) {
        toast.info(`Batch ${item.batch_number} already has an active QA Product Hold.`);
        return;
      }
      const actor = actingUserName(user) || user?.name || user?.email || 'QA/QC';
      const hold = await base44.entities.ProductHold.create({
        shift_date: todayStr(),
        product_code: item.item_code,
        product_name: item.display_name || item.item_name,
        batch_number: item.batch_number,
        hold_qty: item.quantity,
        hold_reason: item.remarks || 'Parameters not in control during Positive Release',
        held_by: actor,
        owner: actor,
        status: 'Open',
      });
      const capa = await createCapaDraft(user, {
        title: `Product Hold: ${item.display_name || item.item_name} (${item.batch_number})`,
        source_module: 'Product Hold',
        production_line: '',
        shift_date: todayStr(),
        description: item.remarks || 'Flagged Not In Control in Product Positive Release',
        source_record_id: hold?.id,
      });
      if (capa) {
        toast.success(`Product Hold placed for batch ${item.batch_number} and CAPA draft raised.`);
      } else {
        toast.warning(`Product Hold placed for batch ${item.batch_number}, but automatic CAPA draft creation failed.`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to place Product Hold.');
    }
  };

  const filteredReleases = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return releases;
    return releases.filter((r) =>
      [r.display_name, r.item_name, r.item_code, r.batch_number, r.remarks, r.released_by, r.status, r.datasheet_check_status]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [releases, searchTerm]);

  const dsBrands = useMemo(
    () => [...new Set(opts.products.map((p) => p.brand).filter(Boolean))].sort(),
    [opts.products]
  );

  const filteredDatasheet = useMemo(() => {
    const q = dsSearch.trim().toLowerCase();
    return opts.products.filter((p) => {
      if (dsBrand !== 'all' && (p.brand || '') !== dsBrand) return false;
      if (!q) return true;
      return [
        p.brand,
        p.product_code,
        productDisplayName(p),
        p.product_name,
        p.batch_prefix,
        p.barcode,
        p.carton_barcode,
        p.customer,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [opts.products, dsSearch, dsBrand]);

  const previewTotalQty =
    (Number(scanForm.carton) || 0) * (Number(scanForm.pcs_per_carton) || 24) + (Number(scanForm.loose_pcs) || 0);

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 w-full space-y-4 sm:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <h2 className="text-[#0F294A] text-lg sm:text-xl font-semibold">Product Positive Release</h2>
        <Button
          variant="outline"
          className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-white border-[#E2E8F0] text-[#0F294A]"
          onClick={async () => {
            try {
              if (activeTab === 'datasheet') {
                await exportToXlsx(
                  `fixed_product_datasheet_${todayStr()}.xlsx`,
                  'Fixed Datasheet',
                  filteredDatasheet.map((p) => ({
                    Brand: p.brand || '',
                    Item_Code: p.product_code || '',
                    Product_Name: productDisplayName(p),
                    Carton_Description: p.product_name || '',
                    Batch_Code: p.batch_prefix || '',
                    Batch_Output_kg: p.batch_output_kg || '',
                    Pcs_Per_Carton: p.carton_size || '',
                    Unit_Net_Weight_kg: p.net_weight_kg || '',
                    Net_Filling_kg: p.net_filling_kg || '',
                    Cartons_Per_Batch: p.cartons_per_batch || '',
                    Shelf_Life_Months: p.shelf_life_months || '',
                    SKU_Barcode: cleanBarcode(p.barcode),
                    Carton_Barcode: cleanBarcode(p.carton_barcode),
                    Customer: p.customer || '',
                    Status: productStatus(p),
                  }))
                );
              } else {
                await exportToXlsx(
                  `product_positive_release_${todayStr()}.xlsx`,
                  'Positive Release',
                  filteredReleases.map((r) => ({
                    Product_Name: r.display_name || r.item_name,
                    Carton_Description: r.item_name,
                    Item_Code: r.item_code,
                    Batch_Number: r.batch_number,
                    Production_Date: r.production_date,
                    Expiry_Date: r.expiry_date,
                    Scanned_Barcode: r.barcode,
                    SKU_Barcode: r.sku_barcode || '',
                    Carton_Barcode: r.carton_barcode || '',
                    Datasheet_QR_Check: r.datasheet_check_status || 'Manual',
                    Mismatches: (r.datasheet_mismatches || []).join('; '),
                    Parameters_In_Control: r.all_parameters_in_control ? 'Yes' : 'No',
                    Status: r.status,
                    Remarks: r.remarks,
                    Cartons: r.carton,
                    Pcs_Per_Carton: r.pcs_per_carton,
                    Loose_Pcs: r.loose_pcs,
                    Total_Pcs: r.quantity,
                    Released_By: r.released_by,
                    Released_At: r.released_at,
                  }))
                );
              }
            } catch (err: any) {
              toast.error(err?.message || 'Failed to export spreadsheet.');
            }
          }}
        >
          <Download className="w-4 h-4 mr-1.5" /> Export {activeTab === 'datasheet' ? 'Datasheet' : 'Records'}
        </Button>
      </div>

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'scan' | 'datasheet')}>
        <TabsList>
          <TabsTrigger value="scan">Scan &amp; Release ({releases.length})</TabsTrigger>
          <TabsTrigger value="datasheet" className="gap-1.5">
            <Lock className="w-3.5 h-3.5" /> Fixed Datasheet ({opts.products.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="scan" className="space-y-4 mt-3">
          {/* Step 1-4: Scan QR & Confirm Positive Release */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Scan Carton QR &amp; Verify</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <CameraQRScanner
                onDecode={(decoded) => {
                  setQrInput(decoded);
                  handleQrDecode(decoded);
                }}
              />
              <div className="flex flex-col sm:flex-row gap-2.5">
                <Input
                  placeholder="Paste or scan QR payload"
                  value={qrInput}
                  onChange={(e) => setQrInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleQrDecode(qrInput);
                    }
                  }}
                  className="font-mono text-xs min-h-[44px] sm:min-h-[40px]"
                />
                <Button type="button" variant="secondary" onClick={() => handleQrDecode(qrInput)} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] shrink-0">
                  Decode &amp; Verify
                </Button>
              </div>

              {/* Automatic QR vs Fixed Datasheet Verification Panel */}
              {verification && (
                <div
                  className={`rounded-xl border p-3.5 space-y-3 ${
                    verification.status === 'Matched'
                      ? 'border-emerald-300 bg-emerald-50/70'
                      : 'border-rose-300 bg-rose-50/80'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {verification.status === 'Matched' ? (
                        <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0" />
                      ) : (
                        <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />
                      )}
                      <div>
                        <p
                          className={`text-sm font-semibold ${
                            verification.status === 'Matched' ? 'text-emerald-800' : 'text-rose-700'
                          }`}
                        >
                          {verification.status === 'Matched'
                            ? 'QR Verified — Matches Datasheet'
                            : 'QR Mismatch — Check Datasheet'}
                        </p>
                        <p className="text-xs text-slate-600">
                          {verification.productFound
                            ? `${verification.datasheetProduct.product_code} · ${productDisplayName(verification.datasheetProduct)}`
                            : 'No matching item in Fixed Datasheet'}
                        </p>
                      </div>
                    </div>
                    <Badge
                      className={
                        verification.status === 'Matched'
                          ? 'bg-emerald-600 text-white hover:bg-emerald-600'
                          : 'bg-rose-600 text-white hover:bg-rose-600'
                      }
                    >
                      {verification.status === 'Matched' ? 'VERIFIED' : `${verification.mismatches.length} MISMATCH(ES)`}
                    </Badge>
                  </div>

                  {/* Field-by-field comparison */}
                  <div className="rounded-lg border border-white/80 bg-white overflow-x-auto">
                    <table className="w-full min-w-[520px] text-xs">
                      <thead className="bg-slate-50 border-b text-[10px] uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="text-left px-3 py-1.5 font-semibold">Field</th>
                          <th className="text-left px-3 py-1.5 font-semibold">Scanned QR</th>
                          <th className="text-left px-3 py-1.5 font-semibold">Fixed Datasheet</th>
                          <th className="text-left px-3 py-1.5 font-semibold">Result</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {verification.checks.map((c) => (
                          <tr key={c.field}>
                            <td className="px-3 py-1.5 font-medium text-[#0F294A] whitespace-nowrap">{c.field}</td>
                            <td className="px-3 py-1.5 font-mono text-slate-700">{c.qrValue || '—'}</td>
                            <td className="px-3 py-1.5 font-mono text-slate-700">{c.datasheetValue || '—'}</td>
                            <td className="px-3 py-1.5 whitespace-nowrap">
                              {c.status === 'match' && (
                                <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Match
                                </span>
                              )}
                              {c.status === 'mismatch' && (
                                <span className="inline-flex items-center gap-1 text-rose-600 font-semibold" title={c.note}>
                                  <AlertTriangle className="w-3.5 h-3.5" /> Mismatch
                                </span>
                              )}
                              {c.status === 'info' && (
                                <span className="inline-flex items-center gap-1 text-slate-500">
                                  <Info className="w-3.5 h-3.5" /> Reference
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Fixed Datasheet Barcodes & Spec Snapshot */}
                  {verification.datasheetProduct && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-6 gap-2.5 text-xs bg-white/80 rounded-lg p-3 border border-slate-200/70">
                      <div>
                        <span className="text-[10px] uppercase text-slate-500 block">SKU Barcode</span>
                        <span className="font-mono font-semibold text-[#0F294A] break-all">
                          {cleanBarcode(verification.datasheetProduct.barcode) || '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase text-slate-500 block">Carton Barcode</span>
                        <span className="font-mono font-semibold text-[#0F294A] break-all">
                          {cleanBarcode(verification.datasheetProduct.carton_barcode) || '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase text-slate-500 block">Batch Code</span>
                        <span className="font-mono font-semibold text-[#1D4ED8]">
                          {verification.datasheetProduct.batch_prefix || '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase text-slate-500 block">Pcs / Carton</span>
                        <span className="font-semibold text-[#0F294A]">
                          {verification.datasheetProduct.carton_size || '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase text-slate-500 block">Shelf Life</span>
                        <span className="font-semibold text-[#0F294A]">
                          {verification.datasheetProduct.shelf_life_months
                            ? `${verification.datasheetProduct.shelf_life_months} mo`
                            : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase text-slate-500 block">Customer</span>
                        <span className="font-semibold text-[#0F294A]">
                          {verification.datasheetProduct.customer || '—'}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {decodedSummary && !verification && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2.5">
                  <div>
                    <span className="text-slate-500 block">Product</span>
                    <span className="font-semibold text-[#0F294A]">{decodedSummary.display_name || decodedSummary.product_name || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Item Code</span>
                    <span className="font-mono font-semibold text-[#0F294A]">{decodedSummary.item_code || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Batch</span>
                    <span className="font-mono font-semibold text-[#1D4ED8]">{decodedSummary.batch_number || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Barcode</span>
                    <span className="font-mono">{decodedSummary.barcode || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Prod / Exp</span>
                    <span>
                      {decodedSummary.production_date ? `${fmtDay(decodedSummary.production_date)} → ` : ''}
                      {decodedSummary.expiry_date ? fmtDay(decodedSummary.expiry_date) : '—'}
                    </span>
                  </div>
                </div>
              )}

              <form onSubmit={handleConfirmRelease} className="space-y-4">
                {/* Auto-filled QR Product & Batch fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <SearchableSelect
                    value={scanForm.item_code}
                    onValueChange={(v) => {
                      setVerification(null);
                      setDecodedSummary(null);
                      const match = opts.products.find((p) => p.product_code === v);
                      setScanForm({
                        ...scanForm,
                        item_code: v,
                        ...(match
                          ? {
                              item_name: match.product_name,
                              pcs_per_carton: String(Number(match.carton_size) || scanForm.pcs_per_carton),
                              barcode: cleanBarcode(match.carton_barcode) || cleanBarcode(match.barcode) || scanForm.barcode,
                            }
                          : {}),
                      });
                    }}
                    options={opts.products.map((p) => ({
                      value: p.product_code,
                      label: `${p.product_code} — ${productDisplayName(p) || p.product_name}`,
                    }))}
                    placeholder="Item Code"
                    searchPlaceholder="Search code..."
                    allowCustom
                  />
                  <SearchableSelect
                    value={scanForm.item_name}
                    onValueChange={(v) => {
                      setVerification(null);
                      setDecodedSummary(null);
                      const match = opts.products.find((p) => p.product_name === v);
                      setScanForm({
                        ...scanForm,
                        item_name: v,
                        ...(match
                          ? {
                              item_code: match.product_code,
                              pcs_per_carton: String(Number(match.carton_size) || scanForm.pcs_per_carton),
                              barcode: cleanBarcode(match.carton_barcode) || cleanBarcode(match.barcode) || scanForm.barcode,
                            }
                          : {}),
                      });
                    }}
                    options={opts.products.map((p) => ({
                      value: p.product_name,
                      label: productDisplayName(p) || p.product_name,
                      sublabel: `${p.product_code} · ${p.product_name}`,
                    }))}
                    placeholder="Product Name"
                    searchPlaceholder="Search product..."
                    allowCustom
                  />
                  <SearchableSelect
                    value={scanForm.batch_number}
                    onValueChange={(v) => {
                      setVerification(null);
                      setDecodedSummary(null);
                      const bMatch = opts.batchRecords.find(
                        (b) => String(b.batch_number || '').trim().toUpperCase() === String(v || '').trim().toUpperCase()
                      );
                      const pMatch = bMatch
                        ? opts.products.find((p) => p.product_code === bMatch.product_code || p.product_name === bMatch.product_name)
                        : null;
                      setScanForm({
                        ...scanForm,
                        batch_number: v,
                        ...(bMatch
                          ? {
                              item_code: bMatch.product_code || pMatch?.product_code || scanForm.item_code,
                              item_name: bMatch.product_name || pMatch?.product_name || scanForm.item_name,
                              production_date: bMatch.production_date ? String(bMatch.production_date).slice(0, 10) : scanForm.production_date,
                              expiry_date: bMatch.expiry_date ? String(bMatch.expiry_date).slice(0, 10) : scanForm.expiry_date,
                              barcode: bMatch.carton_barcode || pMatch?.carton_barcode || scanForm.barcode,
                              pcs_per_carton: String(Number(bMatch.pcs_per_carton) || Number(pMatch?.carton_size) || scanForm.pcs_per_carton),
                              carton: scanForm.carton || (bMatch.quantity_cartons ? String(bMatch.quantity_cartons) : ''),
                            }
                          : {}),
                      });
                    }}
                    options={opts.batches}
                    placeholder="Batch #"
                    searchPlaceholder="Search batch..."
                    allowCustom
                  />
                  <Input
                    type="date"
                    value={scanForm.expiry_date}
                    onChange={(e) => {
                      setVerification(null);
                      setDecodedSummary(null);
                      setScanForm({ ...scanForm, expiry_date: e.target.value });
                    }}
                    title="Expiry Date"
                    className="min-h-[44px] sm:min-h-[40px]"
                  />
                </div>

                {/* Step 2: Parameter Control Check + Remarks */}
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                    <label className="text-sm font-semibold text-[#0F294A]">
                      All parameters in control?
                    </label>
                    <div className="flex items-center gap-2 w-full sm:w-auto">
                      <button
                        type="button"
                        onClick={() => setScanForm({ ...scanForm, all_parameters_in_control: 'yes' })}
                        className={`flex-1 sm:flex-none min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                          inControl
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4" /> Yes — In Control
                      </button>
                      <button
                        type="button"
                        onClick={() => setScanForm({ ...scanForm, all_parameters_in_control: 'no' })}
                        className={`flex-1 sm:flex-none min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                          !inControl
                            ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <AlertTriangle className="w-4 h-4" /> No — Out of Control
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className={`text-xs font-medium ${!inControl ? 'text-rose-600' : 'text-slate-600'}`}>
                      {!inControl ? 'Remarks (required) *' : 'Remarks (optional)'}
                    </label>
                    <Input
                      value={scanForm.remarks}
                      onChange={(e) => setScanForm({ ...scanForm, remarks: e.target.value })}
                      placeholder={
                        !inControl
                          ? 'Specify out-of-control parameter & action...'
                          : 'Optional remarks...'
                      }
                      className={`min-h-[44px] sm:min-h-[40px] ${!inControl ? 'border-rose-300 bg-white focus-visible:ring-rose-400' : 'bg-white'}`}
                    />
                  </div>
                </div>

                {/* Step 3: Quantity (Cartons & Loose Pcs) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-center">
                  <Input
                    type="number"
                    min={0}
                    placeholder="Cartons"
                    className="min-h-[44px] sm:min-h-[40px]"
                    value={scanForm.carton}
                    onChange={(e) => setScanForm({ ...scanForm, carton: e.target.value })}
                  />
                  <Input
                    type="number"
                    min={1}
                    placeholder="Pcs / Carton"
                    className="min-h-[44px] sm:min-h-[40px]"
                    value={scanForm.pcs_per_carton}
                    onChange={(e) => setScanForm({ ...scanForm, pcs_per_carton: e.target.value })}
                  />
                  <Input
                    type="number"
                    min={0}
                    placeholder="Loose Pcs"
                    className="min-h-[44px] sm:min-h-[40px]"
                    value={scanForm.loose_pcs}
                    onChange={(e) => setScanForm({ ...scanForm, loose_pcs: e.target.value })}
                  />
                  <div className="min-h-[44px] sm:min-h-[40px] flex items-center text-xs text-slate-600 bg-slate-100 rounded-md px-3 py-2 font-mono">
                    Total:&nbsp;
                    <span className="font-semibold text-[#0F294A]">
                      {previewTotalQty > 0
                        ? formatQtyBreakdown(previewTotalQty, Number(scanForm.pcs_per_carton) || 24)
                        : '0 pcs'}
                    </span>
                  </div>
                </div>

                {/* Step 4: Confirm button */}
                <Button
                  type="submit"
                  disabled={saving}
                  className={`w-full min-h-[44px] sm:min-h-[42px] font-semibold text-white ${
                    inControl ? 'bg-[#0F294A] hover:bg-[#193B68]' : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {saving ? 'Saving...' : 'Confirm'}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Positive Release Records Table */}
          <Card className="overflow-hidden">
            <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <CardTitle className="text-base">Release Records ({filteredReleases.length})</CardTitle>
              <Input
                placeholder="Search product, batch, remarks..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full sm:w-64 min-h-[44px] sm:min-h-[38px] text-sm sm:text-xs"
              />
            </CardHeader>
            <CardContent className="p-0 overflow-hidden">
              <TableScrollBox>
              <table className="w-full min-w-[960px] text-sm">
                <thead className="bg-slate-50 border-b text-xs text-slate-500 whitespace-nowrap">
                  <tr>
                    <th className="text-left p-3">Product</th>
                    <th className="text-left p-3">Item Code</th>
                    <th className="text-left p-3">Batch #</th>
                    <th className="text-left p-3">Expiry</th>
                    <th className="text-left p-3">QR Check</th>
                    <th className="text-left p-3">Parameters</th>
                    <th className="text-left p-3">Remarks</th>
                    <th className="text-right p-3">Quantity</th>
                    <th className="text-left p-3">Confirmed By</th>
                    <th className="text-right p-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {loading ? (
                    <tr>
                      <td colSpan={10} className="p-6 text-center text-slate-500">
                        Loading records...
                      </td>
                    </tr>
                  ) : filteredReleases.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="p-6 text-center text-slate-500">
                        No release records yet. Scan a QR code above.
                      </td>
                    </tr>
                  ) : (
                    filteredReleases.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="p-3 font-medium text-[#0F294A] min-w-[180px]">
                          <div>{item.display_name || item.item_name || '—'}</div>
                          {item.display_name && item.item_name && item.display_name !== item.item_name && (
                            <div className="text-[11px] text-slate-500 font-normal">{item.item_name}</div>
                          )}
                        </td>
                        <td className="p-3 font-mono text-xs text-slate-600 whitespace-nowrap">{item.item_code}</td>
                        <td className="p-3 font-mono font-semibold text-[#1D4ED8] whitespace-nowrap">{item.batch_number}</td>
                        <td className="p-3 text-slate-600 whitespace-nowrap">{item.expiry_date ? fmtDay(item.expiry_date) : '—'}</td>
                        <td className="p-3 whitespace-nowrap">
                          {item.datasheet_check_status === 'Matched' ? (
                            <Badge className="bg-emerald-100 text-emerald-700 border border-emerald-200 hover:bg-emerald-100">
                              Verified
                            </Badge>
                          ) : item.datasheet_check_status === 'Mismatch' ? (
                            <Badge
                              title={(item.datasheet_mismatches || []).join('\n')}
                              className="bg-rose-100 text-rose-700 border border-rose-200 hover:bg-rose-100"
                            >
                              Mismatch
                            </Badge>
                          ) : (
                            <Badge className="bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-100">
                              Manual
                            </Badge>
                          )}
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          {item.all_parameters_in_control ? (
                            <Badge className="bg-emerald-100 text-emerald-700 border border-emerald-200 hover:bg-emerald-100">
                              In Control
                            </Badge>
                          ) : (
                            <Badge className="bg-rose-100 text-rose-700 border border-rose-200 hover:bg-rose-100">
                              Not In Control
                            </Badge>
                          )}
                        </td>
                        <td className="p-3 text-xs text-slate-600 max-w-[220px]">{item.remarks || '—'}</td>
                        <td className="p-3 text-right font-mono font-medium whitespace-nowrap">
                          {formatQtyBreakdown(Number(item.quantity) || 0, Number(item.pcs_per_carton) || 24)}
                        </td>
                        <td className="p-3 text-xs text-slate-500 whitespace-nowrap">
                          <div className="font-medium text-slate-700">{item.released_by || '—'}</div>
                          <div>{item.released_at ? fmtDay(item.released_at) : ''}</div>
                        </td>
                        <td className="p-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {!item.all_parameters_in_control && (
                              <Button
                                size="icon"
                                variant="ghost"
                                title="Place Product Hold & Raise CAPA"
                                className="h-9 w-9 sm:h-8 sm:w-8 text-amber-600 hover:text-rose-700"
                                onClick={() => handlePlaceHold(item)}
                              >
                                <ShieldAlert className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                              </Button>
                            )}
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-9 w-9 sm:h-8 sm:w-8 text-slate-500 hover:text-[#1D4ED8]"
                              onClick={() => {
                                setEditTarget(item);
                                setEditForm({
                                  carton: String(item.carton ?? 0),
                                  loose_pcs: String(item.loose_pcs ?? 0),
                                  all_parameters_in_control: item.all_parameters_in_control ? 'yes' : 'no',
                                  remarks: item.remarks || '',
                                });
                              }}
                            >
                              <Pencil className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-9 w-9 sm:h-8 sm:w-8 text-rose-500 hover:text-rose-700"
                              onClick={() => handleDelete(item)}
                            >
                              <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              </TableScrollBox>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Fixed Product Datasheet Tab (synced with Product Master; editable only by authorized QAQC accounts) */}
        <TabsContent value="datasheet" className="space-y-3 mt-3">
          <Card className="overflow-hidden">
            <CardHeader className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-3">
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#1D4ED8] shrink-0" /> Fixed Product Datasheet
                </CardTitle>
                <p className="text-xs text-slate-500 mt-0.5">
                  {canEditDatasheet
                    ? 'Synced with Product Master · Used for QR verification.'
                    : 'Read-only Product Master reference for QR verification.'}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
                <Input
                  value={dsSearch}
                  onChange={(e) => setDsSearch(e.target.value)}
                  placeholder="Search code, name, barcode..."
                  className="w-full sm:w-60 min-h-[44px] sm:min-h-[38px] text-sm sm:text-xs"
                />
                <select
                  value={dsBrand}
                  onChange={(e) => setDsBrand(e.target.value)}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] rounded-md border border-[#E2E8F0] bg-white px-3 text-sm sm:text-xs text-[#0F294A]"
                >
                  <option value="all">All brands</option>
                  {dsBrands.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
                {canEditDatasheet && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setDsDialog({ open: true, product: null })}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] text-xs bg-[#0F294A] hover:bg-[#193B68] text-white"
                  >
                    <Plus className="w-4 h-4 mr-1" /> Add Product
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="p-0 overflow-hidden">
              <TableScrollBox>
              <table className="w-full min-w-[1140px] text-xs">
                <thead className="bg-slate-50 border-b text-[10px] uppercase tracking-wider text-slate-500 whitespace-nowrap">
                  <tr>
                    <th className="text-left p-2.5">Brand</th>
                    <th className="text-left p-2.5">Item Code</th>
                    <th className="text-left p-2.5">Product Name</th>
                    <th className="text-left p-2.5">Carton Description</th>
                    <th className="text-left p-2.5">Batch Code</th>
                    <th className="text-right p-2.5">Batch Output (kg)</th>
                    <th className="text-right p-2.5">Pcs/Ctn</th>
                    <th className="text-right p-2.5">Net Wt (kg)</th>
                    <th className="text-left p-2.5">Shelf Life</th>
                    <th className="text-left p-2.5">SKU Barcode</th>
                    <th className="text-left p-2.5">Carton Barcode</th>
                    <th className="text-left p-2.5">Customer</th>
                    <th className="text-left p-2.5">Status</th>
                    {canEditDatasheet && <th className="text-right p-2.5">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {loading ? (
                    <tr>
                      <td colSpan={canEditDatasheet ? 14 : 13} className="p-6 text-center text-slate-500">
                        Loading fixed datasheet...
                      </td>
                    </tr>
                  ) : filteredDatasheet.length === 0 ? (
                    <tr>
                      <td colSpan={canEditDatasheet ? 14 : 13} className="p-6 text-center text-slate-500">
                        No products match the filter.
                      </td>
                    </tr>
                  ) : (
                    filteredDatasheet.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="p-2.5 text-slate-600 whitespace-nowrap">{p.brand || '—'}</td>
                        <td className="p-2.5 font-mono font-semibold text-[#0F294A] whitespace-nowrap">{p.product_code}</td>
                        <td className="p-2.5 font-medium text-[#0F294A] max-w-[220px] truncate" title={productDisplayName(p)}>
                          {productDisplayName(p) || '—'}
                        </td>
                        <td className="p-2.5 text-slate-600 max-w-[240px] truncate" title={p.product_name}>
                          {p.product_name || '—'}
                        </td>
                        <td className="p-2.5 font-mono font-semibold text-[#1D4ED8] whitespace-nowrap">
                          {p.batch_prefix || '—'}
                        </td>
                        <td className="p-2.5 text-right font-mono text-slate-700">{p.batch_output_kg || '—'}</td>
                        <td className="p-2.5 text-right font-mono text-slate-700">{p.carton_size || '—'}</td>
                        <td className="p-2.5 text-right font-mono text-slate-700">{p.net_weight_kg || '—'}</td>
                        <td className="p-2.5 whitespace-nowrap text-slate-600">
                          {p.shelf_life_months ? `${p.shelf_life_months} mo` : '—'}
                        </td>
                        <td className="p-2.5 font-mono text-slate-700 whitespace-nowrap">
                          {cleanBarcode(p.barcode) || '—'}
                        </td>
                        <td className="p-2.5 font-mono text-slate-700 whitespace-nowrap">
                          {cleanBarcode(p.carton_barcode) || '—'}
                        </td>
                        <td className="p-2.5 text-slate-600 whitespace-nowrap">{p.customer || '—'}</td>
                        <td className="p-2.5">
                          <Badge
                            className={
                              productStatus(p) === 'Active'
                                ? 'bg-emerald-100 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                                : 'bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-100'
                            }
                          >
                            {productStatus(p)}
                          </Badge>
                        </td>
                        {canEditDatasheet && (
                          <td className="p-2.5 text-right whitespace-nowrap">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => setDsDialog({ open: true, product: p })}
                              className="h-9 w-9 sm:h-8 sm:w-8 text-slate-500 hover:text-[#1D4ED8] hover:bg-[#EBF3FF]"
                              title="Edit datasheet product"
                            >
                              <Pencil className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                            </Button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              </TableScrollBox>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Edit Dialog */}
      <Dialog open={!!editTarget} onOpenChange={(o) => !o && setEditTarget(null)}>
        <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] sm:max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Edit · {editTarget?.batch_number}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3.5 text-sm">
            <div className="space-y-1.5">
              <label className="text-xs text-slate-500">All parameters in control?</label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditForm({ ...editForm, all_parameters_in_control: 'yes' })}
                  className={`flex-1 min-h-[44px] sm:min-h-[40px] py-2 rounded-md text-xs font-semibold border ${
                    editForm.all_parameters_in_control === 'yes'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  Yes — In Control
                </button>
                <button
                  type="button"
                  onClick={() => setEditForm({ ...editForm, all_parameters_in_control: 'no' })}
                  className={`flex-1 min-h-[44px] sm:min-h-[40px] py-2 rounded-md text-xs font-semibold border ${
                    editForm.all_parameters_in_control === 'no'
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  No — Out of Control
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-slate-500">
                Remarks {editForm.all_parameters_in_control === 'no' ? '*' : ''}
              </label>
              <Input
                value={editForm.remarks}
                onChange={(e) => setEditForm({ ...editForm, remarks: e.target.value })}
                placeholder="Remarks"
                className="min-h-[44px] sm:min-h-[40px]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs text-slate-500">Cartons</label>
                <Input
                  type="number"
                  min={0}
                  className="min-h-[44px] sm:min-h-[40px]"
                  value={editForm.carton}
                  onChange={(e) => setEditForm({ ...editForm, carton: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-slate-500">Loose Pcs</label>
                <Input
                  type="number"
                  min={0}
                  className="min-h-[44px] sm:min-h-[40px]"
                  value={editForm.loose_pcs}
                  onChange={(e) => setEditForm({ ...editForm, loose_pcs: e.target.value })}
                />
              </div>
            </div>
          </div>
          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditTarget(null)}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] border-[#E2E8F0] text-[#0F294A] hover:bg-[#F1F5F9]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleSaveEdit}
              disabled={saving}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-[#0F294A] hover:bg-[#193B68] text-white font-semibold"
            >
              {saving ? 'Saving...' : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {canEditDatasheet && (
        <ProductDatasheetDialog
          open={dsDialog.open}
          onClose={() => setDsDialog({ open: false, product: null })}
          product={dsDialog.product}
          products={opts.products}
          machines={dsMeta.machines}
          brands={dsMeta.brands}
          customers={dsMeta.customers}
          packagingItems={dsMeta.packagingItems}
          onSaved={async () => {
            setDsDialog({ open: false, product: null });
            await loadData();
          }}
        />
      )}
    </div>
  );
}
