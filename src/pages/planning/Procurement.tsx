import React, { useEffect, useState } from 'react';
import { supabase } from '@/api/supabaseClient';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { receiveStock } from '@/lib/packaging';
import { logHistory } from '@/lib/historyLog';
import { todayStr } from '@/lib/warehouse';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { TableScrollBox } from '@/components/ui/TableScrollBox';
import { toast } from 'sonner';
import { Truck, Users, Plus, ArrowRight, Trash2, XCircle } from 'lucide-react';
import { loadMaterialAndPackagingOptions, loadUnitOptions } from '@/lib/masterOptions';

const PO_STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  in_progress: 'In Transit',
  received: 'Received',
  cancelled: 'Cancelled',
};

export default function Procurement() {
  const { user } = useAuth();
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [materials, setMaterials] = useState<any[]>([]);
  const [units, setUnits] = useState<any[]>([]);

  const [newSup, setNewSup] = useState<Record<string, any>>({ name: '', contact_person: '', phone: '', lead_time_days: '7' });
  const [newPr, setNewPr] = useState<Record<string, any>>({ material_name: '', packaging_item_id: null, required_quantity: '', unit: 'pcs', supplier_id: '' });

  const loadAll = async () => {
    try {
      const [s, r, o, mats, u] = await Promise.all([
        supabase.from('suppliers').select('*').neq('deleted', true).order('name').limit(1000),
        supabase.from('purchase_requests').select('*').neq('deleted', true).order('created_at', { ascending: false }).limit(1000),
        supabase.from('purchase_orders').select('*').neq('deleted', true).order('created_at', { ascending: false }).limit(1000),
        loadMaterialAndPackagingOptions(),
        loadUnitOptions(),
      ]);
      const err = s.error || r.error || o.error;
      if (err) {
        toast.error(`Failed to load procurement data: ${err.message}`);
      }
      setSuppliers(s.data || []);
      setRequests(r.data || []);
      setOrders(o.data || []);
      setMaterials(mats || []);
      setUnits(u || []);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load procurement data.');
    }
  };

  useEffect(() => {
    loadAll();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loadAll(), 350);
    };
    const unsubs = [
      base44.entities.Supplier.subscribe(schedule),
      base44.entities.PurchaseRequest.subscribe(schedule),
      base44.entities.PurchaseOrder.subscribe(schedule),
    ];
    return () => {
      if (timer) clearTimeout(timer);
      unsubs.forEach((u) => typeof u === 'function' && u());
    };
  }, []);

  const [busy, setBusy] = useState(false);

  const addSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!newSup.name.trim()) return toast.error('Supplier name is required.');
    setBusy(true);
    try {
      const leadDays = newSup.lead_time_days === '' ? 7 : Math.max(0, Number(newSup.lead_time_days) || 0);
      const { error } = await supabase.from('suppliers').insert({
        name: newSup.name.trim(),
        contact_person: newSup.contact_person || '',
        phone: newSup.phone || '',
        lead_time_days: leadDays,
        deleted: false,
      });
      if (error) return toast.error(error.message);
      logHistory({ user, module: 'Procurement', action: 'Created', entity: 'Supplier', details: `Added supplier ${newSup.name.trim()}` }).catch(() => {});
      toast.success('Supplier added');
      setNewSup({ name: '', contact_person: '', phone: '', lead_time_days: '7' });
      loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to add supplier.');
    } finally {
      setBusy(false);
    }
  };

  const addPr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!newPr.material_name.trim()) return toast.error('Select or enter a material.');
    const qty = Number(newPr.required_quantity);
    if (!(qty > 0)) return toast.error('Required quantity must be greater than zero.');
    setBusy(true);
    try {
      const sup = suppliers.find((s) => s.id === newPr.supplier_id);
      const { error } = await supabase.from('purchase_requests').insert({
        material_name: newPr.material_name.trim(),
        packaging_item_id: newPr.packaging_item_id || null,
        required_quantity: qty,
        unit: newPr.unit || 'pcs',
        supplier_id: newPr.supplier_id || null,
        supplier_name: sup?.name || '',
        lead_time_days: sup?.lead_time_days ?? 7,
        status: 'pending',
        deleted: false,
      });
      if (error) return toast.error(error.message);
      logHistory({ user, module: 'Procurement', action: 'Created', entity: 'PurchaseRequest', details: `PR for ${newPr.material_name.trim()} (${qty} ${newPr.unit || 'pcs'})` }).catch(() => {});
      toast.success('Purchase Request created');
      setNewPr({ material_name: '', packaging_item_id: null, required_quantity: '', unit: 'pcs', supplier_id: '' });
      loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create purchase request.');
    } finally {
      setBusy(false);
    }
  };

  const convertPrToPo = async (pr: any) => {
    if (busy) return;
    setBusy(true);
    try {
      const poNumber = `PO-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
      const leadDays = Number(pr.lead_time_days);
      const expectedDate = Number.isFinite(leadDays) && leadDays >= 0
        ? todayStr(new Date(Date.now() + leadDays * 86400000))
        : null;
      const { error: poErr } = await supabase.from('purchase_orders').insert({
        po_number: poNumber,
        purchase_request_id: pr.id,
        material_name: pr.material_name,
        quantity: pr.required_quantity,
        unit: pr.unit,
        supplier_id: pr.supplier_id || null,
        supplier_name: pr.supplier_name || '',
        expected_delivery: expectedDate,
        status: 'pending',
        deleted: false,
      });
      if (poErr) return toast.error(poErr.message);

      if (pr.packaging_item_id) {
        try {
          await base44.entities.PackagingItem.update(pr.packaging_item_id, {
            order_status: 'Ordered',
            arrival_date: expectedDate || null,
          });
        } catch (pkgErr: any) {
          toast.warning(`PO created, but packaging item status update failed: ${pkgErr?.message || 'unknown error'}`);
        }
      }

      const { error: prErr } = await supabase.from('purchase_requests').update({ status: 'converted' }).eq('id', pr.id);
      logHistory({ user, module: 'Procurement', action: 'Created', entity: 'PurchaseOrder', recordId: poNumber, details: `Converted PR to ${poNumber} (${pr.material_name} · ${pr.required_quantity} ${pr.unit})` }).catch(() => {});
      if (prErr) toast.error(`PO created (${poNumber}), but PR status update failed: ${prErr.message}`);
      else toast.success(`Converted to ${poNumber}`);
      loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to convert purchase request to PO.');
    } finally {
      setBusy(false);
    }
  };

  const updatePoStatus = async (po: any, status: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.from('purchase_orders').update({ status, updated_at: new Date().toISOString() }).eq('id', po.id);
      if (error) return toast.error(error.message);

      // Sync linked PackagingItem stock & order_status when PO advances or is received
      const linkedPr = requests.find((r) => r.id === po.purchase_request_id);
      const pkgId = linkedPr?.packaging_item_id || null;
      let stockNote = '';
      if (pkgId) {
        if (status === 'in_progress') {
          await base44.entities.PackagingItem.update(pkgId, { order_status: 'In Transit' }).catch((e: any) => {
            toast.warning(`PO updated, but packaging status sync failed: ${e?.message || 'unknown error'}`);
          });
        } else if (status === 'cancelled') {
          await base44.entities.PackagingItem.update(pkgId, { order_status: 'No action yet' }).catch((e: any) => {
            toast.warning(`PO cancelled, but packaging status sync failed: ${e?.message || 'unknown error'}`);
          });
        } else if (status === 'received') {
          try {
            const liveItem = await base44.entities.PackagingItem.get(pkgId);
            if (liveItem && !liveItem.deleted) {
              await receiveStock({
                item: liveItem,
                quantity: Number(po.quantity) || 0,
                user,
                extras: {
                  movement_date: todayStr(),
                  supplier: po.supplier_name || liveItem.supplier || '',
                  delivery_note: po.po_number || '',
                  rack_location: liveItem.default_rack || '',
                  remarks: `Received via ${po.po_number}`,
                  source: 'Procurement PO',
                },
              });
              await base44.entities.PackagingItem.update(pkgId, { order_status: 'Received', arrival_date: todayStr() }).catch((e: any) => {
                toast.warning(`Stock incremented, but order status sync failed: ${e?.message || 'unknown error'}`);
              });
              stockNote = ` — Material Stock incremented by +${po.quantity} ${po.unit || ''}`;
            }
          } catch (stockErr: any) {
            toast.warning(`PO marked received, but Material Stock sync failed: ${stockErr?.message || 'unknown error'}`);
          }
        }
      }

      logHistory({
        user,
        module: 'Procurement',
        action: 'Updated',
        entity: 'PurchaseOrder',
        recordId: po.po_number || po.id,
        details: `${po.po_number} marked ${PO_STATUS_LABELS[status] || status}${stockNote}`,
        oldValue: po.status || '',
        newValue: status,
      }).catch(() => {});
      toast.success(`PO marked as ${PO_STATUS_LABELS[status] || status}${stockNote}`);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update PO status.');
    } finally {
      setBusy(false);
    }
  };

  const deleteRecord = async (table: 'purchase_requests' | 'purchase_orders' | 'suppliers', id: string) => {
    if (busy) return;
    const label = table === 'purchase_requests' ? 'purchase request' : table === 'purchase_orders' ? 'purchase order' : 'supplier';
    if (!window.confirm(`Delete this ${label}?`)) return;
    setBusy(true);
    try {
      const now = new Date().toISOString();
      if (table === 'suppliers') {
        const [prRes, poRes] = await Promise.all([
          supabase.from('purchase_requests').update({ supplier_id: null, updated_at: now }).eq('supplier_id', id),
          supabase.from('purchase_orders').update({ supplier_id: null, updated_at: now }).eq('supplier_id', id),
        ]);
        const unlinkErr = prRes.error || poRes.error;
        if (unlinkErr) return toast.error(unlinkErr.message);
      }
      const { error } = await supabase.from(table).update({ deleted: true, updated_at: now }).eq('id', id);
      if (error) return toast.error(error.message);
      toast.success('Record removed');
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete record.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 w-full space-y-4 sm:space-y-5">
      <h2 className="text-[#0F294A] text-lg sm:text-xl font-semibold">Procurement</h2>

      <Tabs defaultValue="requests">
        <TabsList>
          <TabsTrigger value="requests">Requests ({requests.length})</TabsTrigger>
          <TabsTrigger value="orders">Orders ({orders.length})</TabsTrigger>
          <TabsTrigger value="suppliers">Suppliers ({suppliers.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="requests" className="space-y-4 mt-4">
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-base">New Purchase Request</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={addPr} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <SearchableSelect
                  value={newPr.material_name}
                  onValueChange={(v) => {
                    const match = materials.find((m) => m.value === v);
                    setNewPr((prev) => ({
                      ...prev,
                      material_name: v,
                      packaging_item_id: match?.source === 'packaging' ? match.id : null,
                      ...(match?.unit ? { unit: match.unit } : {}),
                    }));
                  }}
                  options={materials}
                  placeholder="Select material..."
                  searchPlaceholder="Search material..."
                  allowCustom
                />
                <Input
                  type="number"
                  min="0"
                  placeholder="Qty"
                  className="min-h-[44px] sm:min-h-[40px]"
                  value={newPr.required_quantity}
                  onChange={(e) => setNewPr({ ...newPr, required_quantity: e.target.value })}
                />
                <SearchableSelect
                  value={newPr.unit}
                  onValueChange={(v) => setNewPr({ ...newPr, unit: v })}
                  options={units}
                  placeholder="Unit"
                  searchPlaceholder="Search unit..."
                  allowCustom
                />
                <SearchableSelect
                  value={newPr.supplier_id}
                  onValueChange={(v) => setNewPr({ ...newPr, supplier_id: v })}
                  options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
                  placeholder="Select supplier..."
                  searchPlaceholder="Search supplier..."
                  clearable
                />
                <Button type="submit" disabled={busy} className="w-full min-h-[44px] sm:min-h-[40px] sm:col-span-2 lg:col-span-1">
                  <Plus className="w-4 h-4 mr-1" /> Create PR
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="overflow-hidden">
            <CardContent className="p-0 overflow-hidden">
              <TableScrollBox>
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-slate-50 border-b whitespace-nowrap">
                  <tr>
                    <th className="text-left p-3">Material</th>
                    <th className="text-right p-3">Qty</th>
                    <th className="text-left p-3">Supplier</th>
                    <th className="text-center p-3">Status</th>
                    <th className="text-right p-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {requests.length === 0 ? (
                    <tr><td colSpan={5} className="p-6 text-center text-slate-500">No purchase requests.</td></tr>
                  ) : requests.map((pr) => (
                    <tr key={pr.id}>
                      <td className="p-3 font-medium">{pr.material_name}</td>
                      <td className="p-3 text-right whitespace-nowrap">{pr.required_quantity} {pr.unit}</td>
                      <td className="p-3">{pr.supplier_name || '-'}</td>
                      <td className="p-3 text-center whitespace-nowrap"><Badge variant="outline">{pr.status}</Badge></td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {(pr.status === 'pending' || pr.status === 'approved') && (
                            <Button size="sm" variant="outline" disabled={busy} onClick={() => convertPrToPo(pr)} className="min-h-[36px]">
                              <ArrowRight className="w-4 h-4 mr-1" /> To PO
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" disabled={busy} className="min-h-[36px] min-w-[36px] text-rose-500" onClick={() => deleteRecord('purchase_requests', pr.id)}>
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </TableScrollBox>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="orders" className="mt-4">
          <Card className="overflow-hidden">
            <CardContent className="p-0 overflow-hidden">
              <TableScrollBox>
              <table className="w-full min-w-[780px] text-sm">
                <thead className="bg-slate-50 border-b whitespace-nowrap">
                  <tr>
                    <th className="text-left p-3">PO #</th>
                    <th className="text-left p-3">Material</th>
                    <th className="text-right p-3">Qty</th>
                    <th className="text-left p-3">Supplier</th>
                    <th className="text-center p-3">Status</th>
                    <th className="text-right p-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {orders.length === 0 ? (
                    <tr><td colSpan={6} className="p-6 text-center text-slate-500">No purchase orders.</td></tr>
                  ) : orders.map((po) => (
                    <tr key={po.id}>
                      <td className="p-3 font-mono font-semibold whitespace-nowrap">{po.po_number}</td>
                      <td className="p-3">{po.material_name}</td>
                      <td className="p-3 text-right whitespace-nowrap">{po.quantity} {po.unit}</td>
                      <td className="p-3">{po.supplier_name || '-'}</td>
                      <td className="p-3 text-center whitespace-nowrap"><Badge>{PO_STATUS_LABELS[po.status] || po.status}</Badge></td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {po.status === 'pending' && (
                            <Button size="sm" variant="outline" disabled={busy} onClick={() => updatePoStatus(po, 'in_progress')} className="min-h-[36px]">
                              <Truck className="w-4 h-4 mr-1" /> In Transit
                            </Button>
                          )}
                          {po.status !== 'received' && po.status !== 'cancelled' && (
                            <>
                              <Button size="sm" disabled={busy} onClick={() => updatePoStatus(po, 'received')} className="min-h-[36px]">
                                Received
                              </Button>
                              <Button size="sm" variant="outline" disabled={busy} className="min-h-[36px] text-rose-600 border-rose-200 hover:bg-rose-50" onClick={() => updatePoStatus(po, 'cancelled')}>
                                <XCircle className="w-4 h-4 mr-1" /> Cancel
                              </Button>
                            </>
                          )}
                          <Button size="sm" variant="ghost" disabled={busy} className="min-h-[36px] min-w-[36px] text-rose-500" onClick={() => deleteRecord('purchase_orders', po.id)}>
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </TableScrollBox>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="suppliers" className="space-y-4 mt-4">
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-base flex items-center gap-2"><Users className="w-4 h-4" /> Add Supplier</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={addSupplier} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <Input placeholder="Supplier name" className="min-h-[44px] sm:min-h-[40px]" value={newSup.name} onChange={(e) => setNewSup({ ...newSup, name: e.target.value })} />
                <Input placeholder="Contact person" className="min-h-[44px] sm:min-h-[40px]" value={newSup.contact_person} onChange={(e) => setNewSup({ ...newSup, contact_person: e.target.value })} />
                <Input placeholder="Phone" className="min-h-[44px] sm:min-h-[40px]" value={newSup.phone} onChange={(e) => setNewSup({ ...newSup, phone: e.target.value })} />
                <Input type="number" min="0" placeholder="Lead time (days)" className="min-h-[44px] sm:min-h-[40px]" value={newSup.lead_time_days} onChange={(e) => setNewSup({ ...newSup, lead_time_days: e.target.value })} />
                <Button type="submit" disabled={busy} className="w-full min-h-[44px] sm:min-h-[40px] sm:col-span-2 lg:col-span-1"><Plus className="w-4 h-4 mr-1" /> Add</Button>
              </form>
            </CardContent>
          </Card>
          <Card className="overflow-hidden">
            <CardContent className="p-0 overflow-hidden">
              <TableScrollBox>
              <table className="w-full min-w-[600px] text-sm">
                <thead className="bg-slate-50 border-b whitespace-nowrap">
                  <tr>
                    <th className="text-left p-3">Name</th>
                    <th className="text-left p-3">Contact</th>
                    <th className="text-left p-3">Phone</th>
                    <th className="text-right p-3">Lead Time</th>
                    <th className="text-right p-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {suppliers.length === 0 ? (
                    <tr><td colSpan={5} className="p-6 text-center text-slate-500">No suppliers yet.</td></tr>
                  ) : suppliers.map((s) => (
                    <tr key={s.id}>
                      <td className="p-3 font-medium">{s.name}</td>
                      <td className="p-3">{s.contact_person || '-'}</td>
                      <td className="p-3 whitespace-nowrap">{s.phone || '-'}</td>
                      <td className="p-3 text-right whitespace-nowrap">{s.lead_time_days} days</td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <Button size="sm" variant="ghost" disabled={busy} className="min-h-[36px] min-w-[36px] text-rose-500" onClick={() => deleteRecord('suppliers', s.id)}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </TableScrollBox>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
