import React, { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Search,
  Filter,
  Download,
  ChevronDown,
  ChevronUp,
  Package,
  X,
  Loader2,
  Trash2,
  AlertCircle,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { base44 } from '@/api/base44Client';
import { actingUserName } from '@/lib/permissions';
import { logHistory } from '@/lib/historyLog';
import { ecommerceService } from '@/services/ecommerceService';
import { formatDateTime, todayLocalDateStr } from '@/lib/ecomTimezone';
import EcomRecordsTable, { OrderStatusBadge, PlatformBadge } from './EcomRecordsTable';
import EcomHighlightText from './EcomHighlightText';
import EcomPagination from './EcomPagination';

const PAGE_SIZE = 100;

export default function EcomRecordsTab({ canDelete, canViewDeleted, onOpenDeleted }) {
  const { user } = useAuth();
  const actorName = actingUserName(user);

  const [orders, setOrders] = useState([]);
  const [items, setItems] = useState({});
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [expandedOrder, setExpandedOrder] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [filters, setFilters] = useState({
    orderCode: '',
    batchNumber: '',
    month: '',
    startDate: '',
    endDate: '',
  });
  const [debouncedFilters, setDebouncedFilters] = useState(filters);
  const requestIdRef = useRef(0);

  useEffect(() => {
    const textChanged =
      filters.orderCode !== debouncedFilters.orderCode ||
      filters.batchNumber !== debouncedFilters.batchNumber;
    if (!textChanged) {
      setDebouncedFilters(filters);
      return undefined;
    }
    const timer = setTimeout(() => {
      setDebouncedFilters(filters);
    }, 300);
    return () => clearTimeout(timer);
  }, [filters, debouncedFilters.orderCode, debouncedFilters.batchNumber]);

  const loadPage = useCallback(
    async (p) => {
      const reqId = ++requestIdRef.current;
      setLoading(true);
      setError('');
      try {
        const res = await ecommerceService.queryActiveOrdersPage(debouncedFilters, p, PAGE_SIZE);
        if (reqId !== requestIdRef.current) return;
        setOrders(res.orders);
        setItems(res.itemsByOrderId);
        setHasNext(res.hasNext);
      } catch (err) {
        if (reqId !== requestIdRef.current) return;
        setError(err?.message || 'Failed to load order records.');
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [debouncedFilters]
  );

  useEffect(() => {
    loadPage(page);
  }, [page, loadPage]);

  useEffect(() => {
    let timer = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loadPage(page), 400);
    };
    const u1 = base44.entities.EcomOrder.subscribe(schedule);
    const u2 = base44.entities.EcomOrderItem.subscribe(schedule);
    return () => {
      if (timer) clearTimeout(timer);
      u1?.();
      u2?.();
    };
  }, [page, loadPage]);

  const updateFilter = (patch) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(1);
  };

  const hasActiveFilters =
    filters.orderCode || filters.batchNumber || filters.month || filters.startDate || filters.endDate;

  const clearFilters = () => {
    setFilters({ orderCode: '', batchNumber: '', month: '', startDate: '', endDate: '' });
    setPage(1);
  };

  const handleDelete = async (orderId) => {
    if (
      !window.confirm(
        'Delete this order? It will be moved to Recently Deleted and can be restored.'
      )
    ) {
      return;
    }
    const targetOrder = orders.find((o) => o.id === orderId);
    setDeletingId(orderId);
    try {
      await ecommerceService.softDeleteOrder(orderId, actorName);
      setExpandedOrder(null);
      toast.success('Order moved to Recently Deleted.');
      logHistory({
        user,
        module: 'E-commerce Fulfillment',
        action: 'Deleted',
        entity: 'EcomOrder',
        recordId: orderId,
        details: `Moved order ${targetOrder?.order_code || orderId} (${targetOrder?.platform || '—'}) to Recently Deleted`,
        oldValue: targetOrder?.status || 'active',
        newValue: 'deleted',
      });
      if (orders.length <= 1 && page > 1) {
        setPage((p) => Math.max(1, p - 1));
      } else {
        await loadPage(page);
      }
    } catch (err) {
      toast.error(err?.message || 'Failed to delete order.');
    } finally {
      setDeletingId(null);
    }
  };

  const exportCSV = async () => {
    setExporting(true);
    try {
      const { orders: all, itemsByOrderId: grouped } = await ecommerceService.exportActiveOrders(
        filters
      );
      const rows = [];
      all.forEach((order) => {
        const orderItems = grouped[order.id] || [];
        const baseInfo = {
          order_code: order.order_code,
          status: order.status,
          platform: order.platform || '',
          runner: order.runner_name || '',
          packer: order.packer_name || '',
          created_date: formatDateTime(order.created_at),
          packed_date: order.packed_date ? formatDateTime(order.packed_date) : '',
        };
        if (orderItems.length === 0) {
          rows.push({
            ...baseInfo,
            item_name: '',
            batch_number: '',
            expiry_date: '',
            quantity: '',
          });
        } else {
          orderItems.forEach((item) => {
            rows.push({
              ...baseInfo,
              item_name: item.item_name,
              batch_number: item.batch_number,
              expiry_date: item.expiry_date,
              quantity: item.quantity,
            });
          });
        }
      });

      const headers = [
        'order_code',
        'status',
        'platform',
        'runner',
        'packer',
        'created_date',
        'packed_date',
        'item_name',
        'batch_number',
        'expiry_date',
        'quantity',
      ];
      const csv = [
        headers.join(','),
        ...rows.map((row) =>
          headers.map((h) => `"${String(row[h] ?? '').replace(/"/g, '""')}"`).join(',')
        ),
      ].join('\n');

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ecom_orders_export_${todayLocalDateStr()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${rows.length} row(s).`);
    } catch (err) {
      toast.error(err?.message || 'Failed to export CSV.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-[#111827] border border-[#1e293b] p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">Order Records</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Page {page} · {orders.length} order{orders.length !== 1 ? 's' : ''}
              {hasActiveFilters ? ' (filtered)' : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canViewDeleted && onOpenDeleted && (
              <button
                type="button"
                onClick={onOpenDeleted}
                className="min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-lg bg-[#131926] border border-[#1e293b] text-rose-400 hover:bg-rose-500/15 text-xs font-medium flex items-center gap-1.5 transition"
                title="Recently Deleted"
              >
                <Trash2 className="w-4 h-4" />
                <span>Deleted</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              className={`min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition ${
                showFilters || hasActiveFilters
                  ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                  : 'bg-[#131926] border-[#1e293b] text-slate-300 hover:text-white'
              }`}
            >
              <Filter className="w-4 h-4" />
              Filters
            </button>
            <button
              type="button"
              onClick={exportCSV}
              disabled={loading || exporting}
              className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-lg bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-xs font-medium flex items-center gap-1.5 disabled:opacity-50 transition"
            >
              {exporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              Export CSV
            </button>
          </div>
        </div>

        {showFilters && (
          <div className="mt-4 pt-4 border-t border-[#1e293b] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-400">Order Code</label>
              <div className="relative mt-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                <input
                  type="text"
                  value={filters.orderCode}
                  onChange={(e) => updateFilter({ orderCode: e.target.value })}
                  placeholder="Order code..."
                  className="w-full min-h-[44px] sm:min-h-[38px] pl-9 pr-3 py-2 rounded-lg bg-[#0a0e17] border border-[#1e293b] text-slate-100 placeholder:text-slate-500 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-400">Batch Number</label>
              <div className="relative mt-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                <input
                  type="text"
                  value={filters.batchNumber}
                  onChange={(e) => updateFilter({ batchNumber: e.target.value })}
                  placeholder="Exact batch..."
                  className="w-full min-h-[44px] sm:min-h-[38px] pl-9 pr-3 py-2 rounded-lg bg-[#0a0e17] border border-[#1e293b] text-slate-100 placeholder:text-slate-500 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-400">Month</label>
              <input
                type="month"
                value={filters.month}
                onChange={(e) => updateFilter({ month: e.target.value })}
                className="w-full min-h-[44px] sm:min-h-[38px] mt-1 px-3 py-2 rounded-lg bg-[#0a0e17] border border-[#1e293b] text-slate-100 text-sm"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-slate-400">From</label>
              <input
                type="date"
                value={filters.startDate}
                onChange={(e) => updateFilter({ startDate: e.target.value })}
                className="w-full min-h-[44px] sm:min-h-[38px] mt-1 px-3 py-2 rounded-lg bg-[#0a0e17] border border-[#1e293b] text-slate-100 text-sm"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-slate-400">To</label>
              <input
                type="date"
                value={filters.endDate}
                onChange={(e) => updateFilter({ endDate: e.target.value })}
                className="w-full min-h-[44px] sm:min-h-[38px] mt-1 px-3 py-2 rounded-lg bg-[#0a0e17] border border-[#1e293b] text-slate-100 text-sm"
              />
            </div>

            {hasActiveFilters && (
              <div className="sm:col-span-2 lg:col-span-5 flex justify-end">
                <button
                  type="button"
                  onClick={clearFilters}
                  className="min-h-[40px] px-2.5 text-xs text-rose-400 hover:text-rose-300 font-medium flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  Clear Filters
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-4 flex items-center gap-2 text-sm text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="w-8 h-8 text-cyan-400 animate-spin" />
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-xl bg-[#111827] border border-[#1e293b] text-center py-16 text-slate-400">
          <Package className="w-12 h-12 mx-auto mb-3 opacity-30" />
          <p className="text-sm">No orders found</p>
        </div>
      ) : (
        <>
          <EcomRecordsTable
            orders={orders}
            items={items}
            expandedOrder={expandedOrder}
            onToggle={(id) => setExpandedOrder(id)}
            canDelete={canDelete}
            deletingId={deletingId}
            onDelete={handleDelete}
            orderCodeQuery={filters.orderCode}
            batchNumberQuery={filters.batchNumber}
          />

          <div className="grid grid-cols-1 gap-3 lg:hidden">
            {orders.map((order) => {
              const orderItems = items[order.id] || [];
              const isExpanded = expandedOrder === order.id;
              return (
                <div
                  key={order.id}
                  className="bg-[#111827] border border-[#1e293b] rounded-xl overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedOrder(isExpanded ? null : order.id)}
                    className="w-full p-4 flex items-start justify-between gap-3 text-left"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-semibold font-mono text-sm text-white break-all">
                          <EcomHighlightText text={order.order_code} query={filters.orderCode} />
                        </p>
                        <OrderStatusBadge status={order.status} />
                        <PlatformBadge platform={order.platform} />
                      </div>
                      <p className="text-xs text-slate-400 mt-1.5">
                        {formatDateTime(order.created_at)}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-slate-400">
                        {order.runner_name && <span>Runner: {order.runner_name}</span>}
                        <span>Packer: {order.packer_name || 'Unassigned'}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                      <span className="text-xs text-slate-400 whitespace-nowrap">{orderItems.length} items</span>
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-slate-400" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-400" />
                      )}
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="border-t border-[#1e293b] p-3.5 space-y-2.5 bg-[#0b101b]">
                      {orderItems.length === 0 ? (
                        <p className="text-xs text-slate-400 text-center py-2">No items</p>
                      ) : (
                        orderItems.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center gap-3 p-3 bg-[#111827] border border-[#1e293b] rounded-lg"
                          >
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-white break-words leading-snug">
                                {item.item_name}
                              </p>
                              <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 mt-1 text-xs text-slate-400">
                                {item.batch_number && (
                                  <span className="font-mono">
                                    Batch:{' '}
                                    <EcomHighlightText
                                      text={item.batch_number}
                                      query={filters.batchNumber}
                                    />
                                  </span>
                                )}
                                {item.expiry_date && <span className="whitespace-nowrap">Exp: {item.expiry_date}</span>}
                              </div>
                            </div>
                            <span className="px-2.5 py-1 rounded bg-cyan-500/15 text-cyan-300 font-semibold text-sm shrink-0 tabular-nums">
                              ×{item.quantity}
                            </span>
                          </div>
                        ))
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDelete(order.id)}
                          disabled={deletingId === order.id}
                          className="w-full min-h-[44px] mt-2 py-2.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 text-sm font-medium hover:bg-rose-500/25 transition flex items-center justify-center gap-2 disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4" />
                          {deletingId === order.id ? 'Deleting...' : 'Delete Order'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {!loading && (orders.length > 0 || page > 1 || hasNext) && (
        <EcomPagination
          page={page}
          hasNext={hasNext}
          hasPrev={page > 1}
          loading={loading}
          onPageChange={setPage}
        />
      )}
    </div>
  );
}
