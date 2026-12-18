import React, { useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  ScanLine,
  Plus,
  Trash2,
  Package,
  Minus,
  PackagePlus,
  CheckCircle2,
  Users,
  UserPlus,
  Loader2,
  AlertCircle,
  ArrowLeft,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { actingUserName } from '@/lib/permissions';
import { logHistory } from '@/lib/historyLog';
import { ecommerceService } from '@/services/ecommerceService';
import { parseProductQR, toVisibleEscapes } from '@/lib/ecomQrParser';
import EcomScanPad from './EcomScanPad';
import EcomProductSummary from './EcomProductSummary';
import EcomSkipPackerDialog from './EcomSkipPackerDialog';
import { OrderStatusBadge, PlatformBadge } from './EcomRecordsTable';

function StepCard({ title, onBack, children }) {
  return (
    <div className="w-full rounded-xl bg-[#111827] border border-[#1e293b] overflow-hidden">
      <div className="px-4 py-2.5 sm:py-3 bg-[#0e131d] border-b border-[#1e293b] flex items-center gap-2">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="min-w-[44px] min-h-[44px] -ml-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 flex items-center justify-center shrink-0 transition"
            title="Back"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        )}
        <h3 className="font-semibold text-sm text-white truncate">{title}</h3>
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </div>
  );
}

export default function EcomRunnerTab() {
  const { user } = useAuth();
  const actorName = actingUserName(user);

  const [step, setStep] = useState('idle');
  const [order, setOrder] = useState(null);
  const [items, setItems] = useState([]);
  const [scannedProduct, setScannedProduct] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const [loading, setLoading] = useState(false);
  const [savingItem, setSavingItem] = useState(false);
  const [scannedOrderCode, setScannedOrderCode] = useState('');
  const [packers, setPackers] = useState([]);
  const [packerLoading, setPackerLoading] = useState(false);
  const [assigningPacker, setAssigningPacker] = useState(false);
  const [removingItemId, setRemovingItemId] = useState(null);
  const [newPackerName, setNewPackerName] = useState('');
  const [addingPacker, setAddingPacker] = useState(false);
  const [scanError, setScanError] = useState('');
  const [lastRaw, setLastRaw] = useState('');
  const [scanWarnings, setScanWarnings] = useState([]);
  const [suggestedManufactured, setSuggestedManufactured] = useState('');
  const [skipDialogOpen, setSkipDialogOpen] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const skipBusyRef = useRef(false);

  const loadItems = async (orderId) => {
    const orderItems = await ecommerceService.listOrderItems(orderId);
    setItems(orderItems);
  };

  const handleOrderScan = async (code) => {
    setLoading(true);
    try {
      const existing = await ecommerceService.findActiveOrderByCode(code);
      if (existing) {
        setOrder(existing);
        await loadItems(existing.id);
        if (existing.status === 'packed') {
          toast.warning(
            `Order ${existing.order_code} is already packed${existing.packer_name ? ` (${existing.packer_name})` : ''}.`
          );
        }
        setStep('building');
      } else {
        setScannedOrderCode(code);
        setStep('platform_selection');
      }
    } catch (err) {
      toast.error(err?.message || 'Failed to load order.');
    } finally {
      setLoading(false);
    }
  };

  const selectPlatform = async (platform) => {
    if (loading) return;
    setLoading(true);
    try {
      const ord = await ecommerceService.createOrder({
        order_code: scannedOrderCode,
        platform,
        runner_name: actorName,
      });
      setOrder(ord);
      setItems([]);
      setStep('building');
      logHistory({
        user,
        module: 'E-commerce Fulfillment',
        action: 'Created',
        entity: 'EcomOrder',
        recordId: ord.id,
        details: `Created E-commerce order ${ord.order_code} (${platform})`,
        newValue: `${ord.order_code} (${platform})`,
      });
    } catch (err) {
      toast.error(err?.message || 'Failed to create order.');
    } finally {
      setLoading(false);
    }
  };

  const handleProductScan = async (code) => {
    setLastRaw(code);
    const result = parseProductQR(code);
    if (!result.ok) {
      setScanError(result.error);
      setScanWarnings([]);
      setSuggestedManufactured('');
      return;
    }

    let productData = result.data;
    let warnings = result.warnings || [];

    if (result.lookupBatchOnly) {
      setLoading(true);
      try {
        const meta = await ecommerceService.lookupBatchMetadata(productData.batch_number);
        if (!meta || !meta.item_name) {
          setScanError(`Batch "${productData.batch_number}" was not found in Batch Records.`);
          setScanWarnings([]);
          setSuggestedManufactured('');
          return;
        }
        productData = {
          ...productData,
          ...meta,
          suggested_manufacturing_date: meta.manufacturing_date ? '' : productData.suggested_manufacturing_date,
        };
      } catch {
        setScanError(`Failed to look up batch "${productData.batch_number}".`);
        return;
      } finally {
        setLoading(false);
      }
    } else if (!productData.manufacturing_date && productData.batch_number) {
      try {
        const meta = await ecommerceService.lookupBatchMetadata(productData.batch_number);
        if (meta?.manufacturing_date) {
          productData = {
            ...productData,
            manufacturing_date: meta.manufacturing_date,
            suggested_manufacturing_date: '',
          };
          warnings = warnings.filter((w) => !w.startsWith('Manufactured date is not'));
        }
      } catch {
        // Non-blocking enrichment from BatchRecord
      }
    }

    setScanError('');
    setScannedProduct(productData);
    setScanWarnings(warnings);
    setSuggestedManufactured(productData.suggested_manufacturing_date || '');
    setQuantity(1);
    setStep('product_preview');
  };

  const useSuggestedManufactured = () => {
    if (!suggestedManufactured) return;
    setScannedProduct((prev) =>
      prev ? { ...prev, manufacturing_date: suggestedManufactured } : prev
    );
    setSuggestedManufactured('');
  };

  const addProduct = async () => {
    if (!scannedProduct || !order || savingItem) return;
    setSavingItem(true);
    try {
      await ecommerceService.addOrderItem({
        order_id: order.id,
        order_code: order.order_code,
        item_name: scannedProduct.item_name,
        batch_number: scannedProduct.batch_number,
        expiry_date: scannedProduct.expiry_date,
        gtin: scannedProduct.gtin || '',
        sku: scannedProduct.sku || '',
        item_description: scannedProduct.description || '',
        manufacturing_date: scannedProduct.manufacturing_date || '',
        quantity,
        runner_name: actorName,
      });
      await loadItems(order.id);
      logHistory({
        user,
        module: 'E-commerce Fulfillment',
        action: 'Updated',
        entity: 'EcomOrderItem',
        recordId: order.id,
        details: `Added item "${scannedProduct.item_name}" x${quantity} (Batch: ${scannedProduct.batch_number || '—'}) to order ${order.order_code}`,
        newValue: `${scannedProduct.item_name} x${quantity}`,
      });
      setScannedProduct(null);
      setScanError('');
      setScanWarnings([]);
      setSuggestedManufactured('');
      setQuantity(1);
      setStep('building');
    } catch (err) {
      toast.error(err?.message || 'Failed to add product.');
    } finally {
      setSavingItem(false);
    }
  };

  const removeItem = async (itemId) => {
    if (removingItemId) return;
    if (order?.status === 'packed' && !window.confirm('This order is already packed. Remove this item anyway?')) {
      return;
    }
    const targetItem = items.find((i) => i.id === itemId);
    setRemovingItemId(itemId);
    try {
      await ecommerceService.removeOrderItem(itemId);
      setItems((prev) => prev.filter((i) => i.id !== itemId));
      logHistory({
        user,
        module: 'E-commerce Fulfillment',
        action: 'Updated',
        entity: 'EcomOrderItem',
        recordId: order?.id || itemId,
        details: `Removed item "${targetItem?.item_name || itemId}"${targetItem?.batch_number ? ` (Batch: ${targetItem.batch_number})` : ''} from order ${order?.order_code || ''}`,
        oldValue: targetItem ? `${targetItem.item_name} x${targetItem.quantity}` : '',
      });
    } catch (err) {
      toast.error(err?.message || 'Failed to remove item.');
    } finally {
      setRemovingItemId(null);
    }
  };

  const resetFlow = () => {
    setOrder(null);
    setItems([]);
    setScannedProduct(null);
    setQuantity(1);
    setScannedOrderCode('');
    setScanError('');
    setScanWarnings([]);
    setSuggestedManufactured('');
    setLastRaw('');
    setStep('idle');
  };

  const loadPackers = async () => {
    setPackerLoading(true);
    try {
      const list = await ecommerceService.listPackers();
      setPackers(list);
    } catch (err) {
      toast.error(err?.message || 'Failed to load packers.');
    } finally {
      setPackerLoading(false);
    }
  };

  const addPacker = async () => {
    const name = newPackerName.trim();
    if (!name) return;
    setAddingPacker(true);
    try {
      const sortOrder = packers.length
        ? Math.max(...packers.map((p) => p.sort_order || 0)) + 1
        : 0;
      const created = await ecommerceService.createPacker({ name, sort_order: sortOrder });
      setPackers((prev) => [...prev, created]);
      setNewPackerName('');
      toast.success(`Packer "${created.name}" added.`);
      logHistory({
        user,
        module: 'E-commerce Fulfillment',
        action: 'Created',
        entity: 'EcomPacker',
        recordId: created.id,
        details: `Added E-commerce packer "${created.name}"`,
        newValue: created.name,
      });
    } catch (err) {
      toast.error(err?.message || 'Failed to add packer.');
    } finally {
      setAddingPacker(false);
    }
  };

  const selectPacker = async (packer) => {
    if (assigningPacker) return;
    if (!order) {
      setStep('done');
      return;
    }
    if (order.status === 'packed' && !window.confirm('This order is already packed. Reassign packer anyway?')) {
      return;
    }
    const name = packer ? packer.name : '';
    const packerId = packer ? packer.user_id || packer.id || null : null;
    setAssigningPacker(true);
    try {
      await ecommerceService.assignOrderPacker(order.id, name, packerId);
      const prevPacker = order.packer_name || '';
      setOrder((prev) => ({ ...prev, packer_name: name, packer_id: packerId }));
      setStep('done');
      logHistory({
        user,
        module: 'E-commerce Fulfillment',
        action: 'Updated',
        entity: 'EcomOrder',
        recordId: order.id,
        details: name
          ? `Assigned packer "${name}" to order ${order.order_code}`
          : `Skipped packer assignment for order ${order.order_code}`,
        oldValue: prevPacker,
        newValue: name || 'Unassigned',
      });
    } catch (err) {
      toast.error(err?.message || 'Failed to assign packer.');
    } finally {
      setAssigningPacker(false);
    }
  };

  const confirmSkip = async () => {
    if (skipBusyRef.current) return;
    skipBusyRef.current = true;
    setSkipping(true);
    try {
      await selectPacker(null);
    } finally {
      skipBusyRef.current = false;
      setSkipping(false);
      setSkipDialogOpen(false);
    }
  };

  if (step === 'idle') {
    return (
      <StepCard title="Build Order">
        <div className="flex flex-col items-center justify-center py-10 text-center">
          <div className="w-14 h-14 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center mb-3">
            <ScanLine className="w-7 h-7 text-cyan-400" />
          </div>
          <h3 className="text-lg font-bold text-white">Scan Order QR</h3>
          <button
            type="button"
            onClick={() => setStep('scanning_order')}
            className="mt-5 w-full max-w-xs min-h-[48px] bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-semibold py-3 rounded-xl flex items-center justify-center gap-2 active:scale-[0.98] transition"
          >
            <ScanLine className="w-5 h-5" />
            Start Scanning
          </button>
        </div>
      </StepCard>
    );
  }

  if (step === 'scanning_order') {
    return (
      <StepCard title="Scan Order QR" onBack={() => setStep('idle')}>
        <div className="space-y-4">
          <EcomScanPad
            onScan={handleOrderScan}
            readyText="Ready to scan order QR"
            manualLabel="Manual entry"
            manualPlaceholder="Order number"
          />
          {loading && (
            <p className="text-center text-sm text-slate-400 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
              Loading...
            </p>
          )}
        </div>
      </StepCard>
    );
  }

  if (step === 'platform_selection') {
    return (
      <StepCard title="Select Platform" onBack={() => setStep('scanning_order')}>
        <div className="flex flex-col items-center justify-center py-6 sm:py-8 text-center">
          <p className="text-xs font-mono text-cyan-300 break-all max-w-full px-2">{scannedOrderCode}</p>
          <div className="mt-5 w-full max-w-xs space-y-3">
            <button
              type="button"
              onClick={() => selectPlatform('SHOPEE')}
              disabled={loading}
              className="w-full min-h-[48px] bg-orange-600 hover:bg-orange-500 text-white font-semibold py-3.5 rounded-xl flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
            >
              SHOPEE
            </button>
            <button
              type="button"
              onClick={() => selectPlatform('TIKTOK')}
              disabled={loading}
              className="w-full min-h-[48px] bg-[#1e293b] hover:bg-[#334155] border border-slate-600 text-white font-semibold py-3.5 rounded-xl flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
            >
              TIKTOK
            </button>
          </div>
        </div>
      </StepCard>
    );
  }

  if (step === 'building') {
    return (
      <StepCard title={`Order: ${order?.order_code}`} onBack={resetFlow}>
        <div className="space-y-4">
          <div className="bg-[#0e131d] border border-[#1e293b] rounded-xl p-4 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs text-slate-400">Order Code</p>
              <p className="font-bold font-mono text-base text-white mt-0.5 break-all">{order?.order_code}</p>
              <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                <PlatformBadge platform={order?.platform} />
                {order?.status && <OrderStatusBadge status={order.status} />}
              </div>
            </div>
            <div className="text-right shrink-0">
              <p className="text-xs text-slate-400">Items</p>
              <p className="font-bold text-2xl text-cyan-300 tabular-nums">{items.length}</p>
            </div>
          </div>

          {order?.status === 'packed' && (
            <div className="bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs rounded-xl p-3 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 text-amber-400 mt-0.5" />
              <span>
                Already <strong>packed</strong>
                {order.packer_name ? ` by ${order.packer_name}` : ''}. Verify before editing.
              </span>
            </div>
          )}

          {items.length === 0 ? (
            <div className="text-center py-8 text-slate-400">
              <Package className="w-10 h-10 mx-auto mb-2 opacity-40" />
              <p className="text-sm">No products added</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="bg-[#0e131d] border border-[#1e293b] rounded-xl p-3.5 flex items-center gap-3"
                >
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm text-white break-words leading-snug">{item.item_name}</p>
                    <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 mt-1">
                      {item.batch_number && (
                        <span className="text-xs text-slate-400 font-mono">
                          Batch: {item.batch_number}
                        </span>
                      )}
                      {item.expiry_date && (
                        <span className="text-xs text-slate-400 whitespace-nowrap">Exp: {item.expiry_date}</span>
                      )}
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-300 font-semibold text-sm shrink-0 tabular-nums">
                    ×{item.quantity}
                  </span>
                  <button
                    type="button"
                    disabled={removingItemId === item.id}
                    onClick={() => removeItem(item.id)}
                    className="min-w-[44px] min-h-[44px] -mr-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 flex items-center justify-center shrink-0 transition disabled:opacity-50"
                    title="Remove item"
                    aria-label="Remove item"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setScanError('');
              setStep('scanning_product');
            }}
            className="w-full min-h-[48px] bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-semibold py-3.5 rounded-xl flex items-center justify-center gap-2 active:scale-[0.98] transition"
          >
            <Plus className="w-5 h-5" />
            Scan Product
          </button>

          {items.length > 0 && (
            <button
              type="button"
              onClick={async () => {
                setStep('select_packer');
                await loadPackers();
              }}
              className="w-full min-h-[48px] bg-emerald-600 hover:bg-emerald-500 text-white font-semibold py-3.5 rounded-xl flex items-center justify-center gap-2 active:scale-[0.98] transition"
            >
              <CheckCircle2 className="w-5 h-5" />
              Finish Building
            </button>
          )}
        </div>
      </StepCard>
    );
  }

  if (step === 'scanning_product') {
    return (
      <StepCard title="Scan Product QR" onBack={() => setStep('building')}>
        <div className="space-y-4">
          <EcomScanPad
            onScan={handleProductScan}
            readyText="Ready to scan product QR"
            manualLabel="Manual entry"
            manualPlaceholder="Product QR payload"
          />
          {lastRaw && (
            <div className="bg-[#0e131d] rounded-xl border border-[#1e293b] p-3">
              <p className="text-xs font-semibold text-slate-400 uppercase">Last scanned (raw)</p>
              <p className="mt-1 font-mono text-[11px] leading-relaxed break-all text-slate-200 select-all">
                {toVisibleEscapes(lastRaw)}
              </p>
            </div>
          )}
          {scanError && (
            <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm rounded-xl p-3 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{scanError}</span>
            </div>
          )}
        </div>
      </StepCard>
    );
  }

  if (step === 'product_preview') {
    return (
      <StepCard title="Add Product" onBack={() => setStep('building')}>
        <div className="space-y-4">
          <EcomProductSummary
            product={scannedProduct}
            warnings={scanWarnings}
            suggestion={suggestedManufactured}
            onUseSuggestion={useSuggestedManufactured}
          />

          <div className="bg-[#0e131d] border border-[#1e293b] rounded-xl p-4">
            <p className="text-sm font-semibold text-slate-200 mb-3">Quantity</p>
            <div className="flex items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => setQuantity(Math.max(1, quantity - 1))}
                aria-label="Decrease quantity"
                className="w-12 h-12 rounded-xl bg-[#131926] border border-[#1e293b] text-white hover:bg-[#1e2740] flex items-center justify-center active:scale-95 transition"
              >
                <Minus className="w-5 h-5" />
              </button>
              <span className="text-3xl font-bold text-white w-16 text-center tabular-nums">
                {quantity}
              </span>
              <button
                type="button"
                onClick={() => setQuantity(quantity + 1)}
                aria-label="Increase quantity"
                className="w-12 h-12 rounded-xl bg-[#131926] border border-[#1e293b] text-white hover:bg-[#1e2740] flex items-center justify-center active:scale-95 transition"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={addProduct}
            disabled={savingItem}
            className="w-full min-h-[48px] bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-semibold py-3.5 rounded-xl flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
          >
            {savingItem ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <PackagePlus className="w-5 h-5" />
            )}
            {savingItem ? 'Adding...' : 'Add to Order'}
          </button>
        </div>
      </StepCard>
    );
  }

  if (step === 'select_packer') {
    return (
      <StepCard title="Assign Packer" onBack={() => setStep('building')}>
        <div className="space-y-4">
          <div className="flex items-center justify-center gap-2.5 py-1">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5 text-cyan-400" />
            </div>
            <p className="text-sm font-medium text-slate-300">Choose a packer</p>
          </div>

          {packerLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
            </div>
          ) : packers.length === 0 ? (
            <p className="text-center text-xs text-slate-400 py-4">
              No packers yet. Add one below or skip.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {packers.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={assigningPacker}
                  onClick={() => selectPacker(p)}
                  className="min-h-[48px] bg-[#0e131d] rounded-xl py-3 px-3 font-semibold text-sm text-white border border-[#1e293b] hover:border-cyan-400 hover:bg-cyan-500/10 active:scale-[0.98] transition break-words disabled:opacity-50"
                >
                  {p.name}
                </button>
              ))}
            </div>
          )}

          <div className="bg-[#0e131d] border border-[#1e293b] rounded-xl p-4 space-y-2.5">
            <p className="text-xs font-semibold text-slate-400 uppercase">Add packer</p>
            <div className="flex gap-2">
              <input
                type="text"
                value={newPackerName}
                onChange={(e) => setNewPackerName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addPacker();
                  }
                }}
                placeholder="e.g. P1"
                className="flex-1 min-w-0 min-h-[44px] px-3 py-2.5 rounded-xl bg-[#0a0e17] border border-[#1e293b] text-slate-100 placeholder:text-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
              />
              <button
                type="button"
                onClick={addPacker}
                disabled={addingPacker || !newPackerName.trim()}
                className="min-h-[44px] px-4 shrink-0 rounded-xl bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-semibold text-sm flex items-center gap-1.5 disabled:opacity-50 transition"
              >
                <UserPlus className="w-4 h-4" />
                {addingPacker ? '...' : 'Add'}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSkipDialogOpen(true)}
            className="w-full min-h-[44px] text-slate-400 hover:text-slate-200 font-medium py-2.5 text-sm transition"
          >
            Skip assignment
          </button>
        </div>

        <EcomSkipPackerDialog
          open={skipDialogOpen}
          busy={skipping}
          onOpenChange={setSkipDialogOpen}
          onConfirm={confirmSkip}
        />
      </StepCard>
    );
  }

  if (step === 'done') {
    return (
      <StepCard title="Order Built" onBack={resetFlow}>
        <div className="flex flex-col items-center justify-center py-8 sm:py-10 text-center">
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mb-4">
            <CheckCircle2 className="w-9 h-9 sm:w-10 sm:h-10 text-emerald-400" />
          </div>
          <h3 className="text-xl font-bold text-white">Order Complete</h3>
          <p className="text-sm text-slate-300 mt-1 break-all">
            <span className="font-semibold font-mono text-cyan-300">{order?.order_code}</span> ·{' '}
            {items.length} item{items.length !== 1 ? 's' : ''}
          </p>
          <p className="text-sm text-slate-400 mt-1">
            Packer: <span className="font-semibold text-white">{order?.packer_name || 'Unassigned'}</span>
          </p>
          <button
            type="button"
            onClick={resetFlow}
            className="mt-6 w-full max-w-xs min-h-[48px] bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-semibold py-3.5 rounded-xl active:scale-[0.98] transition"
          >
            Build New Order
          </button>
        </div>
      </StepCard>
    );
  }

  return null;
}
