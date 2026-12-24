const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function parseLocalIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map((n) => parseInt(n, 10));
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

export function toIsoDate(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(iso: string, days: number): string {
  const dt = parseLocalIsoDate(iso);
  dt.setDate(dt.getDate() + days);
  return toIsoDate(dt);
}

export function formatLongDate(dt: Date): string {
  return `${MONTH_NAMES[dt.getMonth()]} ${String(dt.getDate()).padStart(2, '0')}, ${dt.getFullYear()}`;
}

export function formatUpperMonthDay(dt: Date): string {
  return `${MONTH_NAMES[dt.getMonth()].toUpperCase()} ${dt.getDate()}`;
}

export function formatMmDdYyyy(dt: Date): string {
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${m}/${d}/${dt.getFullYear()}`;
}

export function formatMmDdYyyyCompact(dt: Date): string {
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${m}${d}${dt.getFullYear()}`;
}

export function formatShortDayLabel(dt: Date): string {
  return `${formatMmDdYyyy(dt)} - ${SHORT_DAYS[dt.getDay()]}`;
}

export function getDayOfYear(dt: Date): number {
  const start = new Date(dt.getFullYear(), 0, 0);
  const diff = dt.getTime() - start.getTime();
  return Math.floor(diff / (1000 * 60 * 60 * 24));
}

/**
 * Matches Option 3 PowerShell formula:
 * EndDate = StartDate + 6 days; WeekNo = Floor((EndDate.DayOfYear - 1) / 7) + 1
 */
export function computeWerWeekNumber(startIso: string): number {
  const endDt = parseLocalIsoDate(addDaysIso(startIso, 6));
  const doy = getDayOfYear(endDt);
  return Math.floor((doy - 1) / 7) + 1;
}

export function getTomorrowIso(): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + 1);
  return toIsoDate(dt);
}

export function getTodayIso(): string {
  return toIsoDate(new Date());
}

export function getNextTuesdayIso(): string {
  const dt = new Date();
  const day = dt.getDay();
  // Most recent or current Tuesday
  const diff = (day >= 2 ? day - 2 : day + 5);
  dt.setDate(dt.getDate() - diff);
  return toIsoDate(dt);
}

export function getTuesdayForWeekIso(iso: string): string {
  const dt = parseLocalIsoDate(iso);
  const day = dt.getDay();
  const diff = day >= 2 ? day - 2 : day + 5;
  dt.setDate(dt.getDate() - diff);
  return toIsoDate(dt);
}

const WEEKDAY_NAMES = [
  'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
];

const SHORT_MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export function getWeekdayName(dt: Date): string {
  return WEEKDAY_NAMES[dt.getDay()] || '';
}

export function getMonthName(dt: Date): string {
  return MONTH_NAMES[dt.getMonth()] || '';
}

export function getShortMonthName(dt: Date): string {
  return SHORT_MONTH_NAMES[dt.getMonth()] || '';
}
