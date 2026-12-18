import { Suspense } from 'react';
import { Toaster } from "@/components/ui/toaster"
import { Toaster as SonnerToaster } from "@/components/ui/sonner"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { HashRouter as Router, Route, Routes, Navigate, useLocation } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import ScrollToTop from './components/ScrollToTop';
import { ErrorBoundary } from './components/ErrorBoundary';
import { lazyWithRetry } from './lib/lazyWithRetry';

// Operations
const Home = lazyWithRetry(() => import('./pages/operations/Home'));
const AttentionDashboard = lazyWithRetry(() => import('./pages/operations/AttentionDashboard'));
const RequestsStoppages = lazyWithRetry(() => import('./pages/operations/RequestsStoppages'));
const OvertimeRecord = lazyWithRetry(() => import('./pages/operations/OvertimeRecord'));
const OperationLogs = lazyWithRetry(() => import('./pages/operations/OperationLogs'));
const WastageLogs = lazyWithRetry(() => import('./pages/operations/WastageLogs'));
const BaselineCapacity = lazyWithRetry(() => import('./pages/operations/BaselineCapacity'));
const ShiftLogDraft = lazyWithRetry(() => import('./pages/operations/ShiftLogDraft'));
const ProductionLineLogs = lazyWithRetry(() => import('./pages/operations/ProductionLineLogs'));

// Planning
const ProductionOrders = lazyWithRetry(() => import('./pages/planning/ProductionOrders'));
const ProductionSchedule = lazyWithRetry(() => import('./pages/planning/ProductionSchedule'));

// Batches, Labels & Traceability
const CreateBatch = lazyWithRetry(() => import('./pages/batches/CreateBatch'));
const BarcodeLookup = lazyWithRetry(() => import('./pages/batches/BarcodeLookup'));
const Traceability = lazyWithRetry(() => import('./pages/batches/Traceability'));

// QA / QC & Loss Control
const QaHaccp = lazyWithRetry(() => import('./pages/qaqc/QaHaccp'));
const ProductPositiveRelease = lazyWithRetry(() => import('./pages/qaqc/ProductPositiveRelease'));
const QueryViewer = lazyWithRetry(() => import('./pages/qaqc/QueryViewer'));
const CapaTracker = lazyWithRetry(() => import('./pages/qaqc/CapaTracker'));
const YieldLoss = lazyWithRetry(() => import('./pages/qaqc/YieldLoss'));

// Finished Goods WMS
const WmsWarehouse = lazyWithRetry(() => import('./pages/wms/WmsWarehouse'));

// E-commerce Fulfillment
const EcommerceHub = lazyWithRetry(() => import('./pages/ecommerce/EcommerceHub'));

// Master Data & Entry
const ProductMaster = lazyWithRetry(() => import('./pages/masters/ProductMaster'));

// System Admin & Governance
const UserManagement = lazyWithRetry(() => import('./pages/admin/UserManagement'));
const DataImport = lazyWithRetry(() => import('./pages/admin/DataImport'));
const AuditTrailLog = lazyWithRetry(() => import('./pages/admin/AuditTrailLog'));
const RecentlyDeletedOrders = lazyWithRetry(() => import('./pages/admin/RecentlyDeletedOrders'));

import Layout from './components/Layout';
import ModuleGuard from './components/ModuleGuard';
import AccessGate from './components/AccessGate';

const TaskMatrixRedirect = () => {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  params.set("tab", "tasks");
  return <Navigate to={`/qa-haccp?${params.toString()}`} replace />;
};

const PageFallback = () => (
  <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
    <div className="w-10 h-10 border-4 border-[#efd5b6] border-t-[#51426e] rounded-full animate-spin" />
    <span className="text-sm font-medium text-[#756256]">Loading page…</span>
  </div>
);

const AuthenticatedApp = () => {
  const { isLoadingAuth, isLoadingPublicSettings } = useAuth();

  // Show loading spinner while checking app public settings or auth
  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-[#f7ecde]">
        <div className="w-8 h-8 border-4 border-[#efd5b6] border-t-[#51426e] rounded-full animate-spin"></div>
      </div>
    );
  }

  // Render the main app
  return (
    <Suspense fallback={<PageFallback />}>
    <Routes>
      {/* Add your page Route elements here */}
      <Route element={<AccessGate />}>
      <Route element={<Layout />}>
        <Route element={<ModuleGuard />}>
          <Route path="/" element={<AttentionDashboard />} />
          <Route path="/operations-overview" element={<Home />} />
          <Route path="/downtime" element={<RequestsStoppages />} />
          <Route path="/qa-haccp" element={<QaHaccp />} />
          <Route path="/positive-release" element={<ProductPositiveRelease />} />
          <Route path="/queries" element={<QueryViewer />} />
          <Route path="/task-matrix" element={<TaskMatrixRedirect />} />
          <Route path="/capa-tracker" element={<CapaTracker />} />
          <Route path="/audit-trail" element={<AuditTrailLog />} />
          <Route path="/users" element={<UserManagement />} />
          <Route path="/data-import" element={<DataImport />} />
          <Route path="/overtime-record" element={<OvertimeRecord />} />
          <Route path="/operation-logs" element={<OperationLogs />} />
          <Route path="/wastage-logs" element={<WastageLogs />} />
          <Route path="/baseline-capacity" element={<BaselineCapacity />} />
          <Route path="/shift-log-draft" element={<ShiftLogDraft />} />
          <Route path="/production-line-logs" element={<ProductionLineLogs />} />
          <Route path="/yield-loss" element={<YieldLoss />} />
          <Route path="/rework-items-data" element={<Navigate to="/qa-haccp?tab=rework" replace />} />
          <Route path="/packaging-stock" element={<Navigate to="/" replace />} />
          <Route path="/packaging-movements" element={<Navigate to="/" replace />} />
          <Route path="/packaging-approvals" element={<Navigate to="/" replace />} />
          <Route path="/pic-product-entry" element={<Navigate to="/product-master" replace />} />
          <Route path="/product-master" element={<ProductMaster />} />
          <Route path="/recipe-master" element={<Navigate to="/product-master" replace />} />
          <Route path="/production-orders" element={<ProductionOrders />} />
          <Route path="/production-schedule" element={<ProductionSchedule />} />
          <Route path="/create-batch" element={<CreateBatch />} />
          <Route path="/batch-records" element={<Navigate to="/create-batch?tab=records" replace />} />
          <Route path="/traceability" element={<Traceability />} />
          <Route path="/demand-planner" element={<Navigate to="/" replace />} />
          <Route path="/procurement" element={<Navigate to="/" replace />} />
          <Route path="/batch-scan" element={<BarcodeLookup />} />
          <Route path="/wms" element={<WmsWarehouse />} />
          <Route path="/ecommerce" element={<EcommerceHub />} />
          <Route path="/sheet-migration" element={<Navigate to="/data-import" replace />} />
          <Route path="/insert-data" element={<Navigate to="/product-master" replace />} />
          <Route path="/recently-deleted" element={<RecentlyDeletedOrders />} />
        </Route>
      </Route>
      </Route>
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route path="/register" element={<Navigate to="/" replace />} />
      <Route path="/forgot-password" element={<Navigate to="/" replace />} />
      <Route path="/reset-password" element={<Navigate to="/" replace />} />
      <Route path="*" element={<PageNotFound />} />
    </Routes>
    </Suspense>
  );
};


function App() {

  return (
    <ErrorBoundary>
      <AuthProvider>
        <QueryClientProvider client={queryClientInstance}>
          <Router>
            <ScrollToTop />
            <AuthenticatedApp />
          </Router>
          <Toaster />
          <SonnerToaster />
        </QueryClientProvider>
      </AuthProvider>
    </ErrorBoundary>
  )
}

export default App