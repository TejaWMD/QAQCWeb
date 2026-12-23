// Page access is decided by the member's FactoryOps role (a fixed preset of
// modules), or by the modules assigned to them individually in User Management.
// Administrators can open every page; everyone else can open exactly the modules
// their role or assignment grants, and the Attention Dashboard as the shared home.
export const MODULES = [
  { key: "attention_dashboard", label: "Attention Dashboard", path: "/", description: "Overdue and unverified attention items across all modules" },
  { key: "dashboard", label: "Operations Overview", path: "/operations-overview", description: "Overview of output, waste, overtime and downtime" },
  { key: "production_line_logs", label: "Daily Packaging Data", path: "/production-line-logs", description: "Overview, operation, overtime, wastage, and baseline logs" },
  { key: "production_orders", label: "Production Orders", path: "/production-orders", description: "Orders with batches, machine, run time and batch numbers" },
  { key: "production_schedule", label: "Production Schedule", path: "/production-schedule", description: "Day timeline per machine with drag-and-drop planning" },
  { key: "create_batch", label: "Label Generator", path: "/create-batch", description: "Generate batch labels and view batch records" },
  { key: "batch_scan", label: "Carton Barcode Lookup", path: "/batch-scan", description: "Scan EAN-13 carton barcode to view product & batch history" },
  { key: "traceability", label: "Batch Traceability", path: "/traceability", description: "Trace finished batches, supplier lots, and forward/backward links" },
  { key: "yield_loss", label: "Residual Product Loss", path: "/yield-loss", description: "Residual product loss (planned vs actual cartons by batch number)" },
  { key: "recently_deleted", label: "Recently Deleted", path: "/recently-deleted", description: "Deleted production orders, restorable by Admin", adminOnly: true },
  { key: "shift_log", label: "Daily Packaging Entry", path: "/shift-log-draft", description: "Daily packaging line record entry" },
  { key: "operation_record", label: "Operation Record", path: "/operation-logs", description: "Operation output & process improvement records" },
  { key: "overtime_record", label: "Overtime Record", path: "/overtime-record", description: "Overtime sessions, spend and workforce analytics" },
  { key: "wastage_records", label: "Wastage Record", path: "/wastage-logs", description: "Packaging material wastage records" },
  { key: "baseline_capacity", label: "Baseline Capacity", path: "/baseline-capacity", description: "Line capacity, setup and staffing baselines" },
  { key: "downtime", label: "Requests & Stoppages", path: "/downtime", description: "Downtime stoppages, item/material and approval requests" },
  { key: "qa_haccp", label: "QA & HACCP Safety", path: "/qa-haccp", description: "Food safety checks, HACCP docs, quality control, product holds, rework items, and tasks" },
  { key: "positive_release", label: "Product Positive Release", path: "/positive-release", description: "QR scan-in, parameter control check, remarks and positive release" },
  { key: "qaqc_queries", label: "Query", path: "/queries", description: "Read-only view of QAQC queries involving Muttha from the Manager Dashboard" },
  { key: "task_matrix", label: "Task", path: "/task-matrix", description: "QA/QC and operational tasks (inside QA & HACCP Safety)" },
  { key: "capa_tracker", label: "Unified CAPA Tracker", path: "/capa-tracker", description: "Corrective and preventive actions" },
  { key: "audit_trail", label: "Audit Trail Log", path: "/audit-trail", description: "Chronological record of actions across modules" },
  { key: "wms_warehouse", label: "Finished Goods WMS", path: "/wms", description: "QR scan-in and warehouse stock" },
  { key: "ecommerce", label: "E-commerce Fulfillment", path: "/ecommerce", description: "Build Order, Pack Orders, Order Records & Price Entry" },
  { key: "ecommerce_runner", label: "E-commerce: Build Order (Runner)", path: "/ecommerce?tab=runner", description: "Scan orders & product labels to build Shopee/TikTok orders" },
  { key: "ecommerce_packer", label: "E-commerce: Pack Orders (Packer)", path: "/ecommerce?tab=packer", description: "Scan & verify e-commerce orders and mark them packed" },
  { key: "ecommerce_records", label: "E-commerce: Order Records", path: "/ecommerce?tab=records", description: "Search, filter, and export CSV of e-commerce order records" },
  { key: "ecommerce_prices", label: "E-commerce: Price Entry", path: "/ecommerce?tab=prices", description: "Manage Shopee & TikTok product selling prices" },
  { key: "ecommerce_cost", label: "E-commerce: Product Cost", path: "/ecommerce?tab=prices", description: "View and edit unit cost (RM) inside E-commerce Price Entry" },
  { key: "ecommerce_analysis", label: "E-commerce: Analysis", path: "/ecommerce?tab=analysis", description: "Sales, Cost, Profit & Runner/Packer performance analytics" },
  { key: "ecommerce_deleted", label: "E-commerce: Recently Deleted", path: "/ecommerce?tab=deleted", description: "Restore or permanently delete soft-deleted e-commerce orders" },
  { key: "product_master", label: "Product Master", path: "/product-master", description: "Product codes, carton sizes and packaging used per carton" },
  { key: "user_management", label: "User Management", path: "/users", description: "Members, roles and invitations", adminOnly: true },
  { key: "data_import", label: "Data Import", path: "/data-import", description: "One-time historical CSV import for Operation & Wastage logs", adminOnly: true },
];

// Modules an invitation offers by default; they are only granted once the invitation is
// sent with them.
export const USER_MODULE_KEYS = ["dashboard", "shift_log", "operation_record"];
export const ALL_MODULE_KEYS = MODULES.map((m) => m.key);

// Modules an administrator can hand out (User Management itself is administrator only).
export const ASSIGNABLE_MODULE_KEYS = MODULES.filter((m) => !m.adminOnly).map((m) => m.key);
// Opt-in modules are Admin-only by default and must be assigned explicitly in User Management.
const OPT_IN_MODULE_KEYS = new Set([
  "qaqc_queries",
  "ecommerce_cost",
  "ecommerce_analysis",
  "ecommerce_deleted",
]);
const MANAGER_PRESET_KEYS = ASSIGNABLE_MODULE_KEYS.filter((key) => !OPT_IN_MODULE_KEYS.has(key));

export const isAdminUser = (user) => user?.role === "admin" || user?.role === "super_admin";
export const isEffectiveAdmin = (user) => isAdminUser(user) && !user?.view_as_role;

// FactoryOps roles. A role grants a fixed preset of modules; members without a
// role keep whatever modules were assigned to them individually.
export const APP_ROLES = [
  { key: "operator", label: "Operator / Line Leader", preset: ["shift_log", "downtime", "production_orders", "production_schedule", "create_batch", "yield_loss"] },
  { key: "supervisor", label: "Supervisor", preset: ["qa_haccp", "task_matrix", "positive_release", "production_line_logs", "shift_log", "downtime", "product_master", "production_orders", "production_schedule", "create_batch", "yield_loss"] },
  { key: "qa_officer", label: "QA Officer", preset: ["qa_haccp", "positive_release", "task_matrix", "capa_tracker", "product_master", "yield_loss"] },
  { key: "warehouse_staff", label: "Warehouse Staff", preset: ["wms_warehouse"] },
  { key: "warehouse_supervisor", label: "Warehouse Supervisor", preset: ["wms_warehouse", "positive_release"] },
  { key: "ecom_runner", label: "E-commerce Runner", preset: ["ecommerce_runner"] },
  { key: "ecom_packer", label: "E-commerce Packer", preset: ["ecommerce_packer"] },
  { key: "sales", label: "Sales Team", preset: ["capa_tracker"] },
  { key: "manager", label: "Production Manager / MD", preset: MANAGER_PRESET_KEYS },
];

export const ROLE_PRESETS = Object.fromEntries(APP_ROLES.map((r) => [r.key, r.preset]));
export const appRoleLabel = (key) => APP_ROLES.find((r) => r.key === key)?.label || "Custom modules";

// "View as" demo roles (Admin only): temporarily limit the admin's visible
// modules to that role's, so they can see the app as that member would.
// Maintenance Technician covers stoppages and the daily packaging entry.
export const VIEW_AS_ROLES = [
  { key: "supervisor", label: "Packaging Supervisor" },
  { key: "maintenance", label: "Maintenance Technician" },
  { key: "qa_officer", label: "QA Officer" },
  { key: "manager", label: "Production Manager" },
];

const VIEW_AS_PRESETS = {
  supervisor: ROLE_PRESETS.supervisor,
  maintenance: ["downtime", "shift_log"],
  qa_officer: ROLE_PRESETS.qa_officer,
  manager: MANAGER_PRESET_KEYS,
};

// The member's FactoryOps role: "admin" for platform administrators, the stored
// app role, or inferred from role_label / dept when app_role hasn't been set explicitly.
export const appRoleOf = (user) => {
  if (!user) return null;
  if (isAdminUser(user)) return user.view_as_role || "admin";
  if (user.app_role) return user.app_role;
  const label = `${user.role_label || ""} ${user.dept || ""}`.toLowerCase();
  if (/\bsales\b/.test(label)) return "sales";
  if (/\bmaintenance\b/.test(label)) return "maintenance";
  if (/\b(qa|qc|qaqc|quality|haccp)\b|qa\s*\/?\s*qc/.test(label)) return "qa_officer";
  if (/\b(md|managing director|manager|director)\b/.test(label)) return "manager";
  if (/\bwarehouse\b/.test(label) && /\bsupervisor\b/.test(label)) return "warehouse_supervisor";
  if (/\bwarehouse\b/.test(label)) return "warehouse_staff";
  if (/\b(supervisor|planner)\b/.test(label)) return "supervisor";
  return null;
};

// Production Manager / MD and Admins can verify closures.
export const isManagerRole = (user) => ["admin", "manager"].includes(appRoleOf(user));

// Modules every signed-in member can open: the Attention Dashboard is the shared home.
export const BASE_MODULE_KEYS = ["attention_dashboard"];

export const effectiveModuleKeys = (user) => {
  if (!user) return [];
  if (isAdminUser(user)) {
    if (user.view_as_role) return [...BASE_MODULE_KEYS, ...(VIEW_AS_PRESETS[user.view_as_role] || [])];
    return ALL_MODULE_KEYS;
  }
  const assigned = Array.isArray(user.permissions) ? user.permissions : [];
  if (assigned.length > 0) {
    return [...new Set([...BASE_MODULE_KEYS, ...ASSIGNABLE_MODULE_KEYS.filter((key) => assigned.includes(key))])];
  }
  const preset = ROLE_PRESETS[appRoleOf(user)];
  if (preset) return [...BASE_MODULE_KEYS, ...preset];
  return [...BASE_MODULE_KEYS];
};

// The merged Production Line Logs page also admits members who were granted any
// of the six modules it now contains, so no one loses access in the reorg.
const MODULE_ALIASES = {
  production_line_logs: ["dashboard", "operation_record", "overtime_record", "wastage_records", "baseline_capacity", "activity_logs", "shift_log"],
  dashboard: ["production_line_logs"],
  operation_record: ["production_line_logs"],
  overtime_record: ["production_line_logs"],
  wastage_records: ["production_line_logs"],
  baseline_capacity: ["production_line_logs"],
  shift_log: ["production_line_logs"],
  create_batch: ["batch_records"],
  traceability: ["create_batch", "batch_scan", "qa_haccp", "yield_loss", "wms_warehouse", "production_orders", "production_line_logs"],
  qa_haccp: ["task_matrix"],
  task_matrix: ["qa_haccp"],
  ecommerce: [
    "ecommerce_runner",
    "ecommerce_packer",
    "ecommerce_records",
    "ecommerce_prices",
    "ecommerce_cost",
    "ecommerce_analysis",
    "ecommerce_deleted",
  ],
};

// True when modules have been assigned explicitly (an empty assignment means no access).
export const hasAssignedModules = (user) => Array.isArray(user?.permissions) && user.permissions.length > 0;

export const moduleLabel = (key) => MODULES.find((m) => m.key === key)?.label || key;

export const canAccess = (user, key) => {
  if (!user || !key) return false;
  const moduleDef = MODULES.find((m) => m.key === key);
  if (!moduleDef) return false;
  if (isAdminUser(user) && !user.view_as_role) return true;
  if (moduleDef.adminOnly) return false;
  const effective = effectiveModuleKeys(user);
  return [key, ...(MODULE_ALIASES[key] || [])].some((k) => effective.includes(k));
};

export const moduleForPath = (pathname) => {
  if (pathname === "/rework-items-data") return "qa_haccp";
  return MODULES.find((m) => m.path === pathname)?.key || null;
};

export const ownsRecord = (user, record) => {
  if (!user || !record) return false;
  const myId = user.id;
  const myEmail = (user.email || "").trim().toLowerCase();
  const myName = (user.full_name || user.name || "").trim().toLowerCase();
  if (
    myId &&
    (record.created_by_id === myId ||
      record.requester_id === myId ||
      record.owner_id === myId ||
      record.created_by === myId)
  ) {
    return true;
  }
  const createdBy = (record.created_by || record.created_by_name || record.requester_name || "").trim().toLowerCase();
  const owner = (record.owner || "").trim().toLowerCase();
  if (myEmail && (createdBy === myEmail || owner === myEmail)) return true;
  if (myName && (createdBy === myName || owner === myName)) return true;
  return false;
};

// A record may be changed by whoever entered it, assigned staff/supervisors, or an administrator.
export const canChangeRecord = (user, record) =>
  isAdminUser(user) ||
  ownsRecord(user, record) ||
  ["manager", "supervisor", "qa_officer", "operator", "warehouse_supervisor", "warehouse_staff"].includes(appRoleOf(user)) ||
  (Boolean(user) && appRoleOf(user) !== "sales");

// Shared status-change rules: an item cannot move to "Verified" without an
// evidence attachment and a verifier who is not the owner. Optionally closing
// (Completed) requires evidence, and verification is restricted to managers.
export const statusChangeGuard = (user, { requireEvidenceToComplete = false, managerVerifies = false } = {}) => (record, status) => {
  if (requireEvidenceToComplete && status === "Completed" && !record.evidence_file_uri) {
    return "This item cannot be closed without an evidence attachment.";
  }
  if (status === "Verified") {
    if (!record.evidence_file_uri) return "Items cannot move to Verified without an evidence attachment.";
    const me = (user?.full_name || user?.email || "").trim().toLowerCase();
    if (me && record.owner && record.owner.trim().toLowerCase() === me) {
      return "The verifier cannot be the owner of this item.";
    }
    if (managerVerifies && !isManagerRole(user)) {
      return "Only a Production Manager / MD or an Admin can verify this item.";
    }
  }
  return null;
};

// The name recorded in the Audit Trail: while an Admin is in "View as" mode,
// every action is recorded as "Admin (demo as <role>)".
export const actingUserName = (user) => {
  if (isAdminUser(user) && user?.view_as_role) {
    const label = VIEW_AS_ROLES.find((r) => r.key === user.view_as_role)?.label || user.view_as_role;
    return `Admin (demo as ${label})`;
  }
  return user?.full_name || user?.email || "";
};