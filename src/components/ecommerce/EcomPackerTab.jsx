import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  ScanLine,
  CheckCircle2,
  Package,
  AlertCircle,
  PackageCheck,
  Users,
  ArrowLeft,
  Loader2,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { actingUserName, isEffectiveAdmin } from '@/lib/permissions';
import { logHistory } from '@/lib/historyLog';
import { ecommerceService } from '@/services/ecommerceService';
import EcomScanPad from './EcomScanPad';
import { PlatformBadge } from './EcomRecordsTable';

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

export default function EcomPackerTab() {
  const { user } = useAuth();
  const actorName = actingUserName(user);
  const isAdmin = isEffectiveAdmin(user);

  const [step, setStep] = useState('idle');
  const [order, setOrder] = useState(null);
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const [packing, setPacking] = useState(false);
  const [packers, setPackers] = useState([]);
  const [packersError, setPackersError] = useState('');

  useEffect(() => {
    ecommerceService
      .listPackers()
      .then((list) => {
        setPackers(list);
        setPackersError('');
      })
      .catch((err) => {
        const msg = err?.message || 'Failed to load packers.';
        setPackersError(msg);
        toast.error(msg);
      });
  }, []);

  const handleOrderScan = async (code) => {
    setError('');
    setPacking(true);
    try {
      const existing = await ecommerceService.findActiveOrderByCode(code);
      if (!existing) {
        setError('Order not found. Build this order first.');
        return;
      }
      const orderItems = await ecommerceService.listOrderItems(existing.id);
      setOrder(existing);
      setItems(orderItems);
      setStep('reviewing');
    } catch (err) {
      setError(err?.message || 'Failed to load order.');
    } finally {
      setPacking(false);
    }
  };

  const markPacked = async () => {
    if (!order || packing) return;
    if (packersError && order.packer_name && !isAdmin) {
      const msg = 'Cannot verify packer assignment because packer list failed to load. Please refresh.';
      setError(msg);
      toast.error(msg);
      return;
    }
    setPacking(true);
    setError('');
    try {
      const updated = await ecommerceService.markOrderPacked(order.id, {
        packer_id: user?.id || null,
        ...(order.packer_name ? {} : { packer_name: myPackerName || actorName }),
      });
      setOrder(updated);
      setStep('done');
      toast.success(`Order ${order.order_code} marked as packed.`);
      logHistory({
        user,
        module: 'E-commerce Fulfillment',
        action: 'Verified',
        entity: 'EcomOrder',
        recordId: updated.id,
        details: `Packed order ${order.order_code} (${order.platform || '—'}, ${items.length} item${items.length === 1 ? '' : 's'}) · Packer: ${updated.packer_name || myPackerName || actorName}`,
        oldValue: order.status || 'building',
        newValue: 'packed',
      });
    } catch (err) {
      const msg = err?.message || 'Failed to mark order as packed.';
      setError(msg);
      toast.error(msg);
    } finally {
      setPacking(false);
    }
  };

  const resetFlow = () => {
    setOrder(null);
    setItems([]);
    setError('');
    setStep('idle');
  };

  const myPackerName = (() => {
    if (!user || !packers.length) return null;
    const byId = packers.find((p) => p.user_id && p.user_id === user.id);
    if (byId) return byId.name;
    const myName = (user.full_name || user.name || '').trim().toLowerCase();
    if (!myName) return null;
    const byName = packers.find((p) => p.name.trim().toLowerCase() === myName);
    return byName ? byName.name : null;
  })();

  const assignmentMismatch =
    !!order?.packer_name && !!myPackerName && order.packer_name !== myPackerName && !isAdmin;

  if (step === 'idle') {
    return (
      <StepCard title="Pack Orders">
        <div className="flex flex-col items-center justify-center py-10 text-center">
          <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mb-3">
            <ScanLine className="w-7 h-7 text-emerald-400" />
          </div>
          <h3 className="text-lg font-bold text-white">Scan Order QR</h3>
          {error && (
            <div className="mt-4 w-full max-w-xs bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm rounded-xl p-3 flex items-center gap-2 text-left">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              setError('');
              setStep('scanning');
            }}
            className="mt-5 w-full max-w-xs min-h-[48px] bg-emerald-600 hover:bg-emerald-500 text-white font-semibold py-3 rounded-xl flex items-center justify-center gap-2 active:scale-[0.98] transition"
          >
            <ScanLine className="w-5 h-5" />
            Start Scanning
          </button>
        </div>
      </StepCard>
    );
  }

  if (step === 'scanning') {
    return (
      <StepCard title="Scan Order QR" onBack={() => setStep('idle')}>
        <div className="space-y-4">
          <EcomScanPad
            onScan={handleOrderScan}
            readyText="Ready to scan order QR"
            manualLabel="Manual entry"
            manualPlaceholder="Order number"
          />
          {error && (
            <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm rounded-xl p-3 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {packing && (
            <p className="text-center text-sm text-slate-400 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
              Loading order...
            </p>
          )}
        </div>
      </StepCard>
    );
  }

  if (step === 'reviewing') {
    return (
      <StepCard title={`Order: ${order?.order_code}`} onBack={resetFlow}>
        <div className="space-y-4">
          {order.status === 'packed' && (
            <div className="bg-emerald-500/15 border border-emerald-500/30 rounded-xl p-3 flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0" />
              <p className="text-sm text-emerald-300">
                Already packed by {order.packer_name || 'Unknown'}
              </p>
            </div>
          )}

          <div className="bg-[#0e131d] border border-[#1e293b] rounded-xl p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-slate-400">Order Code</p>
                <p className="font-bold font-mono text-base text-white mt-0.5 break-all">{order?.order_code}</p>
                <div className="mt-1.5">
                  <PlatformBadge platform={order?.platform} />
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-xs text-slate-400">Items</p>
                <p className="font-bold text-2xl text-emerald-300 tabular-nums">{items.length}</p>
              </div>
            </div>
            {order.runner_name && (
              <p className="text-xs text-slate-400 mt-2.5">Built by {order.runner_name}</p>
            )}
          </div>

          {order.packer_name && (
            <div
              className={`rounded-xl p-3 flex items-center gap-2 border ${
                assignmentMismatch
                  ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                  : 'bg-cyan-500/10 border-cyan-500/30 text-cyan-300'
              }`}
            >
              <Users className="w-4 h-4 flex-shrink-0" />
              <p className="text-sm">
                {assignmentMismatch
                  ? `Assigned to ${order.packer_name} — not you`
                  : `Assigned to ${order.packer_name}`}
              </p>
            </div>
          )}

          {error && (
            <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm rounded-xl p-3 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Items to Verify
            </p>
            {items.length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-6">No items in this order.</p>
            ) : (
              items.map((item) => (
                <div
                  key={item.id}
                  className="bg-[#0e131d] border border-[#1e293b] rounded-xl p-3.5 flex items-center gap-3"
                >
                  <div className="w-9 h-9 rounded-lg bg-emerald-500/15 flex items-center justify-center flex-shrink-0">
                    <Package className="w-4 h-4 text-emerald-400" />
                  </div>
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
                </div>
              ))
            )}
          </div>

          {order.status !== 'packed' && (
            <button
              type="button"
              onClick={markPacked}
              disabled={packing || assignmentMismatch}
              className="w-full min-h-[48px] bg-emerald-600 hover:bg-emerald-500 text-white font-semibold py-3.5 rounded-xl flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
            >
              <PackageCheck className="w-5 h-5" />
              {packing ? 'Marking...' : 'Mark as Packed'}
            </button>
          )}
          <button
            type="button"
            onClick={resetFlow}
            className="w-full min-h-[44px] text-slate-400 hover:text-slate-200 font-medium py-2.5 text-sm transition"
          >
            Pack Another Order
          </button>
        </div>
      </StepCard>
    );
  }

  if (step === 'done') {
    return (
      <StepCard title="Order Packed" onBack={resetFlow}>
        <div className="flex flex-col items-center justify-center py-8 sm:py-10 text-center">
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mb-4">
            <CheckCircle2 className="w-9 h-9 sm:w-10 sm:h-10 text-emerald-400" />
          </div>
          <h3 className="text-xl font-bold text-white">Packed</h3>
          <p className="text-sm font-semibold font-mono text-emerald-300 mt-1 break-all">
            {order?.order_code}
          </p>
          <p className="text-xs text-slate-400 mt-1.5">Packed by {actorName || 'User'}</p>
          <button
            type="button"
            onClick={resetFlow}
            className="mt-6 w-full max-w-xs min-h-[48px] bg-emerald-600 hover:bg-emerald-500 text-white font-semibold py-3.5 rounded-xl active:scale-[0.98] transition"
          >
            Pack Another Order
          </button>
        </div>
      </StepCard>
    );
  }

  return null;
}
