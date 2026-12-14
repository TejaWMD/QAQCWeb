// Persistent Employee Name List & Indonesian Working Hour / OT calculation helpers.
// Indonesian employees ("I"): working hours 08:00–20:00 (OT calculated after 8:00 PM).
// Non-Indonesian employees ("NI"): working hours 08:00–17:00 (OT calculated after 5:00 PM).
import { base44 } from "@/api/base44Client";
import { actingUserName, appRoleOf, isAdminUser } from "@/lib/permissions";
import { eventStamp } from "@/lib/warehouse";

export const EMPLOYEE_CONFIG_KEY = "wmg_factory_employees";
const LOCAL_STORAGE_KEY = "wmg_factory_employees_v1";

export const INDONESIAN_OT_CUTOFF_MIN = 20 * 60; // 8:00 PM (working hours 8am - 8pm)
export const STANDARD_OT_CUTOFF_MIN = 17 * 60;   // 5:00 PM

// Seeded from "WMG FACTORY - LIST OF EMPLOYEES" (deduplicated, preserving exact names & nationality)
const RAW_SEED = [
  ["Aanfuandra", "I"],
  ["Abdi", "I"],
  ["Ansari Jasim Raja", "NI"],
  ["Asmer", "I"],
  ["Bachcha Babu Patel", "NI"],
  ["Darwin", "I"],
  ["Bastain", "I"],
  ["Bk Harilal", "NI"],
  ["Budha Magar Madan", "NI"],
  ["Adisaputra", "I"],
  ["Chaudhary Pradeep", "NI"],
  ["Sufianto", "I"],
  ["Wira Yuda", "I"],
  ["Diyali Sujan", "NI"],
  ["Gilang", "I"],
  ["Gupta Aakash Prasad", "NI"],
  ["Habibi", "I"],
  ["Keshari Naresh Prasad", "NI"],
  ["Masud Mia", "NI"],
  ["Md Abu Saeer", "NI"],
  ["Walidi", "I"],
  ["Md Korban Ali", "NI"],
  ["Md Mujahid Khan", "NI"],
  ["Tatma Pankaj Das", "NI"],
  ["Mumtaj", "NI"],
  ["Milan Rai", "NI"],
  ["Muhammad Yusuf", "I"],
  ["Shree Ram Sahani Malah", "NI"],
  ["Paban Danuwar", "NI"],
  ["Paswan Sheshnath", "NI"],
  ["Rajan Tamang", "NI"],
  ["Rana Surajan Singh", "NI"],
  ["Sher Bahadur Shah", "NI"],
  ["Raja", "NI"],
  ["Wisda", "I"],
  ["Ranjit Sahani", "NI"],
  ["Sah Sandip Kumar", "NI"],
  ["Sahani Malah Chandan", "NI"],
  ["Sahani Suraj Kumar", "NI"],
  ["Rahul Lama", "NI"],
  ["Kamal Bahadur Magar", "NI"],
  ["Suresh Rana", "NI"],
  ["Md Jamir Chariyer", "NI"],
  ["Ilham", "I"],
  ["Fahmi", "I"],
  ["Kholil", "I"],
  ["Darmawah", "I"],
  ["Wahyu", "I"],
  ["Prem", "NI"],
  ["Dedi", "I"],
  ["Anzu", "I"],
  ["Detmarz", "I"],
  ["Fitra", "I"],
  ["Akash", "NI"],
  ["Wira", "I"],
];

export const DEFAULT_EMPLOYEES = RAW_SEED.map(([name, nationality], idx) => ({
  id: `emp-${idx + 1}`,
  name,
  nationality, // "I" = Indonesian, "NI" = Non-Indonesian
  active: true,
}));

let cachedEmployees = null;
let lastLoadedAt = 0;
const CACHE_TTL_MS = 15_000;

const normName = (v) => String(v || "").trim().replace(/\s+/g, " ").toLowerCase();

export const normalizeNationality = (val) => {
  const s = String(val || "").trim().toUpperCase();
  if (s === "I" || s === "INDONESIAN" || s === "INDONESIA" || s === "IDN") return "I";
  return "NI";
};

const normalizeList = (list) => {
  if (!Array.isArray(list) || list.length === 0) return DEFAULT_EMPLOYEES;
  const seen = new Set();
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const name = String(item?.name || "").trim();
    if (!name) continue;
    const key = normName(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: item.id || `emp-${Date.now()}-${i}`,
      name,
      nationality: normalizeNationality(item.nationality),
      active: item.active !== false,
    });
  }
  return out.length ? out : DEFAULT_EMPLOYEES;
};

const readLocal = () => {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length ? normalizeList(parsed) : null;
  } catch {
    return null;
  }
};

const writeLocal = (list) => {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage failures
  }
};

export const EMPLOYEE_ADD_ONLY_EMAILS = ["rajanblon55@gmail.com"];

const userEmailKey = (user) => String(user?.email || "").trim().toLowerCase();

// Packaging Supervisor, Production Manager / MD, and Admins can add & edit employee names.
export const canManageEmployees = (user) => {
  if (!user) return false;
  if (isAdminUser(user) && !user.view_as_role) return true;
  const role = appRoleOf(user);
  if (["admin", "manager", "supervisor"].includes(role)) return true;
  const label = `${user.role_label || ""} ${user.dept || ""}`.toLowerCase();
  return /packaging\s*supervisor|\bsupervisor\b/.test(label);
};

// Users who can add new employees (full managers plus explicitly allowed add-only emails).
export const canAddEmployees = (user) => {
  if (!user) return false;
  if (canManageEmployees(user)) return true;
  return EMPLOYEE_ADD_ONLY_EMAILS.includes(userEmailKey(user));
};

export const normalizeEmployeeNameKey = (v) => normName(v);

export const getCachedEmployees = () => cachedEmployees || readLocal() || DEFAULT_EMPLOYEES;

export async function loadEmployees({ force = false } = {}) {
  const now = Date.now();
  if (!force && cachedEmployees && now - lastLoadedAt < CACHE_TTL_MS) {
    return cachedEmployees;
  }
  try {
    const res = await base44.entities.FormConfig.filter({ key: EMPLOYEE_CONFIG_KEY }, { limit: 1, throwOnError: true });
    const rec = (res?.items || res || [])[0];
    const remote = rec?.required?.employees ?? rec?.payload;
    if (Array.isArray(remote) && remote.length > 0) {
      const normalized = normalizeList(remote);
      cachedEmployees = normalized;
      lastLoadedAt = now;
      writeLocal(normalized);
      return normalized;
    }
  } catch {
    // Fall through to local/default seed
  }
  const fallback = readLocal() || DEFAULT_EMPLOYEES;
  cachedEmployees = fallback;
  lastLoadedAt = now;
  return fallback;
}

async function persistEmployeeList(list, user, auditDetail, existingRecord = undefined) {
  const normalized = normalizeList(list);
  let existing = existingRecord;
  if (existing === undefined) {
    const res = await base44.entities.FormConfig.filter({ key: EMPLOYEE_CONFIG_KEY }, { limit: 1, throwOnError: true });
    existing = (res?.items || res || [])[0] || null;
  }

  const actor = actingUserName(user);
  const recordPayload = {
    key: EMPLOYEE_CONFIG_KEY,
    required: { ...(existing?.required || {}), employees: normalized },
    updated_by: actor,
    ...(existing?.id ? {} : { created_by: actor }),
  };

  if (existing?.id) {
    await base44.entities.FormConfig.update(existing.id, recordPayload);
  } else {
    await base44.entities.FormConfig.create(recordPayload);
  }

  cachedEmployees = normalized;
  lastLoadedAt = Date.now();
  writeLocal(normalized);

  try {
    await base44.entities.AuditLog.create({
      event_time: new Date().toISOString(),
      event_stamp: eventStamp(),
      user_name: actor,
      module: "Daily Packaging Data",
      action: "Updated",
      record_id: EMPLOYEE_CONFIG_KEY,
      details: auditDetail,
      old_value: "",
      new_value: `${normalized.length} employees`,
    });
  } catch {
    // Non-blocking audit log
  }
  return normalized;
}

export async function saveEmployees(list, user, auditDetail = "Employee list updated") {
  if (!canManageEmployees(user)) {
    throw new Error("You do not have permission to edit the employee list.");
  }
  return persistEmployeeList(list, user, auditDetail);
}

export async function addEmployee({ name, nationality = "I" }, user) {
  if (!canAddEmployees(user)) {
    throw new Error("You do not have permission to add employees.");
  }
  const trimmed = String(name || "").trim().replace(/\s+/g, " ");
  if (!trimmed) {
    throw new Error("Employee name is required.");
  }

  const res = await base44.entities.FormConfig.filter({ key: EMPLOYEE_CONFIG_KEY }, { limit: 1, throwOnError: true });
  const existing = (res?.items || res || [])[0] || null;
  const remote = existing?.required?.employees ?? existing?.payload;
  const currentList = Array.isArray(remote) && remote.length > 0 ? normalizeList(remote) : DEFAULT_EMPLOYEES;

  const key = normName(trimmed);
  if (currentList.some((e) => normName(e.name) === key)) {
    throw new Error(`"${trimmed}" already exists in the employee list.`);
  }

  const nat = normalizeNationality(nationality);
  const added = {
    id: `emp-${Date.now()}`,
    name: trimmed,
    nationality: nat,
    active: true,
  };
  const next = [...currentList, added];
  const detail = `Added employee "${trimmed}" (${nat === "I" ? "Indonesian" : "Non-Indonesian"})`;
  return persistEmployeeList(next, user, detail, existing);
}

// ---- OT calculation by nationality -----------------------------------------

export function otHoursAfterCutoff(startTime, endTime, cutoffMinutes = STANDARD_OT_CUTOFF_MIN) {
  if (!startTime || !endTime) return 0;
  const parseMin = (t) => {
    const [h, m] = String(t).trim().slice(0, 5).split(":").map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    return h * 60 + m;
  };
  const s = parseMin(startTime);
  const eRaw = parseMin(endTime);
  if (s === null || eRaw === null) return 0;
  if (eRaw === s) return 0;

  let e = eRaw;
  if (e < s) e += 24 * 60; // overnight crossover past midnight
  const otStart = Math.max(s, cutoffMinutes);
  if (e <= otStart) return 0;
  return (e - otStart) / 60;
}

export function otWindowStartForCutoff(startTime, cutoffMinutes = STANDARD_OT_CUTOFF_MIN) {
  if (!startTime) return startTime;
  const [h, m] = String(startTime).trim().slice(0, 5).split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return startTime;
  const s = h * 60 + m;
  const cutoffHH = String(Math.floor(cutoffMinutes / 60)).padStart(2, "0");
  const cutoffMM = String(cutoffMinutes % 60).padStart(2, "0");
  return s >= cutoffMinutes ? String(startTime).trim().slice(0, 5) : `${cutoffHH}:${cutoffMM}`;
}

export function parseStaffNames(staffInput) {
  if (Array.isArray(staffInput)) {
    return staffInput.map((n) => String(n || "").trim()).filter(Boolean);
  }
  if (typeof staffInput === "string") {
    return staffInput
      .split(",")
      .map((n) => n.trim())
      .filter(Boolean);
  }
  return [];
}

export function isIndonesianEmployee(name, employees = getCachedEmployees()) {
  const key = normName(name);
  if (!key) return false;
  const list = Array.isArray(employees) && employees.length ? employees : DEFAULT_EMPLOYEES;
  const hit = list.find((e) => normName(e.name) === key);
  return hit?.nationality === "I";
}

export function splitStaffByNationality(staffInput, employees = getCachedEmployees()) {
  const names = parseStaffNames(staffInput);
  const indonesian = [];
  const nonIndonesian = [];
  for (const name of names) {
    if (isIndonesianEmployee(name, employees)) indonesian.push(name);
    else nonIndonesian.push(name);
  }
  return {
    names,
    indonesian,
    nonIndonesian,
    indonesianCount: indonesian.length,
    nonIndonesianCount: nonIndonesian.length,
    totalCount: names.length,
  };
}

/**
 * Computes exact OT hours, man-hours, spend, and effective per-staff OT duration
 * respecting Indonesian (8am–8pm, OT after 20:00) vs Non-Indonesian (OT after 17:00).
 * @param {object} [params]
 * @param {Array<{start?: string, end?: string}>} [params.segments]
 * @param {string} [params.start]
 * @param {string} [params.end]
 * @param {string | string[]} [params.staffNames]
 * @param {number} [params.staffCount]
 * @param {Array<{id?: string, name: string, nationality: string}>} [params.employees]
 * @param {number} [params.hourlyRate]
 */
export function calculateNationalityOt({
  segments = [],
  start = "",
  end = "",
  staffNames = "",
  staffCount = 0,
  employees = getCachedEmployees(),
  hourlyRate = 12,
} = {}) {
  const rows =
    Array.isArray(segments) && segments.length > 0
      ? segments
      : start && end
        ? [{ start, end }]
        : [];

  let indoHoursPerWorker = 0;
  let nonIndoHoursPerWorker = 0;
  for (const seg of rows) {
    if (!seg?.start || !seg?.end) continue;
    indoHoursPerWorker += otHoursAfterCutoff(seg.start, seg.end, INDONESIAN_OT_CUTOFF_MIN);
    nonIndoHoursPerWorker += otHoursAfterCutoff(seg.start, seg.end, STANDARD_OT_CUTOFF_MIN);
  }

  const split = splitStaffByNationality(staffNames, employees);
  const rawCount = Number(staffCount) || 0;
  const effectiveStaffCount = rawCount > 0 ? rawCount : split.totalCount;

  let indoCount = split.indonesianCount;
  let nonIndoCount = split.nonIndonesianCount;
  if (split.totalCount === 0) {
    // Legacy entries with no staff names fall back to standard 5pm OT
    indoCount = 0;
    nonIndoCount = effectiveStaffCount;
  } else if (effectiveStaffCount > split.totalCount) {
    nonIndoCount += effectiveStaffCount - split.totalCount;
  } else if (effectiveStaffCount < split.totalCount && effectiveStaffCount > 0) {
    // Scale proportionally if manual count is less than ticked list
    const ratio = effectiveStaffCount / split.totalCount;
    indoCount = Math.round(indoCount * ratio);
    nonIndoCount = Math.max(0, effectiveStaffCount - indoCount);
  }

  const indoManHours = indoHoursPerWorker * indoCount;
  const nonIndoManHours = nonIndoHoursPerWorker * nonIndoCount;
  const totalOtManHours = indoManHours + nonIndoManHours;
  const effectiveOtHoursPerStaff =
    effectiveStaffCount > 0 ? Number((totalOtManHours / effectiveStaffCount).toFixed(2)) : 0;
  const rate = Number(hourlyRate) || 12;
  const otSpend = totalOtManHours * rate;

  const allIndonesian = indoCount > 0 && nonIndoCount === 0;
  const cutoffMinutes = allIndonesian ? INDONESIAN_OT_CUTOFF_MIN : STANDARD_OT_CUTOFF_MIN;

  return {
    indoCount,
    nonIndoCount,
    effectiveStaffCount,
    indoHoursPerWorker: Number(indoHoursPerWorker.toFixed(2)),
    nonIndoHoursPerWorker: Number(nonIndoHoursPerWorker.toFixed(2)),
    indoManHours: Number(indoManHours.toFixed(2)),
    nonIndoManHours: Number(nonIndoManHours.toFixed(2)),
    totalOtManHours: Number(totalOtManHours.toFixed(2)),
    effectiveOtHoursPerStaff,
    otSpend: Number(otSpend.toFixed(2)),
    allIndonesian,
    cutoffMinutes,
    indonesianNames: split.indonesian,
    nonIndonesianNames: split.nonIndonesian,
  };
}
