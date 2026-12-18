import { supabase } from '@/api/supabaseClient';
import {
  DEFAULT_EMPLOYEES,
  calculateNationalityOt,
  loadEmployees,
  otWindowStartForCutoff,
} from '@/lib/employeeList';

const WASTE_FIELDS = [
  'bottle_waste',
  'jar_waste',
  'plastic_waste',
  'pouch_waste',
  'foil_waste',
  'cup_waste',
  'tub_waste',
  'cap_waste',
  'lid_waste',
  'packet_waste',
  'shrink_label_waste',
  'label_waste',
  'extra_sticker_waste',
  'carton_box_waste',
] as const;

export function otHoursAfterFive(startTime?: string, endTime?: string): number {
  if (!startTime || !endTime) return 0;
  const parseMin = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
  };
  const s = parseMin(startTime);
  const eRaw = parseMin(endTime);
  if (s === null || eRaw === null) return 0;

  if (eRaw === s) return 0;
  let e = eRaw;
  if (e < s) e += 24 * 60; // overnight shift crossing midnight

  const fivePm = 17 * 60;
  const otStart = Math.max(s, fivePm);
  if (e <= otStart) return 0;
  return Number(((e - otStart) / 60).toFixed(2));
}

const toMin = (t?: string) => {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return Number.isNaN(h) || Number.isNaN(m) ? null : h * 60 + m;
};

// Overtime starts at 17:00, or at the shift start when the shift begins later.
export function otWindowStart(startTime?: string): string | undefined {
  const s = toMin(startTime);
  if (s === null) return startTime;
  return s >= 17 * 60 ? startTime : '17:00';
}

// "HH:MM" on a shift date -> ISO timestamp in local time. An end time at or before the start
// belongs to the next day (overnight shift).
export function toTimestamp(date?: string, time?: string, startTime?: string): string | null {
  if (!date || !time || toMin(time) === null) return null;
  const day = String(date).slice(0, 10);
  const [y, mo, da] = day.split('-').map(Number);
  const [h, m] = time.split(':').map(Number);
  const d = new Date(y, mo - 1, da, h, m, 0, 0);
  if (Number.isNaN(d.getTime())) return null;
  const start = toMin(startTime);
  if (start !== null && (toMin(time) as number) < start) d.setDate(d.getDate() + 1);
  return d.toISOString();
}

export function toHHMM(val?: string | null): string {
  if (!val) return '';
  const text = String(val).trim();
  if (/^\d{1,2}:\d{2}/.test(text)) return text.slice(0, 5).padStart(5, '0');
  const d = new Date(text);
  if (!Number.isNaN(d.getTime())) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  return text.length > 10 ? text.slice(11, 16) : text.slice(0, 5);
}

function hasAnyWaste(s: Record<string, any>): boolean {
  if (Number(s.rejected_qty) > 0) return true;
  return WASTE_FIELDS.some((f) => Number(s[f]) > 0);
}

const DATE_ONLY_KEYS = new Set(['shift_date', 'ot_date', 'date']);
const DATE_EMPTY_RE = /(_date|_at|_datetime|_time|_start|_end|^date)$/;

function localTodayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function normalizeWrittenRow(row: any): any {
  if (!row || typeof row !== 'object') return row;
  const out = { ...row };
  for (const col of DATE_ONLY_KEYS) {
    if (typeof out[col] === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(out[col])) {
      out[col] = out[col].slice(0, 10);
    }
  }
  return out;
}

async function findSessionRows(table: string, sessionId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from(table)
    .select('id')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: true });
  if (error) throw new Error(`[${table}] session lookup failed: ${error.message}`);
  if (!Array.isArray(data)) return [];
  return data.map((r: any) => r.id).filter(Boolean);
}

async function resilientTableWrite(
  table: string,
  rawPayload: Record<string, any>,
  existingId?: string | null,
  baseDate?: string
): Promise<any> {
  let clean: Record<string, any> = { ...rawPayload };
  delete clean.id;
  delete clean.created_date;
  delete clean.updated_date;
  for (const k of Object.keys(clean)) {
    if (clean[k] === undefined) delete clean[k];
    else if (clean[k] === '' && DATE_EMPTY_RE.test(k)) clean[k] = null;
  }

  let lastError: any = null;
  let coercedTime = false;
  for (let attempt = 0; attempt < 15; attempt++) {
    const res = existingId
      ? await supabase.from(table).update(clean).eq('id', existingId).select().single()
      : await supabase.from(table).insert(clean).select().single();
    if (!res.error) return normalizeWrittenRow(res.data);
    lastError = res.error;
    const msg = res.error.message || '';
    const missingMatch =
      msg.match(/Could not find the '([^']+)' column/) ||
      msg.match(/column "([^"]+)" of relation "[^"]+" does not exist/i);
    if (missingMatch && missingMatch[1] in clean) {
      console.warn(`[Supabase:${table}] Dropping unknown column "${missingMatch[1]}" during write.`);
      const next = { ...clean };
      delete next[missingMatch[1]];
      clean = next;
      continue;
    }
    if (!coercedTime && /invalid input syntax for type timestamp/i.test(msg)) {
      coercedTime = true;
      const dStr = baseDate || String(clean.shift_date || clean.ot_date || clean.date || localTodayIso()).slice(0, 10);
      const next = { ...clean };
      if (typeof next.start_time === 'string' && /^\d{1,2}:\d{2}/.test(next.start_time)) {
        next.start_time = toTimestamp(dStr, next.start_time.slice(0, 5));
      }
      if (typeof next.end_time === 'string' && /^\d{1,2}:\d{2}/.test(next.end_time)) {
        const sTime = typeof clean.start_time === 'string' ? clean.start_time.slice(0, 5) : undefined;
        next.end_time = toTimestamp(dStr, next.end_time.slice(0, 5), sTime);
      }
      clean = next;
      continue;
    }
    break;
  }
  throw new Error(`[${table}] ${lastError?.message || 'Database write failed'}`);
}

async function writeNonBlockingLog(table: 'activity_logs' | 'audit_logs', payload: Record<string, any>) {
  try {
    const { error } = await supabase.from(table).insert(payload);
    if (error) {
      console.warn(`[${table}] Non-blocking insert failed:`, error.message);
    }
  } catch (err: any) {
    console.warn(`[${table}] Non-blocking insert error:`, err?.message || err);
  }
}

export async function recordShiftLog(args: {
  shiftLog: Record<string, any>;
  shiftLogId?: string;
  actor?: { email?: string; full_name?: string; id?: string };
}) {
  const s = args.shiftLog;
  if (!s) return null;

  let existingSessionId = s.session_id;
  if (!existingSessionId && args.shiftLogId) {
    const { data: prevShift } = await supabase
      .from('shift_logs')
      .select('session_id')
      .eq('id', args.shiftLogId)
      .maybeSingle();
    existingSessionId = prevShift?.session_id;
  }
  const sessionId = existingSessionId || args.shiftLogId || `sess_${crypto.randomUUID()}`;
  const employees = await loadEmployees().catch(() => DEFAULT_EMPLOYEES);
  const natOt = calculateNationalityOt({
    start: s.start_time,
    end: s.end_time,
    staffNames: s.staff_names || s.staff_name,
    staffCount: Number(s.staff_count) || 0,
    employees,
    hourlyRate: Number(s.hourly_ot_rate) || 12,
  });
  const explicitOt =
    s.ot_duration_hours !== undefined && s.ot_duration_hours !== null
      ? Number(s.ot_duration_hours)
      : null;
  const otHours =
    (s._has_multi_segments || s._has_nationality_ot) && explicitOt !== null && Number.isFinite(explicitOt)
      ? Number(explicitOt.toFixed(2))
      : natOt.effectiveOtHoursPerStaff;

  const {
    _has_multi_segments: _ignoredFlag,
    _has_nationality_ot: _ignoredNatFlag,
    ...cleanShiftInput
  } = s;
  const compWasteSum = WASTE_FIELDS.reduce((sum, f) => sum + (Number(s[f]) || 0), 0);
  const effectiveWaste = compWasteSum > 0 ? compWasteSum : (Number(s.rejected_qty) || 0);

  const shiftPayload = {
    ...cleanShiftInput,
    rejected_qty: effectiveWaste,
    session_id: sessionId,
    ot_duration_hours: otHours,
    updated_at: new Date().toISOString(),
  };

  const shiftLog = await resilientTableWrite('shift_logs', shiftPayload, args.shiftLogId, s.shift_date);

  // 1. Mirror OperationLog (upsert by session_id)
  const opPayload = {
    ot_date: s.shift_date,
    production_line: s.production_line,
    product_sku: s.product_name || s.batch_number || '',
    product_name: s.product_name || '',
    product_type: s.product_type || '',
    batch_number: s.batch_number || '',
    task: s.task || '',
    staff_count: Number(s.staff_count) || 1,
    staff_name: s.staff_name || '',
    ot_objective: s.downtime_remarks ? `Regular run (${s.downtime_remarks})` : 'Regular shift run',
    ot_start: toTimestamp(s.shift_date, s.start_time),
    ot_end: toTimestamp(s.shift_date, s.end_time, s.start_time),
    hourly_ot_rate: Number(s.hourly_ot_rate) || 12,
    planned_cartons: Number(s.planned_cartons) || 0,
    pcs_per_carton: Number(s.pcs_per_carton) || 0,
    planned_ot_qty: Number(s.planned_qty) || 0,
    actual_good_output: Number(s.actual_output) || 0,
    rejected_wasted_qty: effectiveWaste,
    downtime_min: Number(s.downtime_min) || 0,
    session_id: sessionId,
    record_batch: s.record_batch || 'current',
    updated_at: new Date().toISOString(),
  };

  const existingOpIds = await findSessionRows('operation_logs', sessionId);
  const opLog = await resilientTableWrite('operation_logs', opPayload, existingOpIds[0], s.shift_date);
  if (existingOpIds.length > 1) {
    const { error: cleanupOpErr } = await supabase.from('operation_logs').delete().in('id', existingOpIds.slice(1));
    if (cleanupOpErr) console.warn('[recordShiftLog] Extra operation_logs cleanup failed:', cleanupOpErr.message);
  }

  // 2. Mirror OTLog (only if otHours > 0)
  let otLog: any = null;
  const existingOtIds = await findSessionRows('otlogs', sessionId);

  if (otHours > 0) {
    const winStart = otWindowStartForCutoff(s.start_time, natOt.cutoffMinutes) || otWindowStart(s.start_time);
    const otPayload = {
      ...opPayload,
      operation_log_id: opLog.id,
      shift_type: s.shift_type || 'Morning',
      start_time: winStart || s.start_time || null,
      end_time: s.end_time || null,
      // Overtime starts at 8 PM (Indonesian only) or 5 PM (standard/mixed)
      ot_start: toTimestamp(s.shift_date, winStart),
      ot_end: toTimestamp(s.shift_date, s.end_time, winStart),
      ot_duration_hours: otHours,
    };
    otLog = await resilientTableWrite('otlogs', otPayload, existingOtIds[0], s.shift_date);
    if (existingOtIds.length > 1) {
      const { error: cleanupOtErr } = await supabase.from('otlogs').delete().in('id', existingOtIds.slice(1));
      if (cleanupOtErr) console.warn('[recordShiftLog] Extra otlogs cleanup failed:', cleanupOtErr.message);
    }
  } else if (existingOtIds.length > 0) {
    const { error: delOtErr } = await supabase.from('otlogs').delete().eq('session_id', sessionId);
    if (delOtErr) throw new Error(`[otlogs] delete failed: ${delOtErr.message}`);
  }

  // 3. Mirror WastageLog (only if any waste > 0)
  let wastageLog: any = null;
  const existingWasteIds = await findSessionRows('wastage_logs', sessionId);

  if (hasAnyWaste(s)) {
    const wastePayload: Record<string, any> = {
      operation_log_id: opLog.id,
      session_id: sessionId,
      date: s.shift_date,
      production_line: s.production_line,
      product_name: s.product_name || '',
      product_type: s.product_type || '',
      batch_number: s.batch_number || '',
      total_waste: effectiveWaste,
      updated_at: new Date().toISOString(),
    };
    for (const f of WASTE_FIELDS) {
      wastePayload[f] = Number(s[f]) || 0;
    }
    wastageLog = await resilientTableWrite('wastage_logs', wastePayload, existingWasteIds[0], s.shift_date);
    if (existingWasteIds.length > 1) {
      const { error: cleanupWasteErr } = await supabase.from('wastage_logs').delete().in('id', existingWasteIds.slice(1));
      if (cleanupWasteErr) console.warn('[recordShiftLog] Extra wastage_logs cleanup failed:', cleanupWasteErr.message);
    }
  } else if (existingWasteIds.length > 0) {
    const { error: delWasteErr } = await supabase.from('wastage_logs').delete().eq('session_id', sessionId);
    if (delWasteErr) throw new Error(`[wastage_logs] delete failed: ${delWasteErr.message}`);
  }

  // 4. ActivityLog & AuditLog
  const nowIso = new Date().toISOString();
  const actorName = args.actor?.full_name || args.actor?.email || 'System';
  const summaryDetails = `${s.production_line || 'Line'} — ${s.product_name || 'Product'} (${s.shift_date})`;
  await Promise.all([
    writeNonBlockingLog('activity_logs', {
      event_time: nowIso,
      user_name: actorName,
      user_email: args.actor?.email || null,
      user_id: args.actor?.id || null,
      module: 'Shift Log',
      action_type: args.shiftLogId ? 'Data Modified' : 'New Entry Created',
      record_id: shiftLog.id,
      session_id: sessionId,
      details: summaryDetails,
    }),
    writeNonBlockingLog('audit_logs', {
      event_time: nowIso,
      event_stamp: nowIso.slice(0, 19).replace('T', ' '),
      user_name: actorName,
      module: 'Production Line Logs',
      action: args.shiftLogId ? 'Updated' : 'Created',
      entity: 'ShiftLog',
      record_id: shiftLog.id,
      details: summaryDetails,
    }),
  ]);

  return {
    shiftLog,
    operationLogId: opLog?.id,
    otLogId: otLog?.id,
    wastageLogId: wastageLog?.id,
  };
}

export async function recordOperationLog(args: {
  operationLog: Record<string, any>;
  operationLogId?: string;
  actor?: { email?: string; full_name?: string; id?: string };
}) {
  const op = args.operationLog;
  if (!op) return null;

  let sessionId = op.session_id || `sess_${crypto.randomUUID()}`;
  if (args.operationLogId) {
    const { data: existing, error: fetchErr } = await supabase
      .from('operation_logs')
      .select('*')
      .eq('id', args.operationLogId)
      .single();
    if (fetchErr) throw new Error(fetchErr.message);
    sessionId = existing.session_id || `sess_${args.operationLogId}`;
  }

  const dayStr = String(op.ot_date || new Date().toISOString()).slice(0, 10);
  const normTimestamp = (val: any, refStartVal?: any) => {
    if (!val) return null;
    const str = String(val).trim();
    if (/^\d{1,2}:\d{2}$/.test(str)) {
      const refHHMM = refStartVal ? toHHMM(refStartVal) : undefined;
      return toTimestamp(dayStr, str, refHHMM);
    }
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(str)) {
      const d = new Date(str);
      return Number.isNaN(d.getTime()) ? str : d.toISOString();
    }
    const d = new Date(str);
    return Number.isNaN(d.getTime()) ? str : d.toISOString();
  };

  const writePayload: Record<string, any> = {
    ...op,
    ot_start: normTimestamp(op.ot_start),
    ot_end: normTimestamp(op.ot_end, op.ot_start),
    product_name: op.product_name || op.product_sku || '',
    session_id: sessionId,
    updated_at: new Date().toISOString(),
  };

  const opLog = await resilientTableWrite('operation_logs', writePayload, args.operationLogId, dayStr);

  const startHHMM = toHHMM(opLog.ot_start);
  const endHHMM = toHHMM(opLog.ot_end);
  const employees = await loadEmployees().catch(() => DEFAULT_EMPLOYEES);
  const natOt = calculateNationalityOt({
    start: startHHMM,
    end: endHHMM,
    staffNames: opLog.staff_name,
    staffCount: Number(opLog.staff_count) || 1,
    employees,
    hourlyRate: Number(opLog.hourly_ot_rate) || 12,
  });
  const otHours = natOt.effectiveOtHoursPerStaff;

  const syncWarnings: string[] = [];

  // Sync linked ShiftLog if one exists for this session_id
  const existingShiftIds = await findSessionRows('shift_logs', sessionId);
  if (existingShiftIds.length > 0) {
    await resilientTableWrite(
      'shift_logs',
      {
        shift_date: opLog.ot_date,
        production_line: opLog.production_line,
        product_name: opLog.product_name || opLog.product_sku || '',
        product_type: opLog.product_type || '',
        batch_number: opLog.batch_number || '',
        task: opLog.task || '',
        staff_count: Number(opLog.staff_count) || 1,
        staff_name: opLog.staff_name || '',
        start_time: startHHMM || undefined,
        end_time: endHHMM || undefined,
        hourly_ot_rate: Number(opLog.hourly_ot_rate) || 12,
        planned_cartons: Number(opLog.planned_cartons) || 0,
        pcs_per_carton: Number(opLog.pcs_per_carton) || 0,
        planned_qty: Number(opLog.planned_ot_qty) || 0,
        actual_output: Number(opLog.actual_good_output) || 0,
        rejected_qty: Number(opLog.rejected_wasted_qty) || 0,
        downtime_min: Number(opLog.downtime_min) || 0,
        ot_duration_hours: otHours,
        record_batch: opLog.record_batch || 'current',
        updated_at: new Date().toISOString(),
      },
      existingShiftIds[0],
      dayStr
    ).catch((err) => {
      console.error('[recordOperationLog] Failed to sync linked shift_logs:', err);
      syncWarnings.push(`shift_logs: ${err?.message || 'sync failed'}`);
    });
  }

  // Sync OTLog from the OperationLog
  const existingOtIds = await findSessionRows('otlogs', sessionId);

  if (otHours > 0) {
    const winStart = otWindowStartForCutoff(startHHMM, natOt.cutoffMinutes) || otWindowStart(startHHMM);
    const otPayload = {
      ot_date: opLog.ot_date,
      operation_log_id: opLog.id,
      session_id: sessionId,
      production_line: opLog.production_line,
      product_sku: opLog.product_sku || '',
      product_name: opLog.product_name || opLog.product_sku || '',
      batch_number: opLog.batch_number || '',
      staff_count: Number(opLog.staff_count) || 1,
      staff_name: opLog.staff_name || '',
      hourly_ot_rate: Number(opLog.hourly_ot_rate) || 12,
      planned_cartons: Number(opLog.planned_cartons) || 0,
      pcs_per_carton: Number(opLog.pcs_per_carton) || 0,
      planned_ot_qty: Number(opLog.planned_ot_qty) || 0,
      actual_good_output: Number(opLog.actual_good_output) || 0,
      rejected_wasted_qty: Number(opLog.rejected_wasted_qty) || 0,
      downtime_min: Number(opLog.downtime_min) || 0,
      start_time: winStart || startHHMM || null,
      end_time: endHHMM || null,
      ot_start: toTimestamp(dayStr, winStart) || opLog.ot_start,
      ot_end: toTimestamp(dayStr, endHHMM, winStart) || opLog.ot_end,
      ot_duration_hours: otHours,
      record_batch: opLog.record_batch || 'current',
      updated_at: new Date().toISOString(),
    };
    await resilientTableWrite('otlogs', otPayload, existingOtIds[0], dayStr)
      .then(async () => {
        if (existingOtIds.length > 1) {
          const { error: cleanupOtErr } = await supabase.from('otlogs').delete().in('id', existingOtIds.slice(1));
          if (cleanupOtErr) console.warn('[recordOperationLog] Extra otlogs cleanup failed:', cleanupOtErr.message);
        }
      })
      .catch((err) => {
        console.error('[recordOperationLog] Failed to sync linked otlogs:', err);
        syncWarnings.push(`otlogs: ${err?.message || 'sync failed'}`);
      });
  } else if (existingOtIds.length > 0) {
    const { error: otDelErr } = await supabase.from('otlogs').delete().eq('session_id', sessionId);
    if (otDelErr) {
      console.error('[recordOperationLog] Failed to remove stale otlogs row:', otDelErr);
      syncWarnings.push(`otlogs delete: ${otDelErr.message}`);
    }
  }

  // Sync linked WastageLog symmetrically with recordShiftLog
  const existingWasteIds = await findSessionRows('wastage_logs', sessionId);
  const rejectedQty = Number(opLog.rejected_wasted_qty) || 0;
  if (rejectedQty > 0 || existingWasteIds.length > 0) {
    if (rejectedQty > 0 || existingShiftIds.length > 0) {
      await resilientTableWrite(
        'wastage_logs',
        {
          operation_log_id: opLog.id,
          session_id: sessionId,
          date: opLog.ot_date,
          production_line: opLog.production_line,
          product_name: opLog.product_name || opLog.product_sku || '',
          product_type: opLog.product_type || '',
          batch_number: opLog.batch_number || '',
          total_waste: rejectedQty,
          updated_at: new Date().toISOString(),
        },
        existingWasteIds[0],
        dayStr
      )
        .then(async () => {
          if (existingWasteIds.length > 1) {
            const { error: cleanupWasteErr } = await supabase.from('wastage_logs').delete().in('id', existingWasteIds.slice(1));
            if (cleanupWasteErr) console.warn('[recordOperationLog] Extra wastage_logs cleanup failed:', cleanupWasteErr.message);
          }
        })
        .catch((err) => {
          console.error('[recordOperationLog] Failed to sync linked wastage_logs:', err);
          syncWarnings.push(`wastage_logs: ${err?.message || 'sync failed'}`);
        });
    } else if (existingWasteIds.length > 0) {
      const { error: wasteDelErr } = await supabase.from('wastage_logs').delete().eq('session_id', sessionId);
      if (wasteDelErr) {
        console.error('[recordOperationLog] Failed to remove stale wastage_logs row:', wasteDelErr);
        syncWarnings.push(`wastage_logs delete: ${wasteDelErr.message}`);
      }
    }
  }

  // ActivityLog & AuditLog
  const nowIso = new Date().toISOString();
  const actorName = args.actor?.full_name || args.actor?.email || 'System';
  const summaryDetails = `${opLog.production_line || 'Line'} — ${opLog.product_name || opLog.product_sku || 'Product'} (${dayStr})`;
  await Promise.all([
    writeNonBlockingLog('activity_logs', {
      event_time: nowIso,
      user_name: actorName,
      user_email: args.actor?.email || null,
      user_id: args.actor?.id || null,
      module: 'Operation Record',
      action_type: args.operationLogId ? 'Data Modified' : 'New Entry Created',
      record_id: opLog.id,
      session_id: sessionId,
      details: summaryDetails,
    }),
    writeNonBlockingLog('audit_logs', {
      event_time: nowIso,
      event_stamp: nowIso.slice(0, 19).replace('T', ' '),
      user_name: actorName,
      module: 'Operation Record',
      action: args.operationLogId ? 'Updated' : 'Created',
      entity: 'OperationLog',
      record_id: opLog.id,
      details: summaryDetails,
    }),
  ]);

  return { operationLog: opLog, syncWarnings };
}

let otSyncInFlight: Promise<boolean> | null = null;
let otLastSyncAt = 0;
let otSyncActive = false;
const OT_SYNC_COOLDOWN_MS = 60_000;

export function isOvertimeSyncRunning(): boolean {
  return otSyncActive;
}

/**
 * Ensures every OperationLog with overtime after 17:00 is stored in `otlogs`
 * with its overtime window start (>= 17:00), end time, and matching duration,
 * and repairs any OperationLog whose timestamp was stored as UTC instead of local time.
 * Throttled + deduplicated so realtime subscriptions never trigger recursive write storms.
 */
export async function syncOvertimeFromOperationLogs(
  opts: { force?: boolean; limit?: number } = {}
): Promise<boolean> {
  const { force = false, limit = 500 } = opts;
  const now = Date.now();
  if (otSyncInFlight) return otSyncInFlight;
  if (!force && now - otLastSyncAt < OT_SYNC_COOLDOWN_MS) return false;

  otSyncActive = true;
  otSyncInFlight = (async (): Promise<boolean> => {
    let changed = false;
    try {
      const [opRes, employees] = await Promise.all([
        supabase.from('operation_logs').select('*').neq('deleted', true).order('created_at', { ascending: false }).limit(limit),
        loadEmployees().catch(() => DEFAULT_EMPLOYEES),
      ]);
      if (opRes.error) throw new Error(`[operation_logs] fetch failed: ${opRes.error.message}`);
      const opRows = opRes.data || [];
      if (!opRows.length) return false;

      // Query matching otlogs by exact session_id and operation_log_id in chunks so large otlogs tables never miss existing rows and duplicate them
      const sessionIds = [...new Set(opRows.map((op: any) => op.session_id).filter(Boolean))];
      const opIds = [...new Set(opRows.map((op: any) => op.id).filter(Boolean))];
      const otRows: any[] = [];
      const seenOtIds = new Set<string>();
      const shiftBySession = new Map<string, any>();
      const CHUNK = 100;
      for (let i = 0; i < sessionIds.length; i += CHUNK) {
        const chunkIds = sessionIds.slice(i, i + CHUNK);
        const [otSessRes, shiftSessRes] = await Promise.all([
          supabase.from('otlogs').select('*').in('session_id', chunkIds),
          supabase.from('shift_logs').select('id, session_id, start_time, end_time, ot_duration_hours, deleted').in('session_id', chunkIds),
        ]);
        if (otSessRes.error) throw new Error(`[otlogs] session lookup failed: ${otSessRes.error.message}`);
        for (const r of otSessRes.data || []) {
          if (r?.id && !seenOtIds.has(r.id)) {
            seenOtIds.add(r.id);
            otRows.push(r);
          }
        }
        if (!shiftSessRes.error) {
          for (const sh of shiftSessRes.data || []) {
            if (sh?.session_id && !sh.deleted && !shiftBySession.has(sh.session_id)) {
              shiftBySession.set(sh.session_id, sh);
            }
          }
        }
      }
      for (let i = 0; i < opIds.length; i += CHUNK) {
        const { data, error } = await supabase.from('otlogs').select('*').in('operation_log_id', opIds.slice(i, i + CHUNK));
        if (error) throw new Error(`[otlogs] operation_log lookup failed: ${error.message}`);
        for (const r of data || []) {
          if (r?.id && !seenOtIds.has(r.id)) {
            seenOtIds.add(r.id);
            otRows.push(r);
          }
        }
      }

      const otBySession = new Map<string, any[]>();
      const otByOpId = new Map<string, any[]>();
      for (const ot of otRows) {
        if (ot.session_id) {
          const list = otBySession.get(ot.session_id) || [];
          list.push(ot);
          otBySession.set(ot.session_id, list);
        }
        if (ot.operation_log_id) {
          const list = otByOpId.get(ot.operation_log_id) || [];
          list.push(ot);
          otByOpId.set(ot.operation_log_id, list);
        }
      }

      const tasks: Array<() => Promise<void>> = [];

      for (const op of opRows) {
        const dayStr = String(op.ot_date || '').slice(0, 10);
        if (!dayStr) continue;
        const matchedOts = [
          ...((op.session_id && otBySession.get(op.session_id)) || []),
          ...(otByOpId.get(op.id) || []),
        ];
        const uniqueMatched: any[] = [];
        const matchedSeen = new Set<string>();
        for (const m of matchedOts) {
          if (m?.id && !matchedSeen.has(m.id)) {
            matchedSeen.add(m.id);
            uniqueMatched.push(m);
          }
        }
        const linkedOt = uniqueMatched[0];
        const duplicateOts = uniqueMatched.slice(1);
        if (duplicateOts.length > 0) {
          const dupIds = duplicateOts.map((d) => d.id);
          tasks.push(async () => {
            const { error: dupDelErr } = await supabase.from('otlogs').delete().in('id', dupIds);
            if (!dupDelErr) changed = true;
          });
        }

        let startHHMM = toHHMM(op.ot_start);
        let endHHMM = toHHMM(op.ot_end);

        // Repair legacy UTC-shifted op timestamps when linked OTLog has plain local evening start
        if (linkedOt && typeof linkedOt.start_time === 'string' && /^\d{2}:\d{2}$/.test(linkedOt.start_time.slice(0, 5))) {
          const otPlainStart = linkedOt.start_time.slice(0, 5);
          const otPlainEnd = typeof linkedOt.end_time === 'string' ? linkedOt.end_time.slice(0, 5) : '';
          if (otPlainStart && otPlainEnd && otPlainStart !== startHHMM) {
            const sHour = Number(startHHMM.split(':')[0]);
            const otHour = Number(otPlainStart.split(':')[0]);
            if (sHour >= 0 && sHour < 6 && otHour >= 16) {
              startHHMM = otPlainStart;
              endHHMM = otPlainEnd;
              const fixedStartIso = toTimestamp(dayStr, startHHMM);
              const fixedEndIso = toTimestamp(dayStr, endHHMM, startHHMM);
              tasks.push(async () => {
                const { error } = await supabase
                  .from('operation_logs')
                  .update({ ot_start: fixedStartIso, ot_end: fixedEndIso })
                  .eq('id', op.id);
                if (!error) changed = true;
              });
            }
          }
        }

        const natOt = calculateNationalityOt({
          start: startHHMM,
          end: endHHMM,
          staffNames: op.staff_name,
          staffCount: Number(op.staff_count) || 1,
          employees,
          hourlyRate: Number(op.hourly_ot_rate) || 12,
        });
        const linkedShift = op.session_id ? shiftBySession.get(op.session_id) : null;
        const shiftStart = typeof linkedShift?.start_time === 'string' ? linkedShift.start_time.slice(0, 5) : '';
        const shiftEnd = typeof linkedShift?.end_time === 'string' ? linkedShift.end_time.slice(0, 5) : '';
        const hasShiftOverride =
          linkedShift &&
          linkedShift.ot_duration_hours !== undefined &&
          linkedShift.ot_duration_hours !== null &&
          Number.isFinite(Number(linkedShift.ot_duration_hours)) &&
          shiftStart === startHHMM &&
          shiftEnd === endHHMM;
        // Preserve multi-segment shift OT stored on shift_logs instead of overwriting with naive single-span calculation.
        const calcOt = hasShiftOverride
          ? Number(Number(linkedShift.ot_duration_hours).toFixed(2))
          : natOt.effectiveOtHoursPerStaff;
        if (calcOt <= 0) {
          // Clean up stale OTLog if OperationLog has zero overtime under nationality rules
          if (linkedOt?.id && Number(linkedOt.ot_duration_hours || 0) > 0) {
            tasks.push(async () => {
              const { error: delErr } = await supabase.from('otlogs').delete().eq('id', linkedOt.id);
              if (!delErr) changed = true;
            });
          }
          continue;
        }

        const winStart = otWindowStartForCutoff(startHHMM, natOt.cutoffMinutes) || otWindowStart(startHHMM) || startHHMM;
        const sessionId = op.session_id || `sess_${op.id}`;
        const expectedStartIso = toTimestamp(dayStr, winStart);
        const expectedEndIso = toTimestamp(dayStr, endHHMM, winStart);

        const existingStartHHMM = toHHMM(linkedOt?.start_time || linkedOt?.ot_start);
        const existingEndHHMM = toHHMM(linkedOt?.end_time || linkedOt?.ot_end);

        const needsUpsert =
          !linkedOt ||
          Math.abs(Number(linkedOt.ot_duration_hours || 0) - calcOt) > 0.01 ||
          existingStartHHMM !== winStart ||
          existingEndHHMM !== endHHMM;

        if (needsUpsert) {
          tasks.push(async () => {
            if (!op.session_id) {
              const { error: sessErr } = await supabase.from('operation_logs').update({ session_id: sessionId }).eq('id', op.id);
              if (sessErr) console.warn('[shiftLogService] session_id sync failed:', sessErr.message);
            }
            const otPayload = {
              ot_date: op.ot_date,
              operation_log_id: op.id,
              session_id: sessionId,
              production_line: op.production_line,
              product_sku: op.product_sku || op.product_name || '',
              product_name: op.product_name || op.product_sku || '',
              batch_number: op.batch_number || '',
              staff_count: Number(op.staff_count) || 1,
              staff_name: op.staff_name || '',
              hourly_ot_rate: Number(op.hourly_ot_rate) || 12,
              planned_cartons: Number(op.planned_cartons) || 0,
              pcs_per_carton: Number(op.pcs_per_carton) || 0,
              planned_ot_qty: Number(op.planned_ot_qty) || 0,
              actual_good_output: Number(op.actual_good_output) || 0,
              rejected_wasted_qty: Number(op.rejected_wasted_qty) || 0,
              downtime_min: Number(op.downtime_min) || 0,
              start_time: winStart,
              end_time: endHHMM,
              ot_start: expectedStartIso,
              ot_end: expectedEndIso,
              ot_duration_hours: calcOt,
              record_batch: op.record_batch || 'current',
              updated_at: new Date().toISOString(),
            };
            try {
              await resilientTableWrite('otlogs', otPayload, linkedOt?.id, dayStr);
              changed = true;
            } catch (syncErr: any) {
              console.warn('[syncOvertimeFromOperationLogs] Failed to sync otlog:', syncErr?.message || syncErr);
            }
          });
        }
      }

      // Run pending writes in small parallel batches instead of sequentially
      const BATCH_SIZE = 8;
      for (let i = 0; i < tasks.length; i += BATCH_SIZE) {
        await Promise.all(tasks.slice(i, i + BATCH_SIZE).map((fn) => fn()));
      }
      return changed;
    } catch (err: any) {
      console.warn('[syncOvertimeFromOperationLogs] Sync failed:', err?.message || err);
      return false;
    } finally {
      otLastSyncAt = Date.now();
      otSyncInFlight = null;
      // Keep brief suppression window so immediate Supabase realtime echoes don't bounce
      setTimeout(() => {
        otSyncActive = false;
      }, 1000);
    }
  })();

  return otSyncInFlight;
}

export async function deleteShiftSession(args: {
  shiftLogId?: string;
  operationLogId?: string;
  actor?: { email?: string; full_name?: string; id?: string };
}) {
  let sessionId: string | null = null;
  let shiftIdsToClean: string[] = [];
  let details = 'Deleted shift session';

  if (args.shiftLogId) {
    const { data, error: fetchErr } = await supabase
      .from('shift_logs')
      .select('id, session_id, production_line, shift_date, product_name')
      .eq('id', args.shiftLogId)
      .maybeSingle();
    if (fetchErr) throw new Error(`[shift_logs] lookup failed: ${fetchErr.message}`);
    sessionId = data?.session_id || args.shiftLogId;
    shiftIdsToClean.push(args.shiftLogId);
    if (data) details = `Deleted ${data.production_line} (${data.shift_date})`;
    const { error: delErr } = await supabase.from('shift_logs').delete().eq('id', args.shiftLogId);
    if (delErr) throw new Error(`[shift_logs] delete failed: ${delErr.message}`);
  } else if (args.operationLogId) {
    const { data, error: fetchErr } = await supabase
      .from('operation_logs')
      .select('session_id, production_line, ot_date')
      .eq('id', args.operationLogId)
      .maybeSingle();
    if (fetchErr) throw new Error(`[operation_logs] lookup failed: ${fetchErr.message}`);
    sessionId = data?.session_id || null;
    if (data) details = `Deleted ${data.production_line} (${data.ot_date})`;
    const { error: delErr } = await supabase.from('operation_logs').delete().eq('id', args.operationLogId);
    if (delErr) throw new Error(`[operation_logs] delete failed: ${delErr.message}`);
  }

  if (sessionId) {
    const { data: linkedShifts, error: linkedErr } = await supabase
      .from('shift_logs')
      .select('id')
      .eq('session_id', sessionId);
    if (linkedErr) throw new Error(`[shift_logs] linked lookup failed: ${linkedErr.message}`);
    (linkedShifts || []).forEach((s: any) => {
      if (s?.id && !shiftIdsToClean.includes(s.id)) shiftIdsToClean.push(s.id);
    });

    const cleanupResults = await Promise.all([
      supabase.from('shift_logs').delete().eq('session_id', sessionId),
      supabase.from('operation_logs').delete().eq('session_id', sessionId),
      supabase.from('otlogs').delete().eq('session_id', sessionId),
      supabase.from('wastage_logs').delete().eq('session_id', sessionId),
      ...(args.operationLogId
        ? [
            supabase.from('otlogs').delete().eq('operation_log_id', args.operationLogId),
            supabase.from('wastage_logs').delete().eq('operation_log_id', args.operationLogId),
          ]
        : []),
    ]);
    for (let i = 0; i < shiftIdsToClean.length; i += 150) {
      const slice = shiftIdsToClean.slice(i, i + 150);
      const pwRes = await supabase.from('packaging_wastes').delete().in('shift_log_id', slice);
      cleanupResults.push(pwRes as any);
    }
    const cleanupErrors = cleanupResults.map((r) => r.error).filter(Boolean);
    if (cleanupErrors.length > 0) {
      console.error('[deleteShiftSession] Linked cleanup errors:', cleanupErrors);
      throw new Error(`Failed to clean up linked records: ${cleanupErrors.map((e) => e!.message).join('; ')}`);
    }
  } else if (args.operationLogId) {
    const cleanupResults = await Promise.all([
      supabase.from('otlogs').delete().eq('operation_log_id', args.operationLogId),
      supabase.from('wastage_logs').delete().eq('operation_log_id', args.operationLogId),
    ]);
    const cleanupErrors = cleanupResults.map((r) => r.error).filter(Boolean);
    if (cleanupErrors.length > 0) {
      console.error('[deleteShiftSession] Linked op cleanup errors:', cleanupErrors);
      throw new Error(`Failed to clean up linked records: ${cleanupErrors.map((e) => e!.message).join('; ')}`);
    }
  }

  const nowIso = new Date().toISOString();
  const actorName = args.actor?.full_name || args.actor?.email || 'System';
  await Promise.all([
    writeNonBlockingLog('activity_logs', {
      event_time: nowIso,
      user_name: actorName,
      user_email: args.actor?.email || null,
      user_id: args.actor?.id || null,
      module: 'Shift Log',
      action_type: 'Data Deleted',
      record_id: args.shiftLogId || args.operationLogId || null,
      session_id: sessionId,
      details,
    }),
    writeNonBlockingLog('audit_logs', {
      event_time: nowIso,
      event_stamp: nowIso.slice(0, 19).replace('T', ' '),
      user_name: actorName,
      module: 'Production Line Logs',
      action: 'Deleted',
      entity: 'ShiftLog',
      record_id: args.shiftLogId || args.operationLogId || null,
      details,
    }),
  ]);

  return { deleted: true };
}
