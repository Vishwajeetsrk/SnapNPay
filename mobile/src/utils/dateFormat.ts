const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** Returns today's date in the device's local timezone as canonical YYYY-MM-DD. */
export function getLocalTodayIso(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Formats canonical YYYY-MM-DD as DD-MM-YYYY for inputs and compact lists. */
export function formatIsoToDmyNumeric(isoDate: string): string {
  const clean = String(isoDate || '').trim();
  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return clean || '—';
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** Formats canonical YYYY-MM-DD as DD-MMM-YYYY (e.g. 22-Dec-2026) matching the web portal. */
export function formatIsoToDmyNamed(isoDate: string): string {
  const clean = String(isoDate || '').trim();
  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return clean || '—';
  const monthIdx = Number(m[2]) - 1;
  const monthStr = MONTH_SHORT[monthIdx] || m[2];
  return `${m[3]}-${monthStr}-${m[1]}`;
}

function isValidCalendarDate(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/** Parses DD-MM-YYYY, DD/MM/YYYY, DD-MMM-YYYY, or YYYY-MM-DD into canonical YYYY-MM-DD. */
export function parseFlexibleDateToIso(raw: string): string | null {
  const clean = String(raw || '').trim();
  if (!clean) return null;

  const isoMatch = clean.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    return isValidCalendarDate(y, m, d) ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
  }

  const dmyMatch = clean.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    return isValidCalendarDate(y, m, d) ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
  }

  const namedMatch = clean.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{4})$/);
  if (namedMatch) {
    const d = Number(namedMatch[1]);
    const mIdx = MONTH_SHORT.findIndex((x) => x.toLowerCase() === namedMatch[2].toLowerCase());
    const y = Number(namedMatch[3]);
    if (mIdx >= 0 && isValidCalendarDate(y, mIdx + 1, d)) {
      return `${y}-${String(mIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  return null;
}
