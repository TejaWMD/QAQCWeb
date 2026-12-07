import {
  INDONESIAN_OT_CUTOFF_MIN,
  STANDARD_OT_CUTOFF_MIN,
  calculateNationalityOt,
  otHoursAfterCutoff,
} from "@/lib/employeeList";

// "HH:MM" out of either a plain time ("08:00") or a datetime/ISO value in local time
// so it always matches the local Start/End times shown in Operation & Overtime tables.
export function timeOfDay(value) {
  if (!value) return "";
  const text = String(value).trim();
  if (/^\d{1,2}:\d{2}/.test(text)) return text.slice(0, 5).padStart(5, "0");
  const d = new Date(text);
  if (!isNaN(d.getTime())) {
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  }
  return text.length > 10 ? text.slice(11, 16) : text.slice(0, 5);
}

function parseTimeToHours(val) {
  if (!val) return null;
  const d = new Date(val);
  if (!isNaN(d.getTime())) return d.getTime() / 3600000;
  const parts = String(val).slice(0, 5).split(":").map(Number);
  if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
    return parts[0] + parts[1] / 60;
  }
  return null;
}

export function calculateOTMetrics(data) {
  const staffCount = Number(data.staff_count) || 0;
  const hourlyRate = Number(data.hourly_ot_rate) || 12;
  const planned = Number(data.planned_ot_qty) || 0;
  const goodOutput = Number(data.actual_good_output) || 0;
  const rejected = Number(data.rejected_wasted_qty) || 0;
  const downtime = Number(data.downtime_min) || 0;

  // Shift span — carries the production-rate metrics (UPM, output per man-hour).
  let shiftHours = 0;
  const sStart = data.ot_start || data.start_time;
  const sEnd = data.ot_end || data.end_time;
  if (sStart && sEnd) {
    const startDt = new Date(sStart);
    const endDt = new Date(sEnd);
    const bothIso = !isNaN(startDt.getTime()) && !isNaN(endDt.getTime());
    if (bothIso) {
      shiftHours = (endDt.getTime() - startDt.getTime()) / 3600000;
      if (shiftHours < 0 && shiftHours > -24) shiftHours += 24;
    } else {
      const sH = parseTimeToHours(timeOfDay(sStart));
      const eH = parseTimeToHours(timeOfDay(sEnd));
      if (sH !== null && eH !== null) {
        shiftHours = eH >= sH ? eH - sH : (24 - sH) + eH;
      }
    }
    if (shiftHours < 0 || !Number.isFinite(shiftHours)) shiftHours = 0;
  }
  const shiftManHours = shiftHours * staffCount;

  // Overtime — Indonesian staff: after 20:00 (8am–8pm); Non-Indonesian: after 17:00.
  const startHHMM = timeOfDay(data.ot_start || data.start_time);
  const endHHMM = timeOfDay(data.ot_end || data.end_time);
  const natOt = calculateNationalityOt({
    start: startHHMM,
    end: endHHMM,
    staffNames: data.staff_names || data.staff_name,
    staffCount,
    hourlyRate,
  });
  const duration = natOt.effectiveOtHoursPerStaff;
  const manHours = natOt.totalOtManHours;
  const expenditure = natOt.otSpend;
  const totalOutput = goodOutput + rejected;
  const yieldPct = totalOutput > 0 ? (goodOutput / totalOutput) * 100 : 0;
  const variance = goodOutput - planned;
  const achievementPct = planned > 0 ? (goodOutput / planned) * 100 : 0;
  const goodPerManHour = shiftManHours > 0 ? goodOutput / shiftManHours : 0;
  const netProductive = Math.max(0, shiftHours - downtime / 60);
  const actualUpm = shiftHours > 0 ? goodOutput / shiftHours / 60 : 0;

  return {
    shift_duration_hours: shiftHours,
    shift_man_hours: shiftManHours,
    ot_duration_hours: duration,
    ot_man_hours: manHours,
    expenditure_ot_man_hr: expenditure,
    ot_quality_yield_pct: yieldPct,
    output_variance: variance,
    achievement_pct: achievementPct,
    good_output_per_man_hour: goodPerManHour,
    net_productive_ot_hours: netProductive,
    actual_upm: actualUpm,
  };
}

// Overtime on a shift runs past 17:00 (Non-Indonesian) or 20:00 (Indonesian), forward across midnight.
export function otHoursAfterFive(start, end) {
  return otHoursAfterCutoff(start, end, STANDARD_OT_CUTOFF_MIN);
}

export function otHoursAfterEight(start, end) {
  return otHoursAfterCutoff(start, end, INDONESIAN_OT_CUTOFF_MIN);
}