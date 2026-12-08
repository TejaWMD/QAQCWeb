// Force UTC+8 (Asia/Kuala_Lumpur) — manual offset, independent of browser timezone.
const TZ_OFFSET_MS = 8 * 60 * 60 * 1000;

function pad(n) {
  return String(n).padStart(2, '0');
}

function parseAsUTC(dateStr) {
  if (typeof dateStr === 'string') {
    const s = dateStr.trim();
    if (!s.endsWith('Z') && !/[+-]\d{2}:?\d{2}$/.test(s)) {
      return new Date(`${s}Z`);
    }
  }
  return new Date(dateStr);
}

function toUTC8(dateStr) {
  return new Date(parseAsUTC(dateStr).getTime() + TZ_OFFSET_MS);
}

function formatAMPM(hour) {
  const period = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 || 12;
  return { h12, period };
}

export function formatDateTime(dateStr) {
  if (!dateStr) return '';
  const d = toUTC8(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr);
  const { h12, period } = formatAMPM(d.getUTCHours());
  return `${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}, ${h12}:${pad(d.getUTCMinutes())} ${period}`;
}

export function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = toUTC8(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr);
  return `${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}`;
}

export function formatTime(dateStr) {
  if (!dateStr) return '';
  const d = toUTC8(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr);
  const { h12, period } = formatAMPM(d.getUTCHours());
  return `${h12}:${pad(d.getUTCMinutes())} ${period}`;
}

export function toLocalDateStr(dateStr) {
  if (!dateStr) return '';
  const d = toUTC8(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function todayLocalDateStr() {
  const d = new Date(Date.now() + TZ_OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

// ISO UTC timestamps for Supabase TIMESTAMPTZ range queries
export function localDateStartUTC(localDate) {
  return new Date(`${localDate}T00:00:00+08:00`).toISOString();
}

export function localDateNextDayUTC(localDate) {
  const d = new Date(`${localDate}T00:00:00+08:00`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString();
}

export function monthStartUTC(month) {
  return localDateStartUTC(`${month}-01`);
}

export function monthEndUTC(month) {
  const [y, m] = month.split('-').map(Number);
  const nm = m + 1 > 12 ? 1 : m + 1;
  const ny = m + 1 > 12 ? y + 1 : y;
  return localDateStartUTC(`${ny}-${pad(nm)}-01`);
}
