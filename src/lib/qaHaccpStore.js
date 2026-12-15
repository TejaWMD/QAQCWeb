import { base44 } from "@/api/base44Client";

const STORAGE_PREFIX = "wmg_qa_haccp_";

export const DEFAULT_HACCP_DOCS = [];

export const DEFAULT_IMPORTANT_DATES = [];

export const DEFAULT_RETENTION_SAMPLES = [];

export const DEFAULT_WEEKLY_VERIFICATION = {
  customDocs: [],
  checks: {},
};

export const DEFAULT_POSITIVE_RELEASES = [];

export const DEFAULT_QC_STATE = {
  customMenus: {},
  sensorySheets: [],
  fatGlobuleStatus: "Report pending",
  cookingReports: {},
};

export async function loadQaSection(key, fallback, { throwOnError = false, onRemoteError = null } = {}) {
  const storageKey = `${STORAGE_PREFIX}${key}`;
  try {
    const page = await base44.entities.FormConfig.filter({ key: storageKey }, { limit: 1, throwOnError: true });
    const doc = (page.items || [])[0];
    const remotePayload =
      doc?.required?.qa_payload !== undefined && doc?.required?.qa_payload !== null
        ? doc.required.qa_payload
        : doc?.payload;
    if (remotePayload !== undefined) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(remotePayload));
      } catch {
        // Ignore storage quota error
      }
      return remotePayload;
    }
  } catch (err) {
    if (typeof onRemoteError === "function") onRemoteError(err);
    if (throwOnError) throw err;
  }
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) return JSON.parse(raw);
  } catch {
    // Ignore parse error
  }
  return fallback;
}

export async function saveQaSection(key, payload) {
  const storageKey = `${STORAGE_PREFIX}${key}`;
  try {
    localStorage.setItem(storageKey, JSON.stringify(payload));
  } catch {
    // Ignore storage quota error
  }
  // Persist inside the existing JSONB column `required.qa_payload`
  // so Supabase saves cleanly without triggering missing-column retries.
  const recordPatch = { required: { qa_payload: payload } };
  const page = await base44.entities.FormConfig.filter({ key: storageKey }, { limit: 1, throwOnError: true });
  const existing = (page.items || [])[0];
  if (existing?.id) {
    await base44.entities.FormConfig.update(existing.id, recordPatch);
  } else {
    await base44.entities.FormConfig.create({ key: storageKey, ...recordPatch });
  }
}
