import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Loader2,
  TrendingUp,
  Package,
  Boxes,
  UserCheck,
  PackageCheck,
  Coins,
  Wallet,
  AlertCircle,
} from 'lucide-react';
import { ecommerceService } from '@/services/ecommerceService';
import { todayLocalDateStr } from '@/lib/ecomTimezone';

const formatMoney = (n) =>
  'RM ' + (Number(n) || 0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export default function EcomAnalysisTab() {
  const [orders, setOrders] = useState([]);
  const [items, setItems] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filterType, setFilterType] = useState('month');
  const [month, setMonth] = useState(todayLocalDateStr().slice(0, 7));
  const [date, setDate] = useState(todayLocalDateStr());
  const [platform, setPlatform] = useState('all');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await ecommerceService.getAnalysisData({ filterType, month, date });
      setOrders(res.orders);
      setItems(res.items);
      setProducts(res.products);
    } catch (err) {
      setError(err?.message || 'Failed to load analysis data.');
    } finally {
      setLoading(false);
    }
  }, [filterType, month, date]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const stats = useMemo(() => {
    const normKey = (v) => String(v || '').trim().toLowerCase();
    const productByExact = {};
    const productByNorm = {};
    products.forEach((p) => {
      productByExact[p.item_name] = p;
      const key = normKey(p.item_name);
      if (key && !productByNorm[key]) productByNorm[key] = p;
    });
    const lookupProduct = (name) => productByExact[name] || productByNorm[normKey(name)] || null;

    const filteredOrders =
      platform === 'all' ? orders : orders.filter((o) => o.platform === platform);
    const orderMap = {};
    filteredOrders.forEach((o) => {
      orderMap[o.id] = o;
    });

    const filteredItems = items.filter((i) => !!orderMap[i.order_id]);

    const revenue = filteredItems.reduce((sum, item) => {
      const order = orderMap[item.order_id];
      const prod = lookupProduct(item.item_name);
      const price =
        order?.platform === 'TIKTOK'
          ? prod?.tiktok_price || 0
          : prod?.shopee_price || 0;
      return sum + (item.quantity || 0) * price;
    }, 0);

    const totalCost = filteredItems.reduce((sum, item) => {
      const prod = lookupProduct(item.item_name);
      return sum + (item.quantity || 0) * (prod?.cost || 0);
    }, 0);
    const profit = revenue - totalCost;
    const totalItems = filteredItems.reduce((sum, item) => sum + (item.quantity || 0), 0);

    const packerMap = {};
    filteredOrders.forEach((o) => {
      if (o.packer_name) {
        if (!packerMap[o.packer_name]) packerMap[o.packer_name] = { orders: 0, items: 0 };
        packerMap[o.packer_name].orders += 1;
      }
    });
    filteredItems.forEach((item) => {
      const order = orderMap[item.order_id];
      if (order?.packer_name && packerMap[order.packer_name]) {
        packerMap[order.packer_name].items += item.quantity || 0;
      }
    });

    const runnerMap = {};
    filteredOrders.forEach((o) => {
      if (o.runner_name) {
        if (!runnerMap[o.runner_name]) runnerMap[o.runner_name] = { orders: 0, items: 0 };
        runnerMap[o.runner_name].orders += 1;
      }
    });
    filteredItems.forEach((item) => {
      if (item.runner_name) {
        if (!runnerMap[item.runner_name]) runnerMap[item.runner_name] = { orders: 0, items: 0 };
        runnerMap[item.runner_name].items += item.quantity || 0;
      }
    });

    return {
      revenue,
      totalCost,
      profit,
      totalOrders: filteredOrders.length,
      totalItems,
      packers: Object.entries(packerMap)
        .map(([name, s]) => ({ name, ...s }))
        .sort((a, b) => b.orders - a.orders),
      runners: Object.entries(runnerMap)
        .map(([name, s]) => ({ name, ...s }))
        .sort((a, b) => b.orders - a.orders),
    };
  }, [orders, items, products, platform]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-[#111827] border border-[#1e293b] p-4 grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-4">
        <div>
          <label className="text-xs font-medium text-slate-400">Period</label>
          <div className="grid grid-cols-2 gap-2 mt-1.5">
            {[
              { key: 'month', label: 'By Month' },
              { key: 'date', label: 'By Date' },
            ].map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setFilterType(opt.key)}
                className={`min-h-[44px] sm:min-h-[38px] py-2 rounded-lg text-xs font-medium border transition ${
                  filterType === opt.key
                    ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                    : 'bg-[#0a0e17] border-[#1e293b] text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="text-xs font-medium text-slate-400">
            {filterType === 'month' ? 'Month' : 'Date'}
          </label>
          {filterType === 'month' ? (
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="w-full min-h-[44px] sm:min-h-[38px] mt-1.5 px-3 py-2 rounded-lg bg-[#0a0e17] border border-[#1e293b] text-slate-100 text-sm"
            />
          ) : (
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full min-h-[44px] sm:min-h-[38px] mt-1.5 px-3 py-2 rounded-lg bg-[#0a0e17] border border-[#1e293b] text-slate-100 text-sm"
            />
          )}
        </div>

        <div>
          <label className="text-xs font-medium text-slate-400">Platform</label>
          <div className="grid grid-cols-3 gap-2 mt-1.5">
            {[
              { key: 'all', label: 'Overall' },
              { key: 'SHOPEE', label: 'Shopee' },
              { key: 'TIKTOK', label: 'TikTok' },
            ].map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setPlatform(opt.key)}
                className={`min-h-[44px] sm:min-h-[38px] py-2 rounded-lg text-xs font-medium border transition ${
                  platform === opt.key
                    ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                    : 'bg-[#0a0e17] border-[#1e293b] text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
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
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
            <div className="rounded-xl bg-[#2563eb]/20 border border-[#3b82f6]/40 p-4">
              <div className="flex items-center gap-2 text-blue-300 text-xs font-medium">
                <TrendingUp className="w-4 h-4 shrink-0" />
                Sales
              </div>
              <p className="text-xl sm:text-2xl font-bold text-white mt-1.5 tabular-nums break-words">
                {formatMoney(stats.revenue)}
              </p>
            </div>

            <div className="rounded-xl bg-[#111827] border border-[#1e293b] p-4">
              <div className="flex items-center gap-2 text-amber-400 text-xs font-medium">
                <Coins className="w-4 h-4 shrink-0" />
                Cost
              </div>
              <p className="text-xl sm:text-2xl font-bold text-white mt-1.5 tabular-nums break-words">
                {formatMoney(stats.totalCost)}
              </p>
            </div>

            <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/35 p-4">
              <div className="flex items-center gap-2 text-emerald-300 text-xs font-medium">
                <Wallet className="w-4 h-4 shrink-0" />
                Profit
              </div>
              <p className="text-xl sm:text-2xl font-bold text-emerald-200 mt-1.5 tabular-nums break-words">
                {formatMoney(stats.profit)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <div className="rounded-xl bg-[#111827] border border-[#1e293b] p-3.5 sm:p-4 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs text-slate-400">Orders</p>
                <p className="text-xl sm:text-2xl font-bold text-white mt-0.5 tabular-nums">
                  {stats.totalOrders}
                </p>
              </div>
              <Package className="w-6 h-6 text-cyan-400/70 shrink-0" />
            </div>
            <div className="rounded-xl bg-[#111827] border border-[#1e293b] p-3.5 sm:p-4 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs text-slate-400">Total Units</p>
                <p className="text-xl sm:text-2xl font-bold text-white mt-0.5 tabular-nums">
                  {stats.totalItems}
                </p>
              </div>
              <Boxes className="w-6 h-6 text-cyan-400/70 shrink-0" />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#111827] border border-[#1e293b] rounded-xl overflow-hidden">
              <div className="flex items-center gap-2 px-4 py-3 border-b border-[#1e293b]">
                <PackageCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <h3 className="text-sm font-semibold text-white">Packer Performance</h3>
              </div>
              {stats.packers.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-8">
                  No activity in this period
                </p>
              ) : (
                <div>
                  <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] gap-2 px-4 py-2 bg-[#0e131d] text-xs font-semibold text-slate-400 uppercase">
                    <span>Name</span>
                    <span className="text-right whitespace-nowrap">Orders</span>
                    <span className="text-right whitespace-nowrap">Units</span>
                  </div>
                  {stats.packers.map((p) => (
                    <div
                      key={p.name}
                      className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] gap-2 px-4 py-2.5 border-t border-[#1e293b] text-sm"
                    >
                      <span className="font-medium text-slate-100 truncate">{p.name}</span>
                      <span className="text-right text-emerald-300 font-semibold tabular-nums whitespace-nowrap">
                        {p.orders}
                      </span>
                      <span className="text-right text-slate-200 tabular-nums whitespace-nowrap">{p.items}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-[#111827] border border-[#1e293b] rounded-xl overflow-hidden">
              <div className="flex items-center gap-2 px-4 py-3 border-b border-[#1e293b]">
                <UserCheck className="w-4 h-4 text-cyan-400 shrink-0" />
                <h3 className="text-sm font-semibold text-white">Runner Performance</h3>
              </div>
              {stats.runners.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-8">
                  No activity in this period
                </p>
              ) : (
                <div>
                  <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] gap-2 px-4 py-2 bg-[#0e131d] text-xs font-semibold text-slate-400 uppercase">
                    <span>Name</span>
                    <span className="text-right whitespace-nowrap">Orders</span>
                    <span className="text-right whitespace-nowrap">Units</span>
                  </div>
                  {stats.runners.map((r) => (
                    <div
                      key={r.name}
                      className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] gap-2 px-4 py-2.5 border-t border-[#1e293b] text-sm"
                    >
                      <span className="font-medium text-slate-100 truncate">{r.name}</span>
                      <span className="text-right text-cyan-300 font-semibold tabular-nums whitespace-nowrap">
                        {r.orders}
                      </span>
                      <span className="text-right text-slate-200 tabular-nums whitespace-nowrap">{r.items}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
