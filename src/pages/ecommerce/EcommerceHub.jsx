import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { effectiveModuleKeys, isEffectiveAdmin } from '@/lib/permissions';
import { lazyWithRetry } from '@/lib/lazyWithRetry';

const EcomRunnerTab = lazyWithRetry(() => import('@/components/ecommerce/EcomRunnerTab'));
const EcomPackerTab = lazyWithRetry(() => import('@/components/ecommerce/EcomPackerTab'));
const EcomRecordsTab = lazyWithRetry(() => import('@/components/ecommerce/EcomRecordsTab'));
const EcomPriceEntryTab = lazyWithRetry(() => import('@/components/ecommerce/EcomPriceEntryTab'));
const EcomAnalysisTab = lazyWithRetry(() => import('@/components/ecommerce/EcomAnalysisTab'));
const EcomDeletedTab = lazyWithRetry(() => import('@/components/ecommerce/EcomDeletedTab'));

export default function EcommerceHub() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const access = useMemo(() => {
    const admin = isEffectiveAdmin(user);
    const effective = effectiveModuleKeys(user);
    const hasCore = admin || effective.includes('ecommerce');
    const cost = admin || effective.includes('ecommerce_cost');
    const deleted = admin || effective.includes('ecommerce_deleted');

    return {
      admin,
      runner: hasCore || effective.includes('ecommerce_runner'),
      packer: hasCore || effective.includes('ecommerce_packer'),
      records: hasCore || effective.includes('ecommerce_records'),
      prices: hasCore || effective.includes('ecommerce_prices') || cost,
      cost,
      analysis: admin || effective.includes('ecommerce_analysis'),
      deleted,
      canDeleteOrder: admin || deleted,
    };
  }, [user]);

  const availableTabs = useMemo(() => {
    const list = [];
    if (access.runner) list.push({ key: 'runner', label: 'Build Order' });
    if (access.packer) list.push({ key: 'packer', label: 'Pack Orders' });
    if (access.records) list.push({ key: 'records', label: 'Records' });
    if (access.prices) list.push({ key: 'prices', label: 'Price Entry' });
    if (access.analysis) list.push({ key: 'analysis', label: 'Analysis' });
    if (access.deleted) list.push({ key: 'deleted', label: 'Recently Deleted' });
    return list;
  }, [access]);

  const availableKeys = useMemo(() => availableTabs.map((t) => t.key), [availableTabs]);
  const defaultTab = availableKeys[0] || '';
  const requestedTab = searchParams.get('tab');

  const [tab, setTab] = useState(() =>
    requestedTab && availableKeys.includes(requestedTab) ? requestedTab : defaultTab
  );

  useEffect(() => {
    if (requestedTab && availableKeys.includes(requestedTab)) {
      if (requestedTab !== tab) setTab(requestedTab);
    } else if (!availableKeys.includes(tab)) {
      setTab(defaultTab);
    }
  }, [requestedTab, availableKeys, tab, defaultTab]);

  const handleTabChange = (nextTab) => {
    if (!availableKeys.includes(nextTab)) return;
    setTab(nextTab);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tab', nextTab);
    setSearchParams(nextParams, { replace: true });
  };

  return (
    <div className="min-h-screen bg-[#0a0e17] text-white p-4 sm:p-6 w-full space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg sm:text-xl font-semibold text-white">E-commerce</h2>
      </div>

      <div className="-mx-4 px-4 sm:mx-0 sm:px-0 flex items-center gap-4 sm:gap-6 overflow-x-auto no-scrollbar border-b border-[#efd5b6]">
        {availableTabs.map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleTabChange(item.key)}
              className={`min-h-[44px] py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 inline-flex items-center ${
                active
                  ? 'border-cyan-400 text-cyan-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <Suspense
        fallback={
          <div className="py-12 flex items-center justify-center text-sm text-slate-400">
            Loading module...
          </div>
        }
      >
        {tab === 'runner' && access.runner && <EcomRunnerTab />}
        {tab === 'packer' && access.packer && <EcomPackerTab />}
        {tab === 'records' && access.records && (
          <EcomRecordsTab
            canDelete={access.canDeleteOrder}
            canViewDeleted={access.deleted}
            onOpenDeleted={() => handleTabChange('deleted')}
          />
        )}
        {tab === 'prices' && access.prices && <EcomPriceEntryTab canViewCost={access.cost} />}
        {tab === 'analysis' && access.analysis && <EcomAnalysisTab />}
        {tab === 'deleted' && access.deleted && <EcomDeletedTab />}
      </Suspense>
    </div>
  );
}
