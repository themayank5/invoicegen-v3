/** The sums that are only the Dashboard's: its periods, money in and out, and the change chips. */
import { isoDate, shortDate } from '../../domain/format';
import { ReportBooks } from '../../domain/report-figures';
import { money2 } from '../../domain/values';

export const DASH_RANGES: readonly (readonly [string, string])[] = [['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['m3', 'Last 3 months'], ['m6', 'Last 6 months'], ['y1', 'Last 12 months']];
export const DASH_ALL_RANGES: readonly (readonly [string, string])[] = [...DASH_RANGES, ['all', 'All time']];
export const DASH_CHART_RANGES: readonly (readonly [string, string])[] = DASH_RANGES.slice(1);
export const DASH_TOP_RANGES: readonly (readonly [string, string])[] = [['month', 'This month'], ['m3', 'Last 3 months'], ['m6', 'Last 6 months'], ['y1', 'Last 12 months'], ['fy', 'This financial year'], ['all', 'All time']];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n: number) => String(n).padStart(2, '0');

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  return isoDate(d);
}

/** The same day n months later (earlier if n < 0), the last day of the month if it has no such day. */
function shiftMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const first = new Date(y, m - 1 + n, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return `${first.getFullYear()}-${pad(first.getMonth() + 1)}-${pad(Math.min(d, last))}`;
}

export interface DashRange {
  key: string; label: string;
  from: string; to: string;
  prevFrom: string; prevTo: string; // the period before it, over the same number of days
  than: string;
}

/** A month only half over is compared with the same days of the month before, so it is not shown as a fall. */
export function dashRange(key: string, today: string): DashRange {
  const firstOfMonth = `${today.slice(0, 8)}01`;
  const label = (DASH_RANGES.find((r) => r[0] === key) ?? DASH_RANGES[0])[1];
  if (key === 'all') return { key, label: 'All time', from: '', to: '', prevFrom: '', prevTo: '', than: '' };
  if (key === 'week') {
    const from = addDays(today, -((new Date(`${today}T00:00:00`).getDay() + 6) % 7));
    return { key, label, from, to: today, prevFrom: addDays(from, -7), prevTo: addDays(today, -7), than: 'the same days last week' };
  }
  if (key === 'month') return { key, label, from: firstOfMonth, to: today, prevFrom: shiftMonths(firstOfMonth, -1), prevTo: shiftMonths(today, -1), than: 'the same days last month' };
  const n = ({ m3: 3, m6: 6, y1: 12 } as Record<string, number>)[key];
  if (n) {
    const from = shiftMonths(firstOfMonth, -(n - 1));
    return { key, label, from, to: today, prevFrom: shiftMonths(from, -n), prevTo: shiftMonths(today, -n), than: `the previous ${n} months` };
  }
  const yesterday = addDays(today, -1);
  return { key: 'today', label: 'Today', from: today, to: today, prevFrom: yesterday, prevTo: yesterday, than: 'yesterday' };
}

export const rangeText = (r: DashRange): string =>
  r.key === 'all' ? 'every invoice' : r.from === r.to ? shortDate(r.from) : `${shortDate(r.from)} to ${shortDate(r.to)}`;

export interface Chip { cls: string; text: string }

/** "▲ 24%": green when the change is good, red when it is bad (for costs, up is bad). */
export function chip(now: number, before: number, higherIsBetter = true): Chip {
  if (!(Math.abs(before) > 0.005)) return { cls: 'is-flat', text: '—' };
  const percent = ((now - before) / Math.abs(before)) * 100;
  if (Math.abs(percent) < 0.5) return { cls: 'is-flat', text: 'no change' };
  return { cls: (percent > 0) === higherIsBetter ? 'is-up' : 'is-down', text: `${percent > 0 ? '▲' : '▼'} ${Math.abs(Math.round(percent)).toLocaleString('en-IN')}%` };
}

/** Money received and paid out between two dates. Customer credit is not new money. */
export function periodMoney(books: ReportBooks, from: string, to: string) {
  const inRange = (value: string) => String(value || '').slice(0, 10) >= from && String(value || '').slice(0, 10) <= to;
  const got = books.payments.filter((p) => inRange(p.date) && p.mode !== 'credit' && +p.amount > 0);
  const byMode = new Map<string, number>();
  for (const p of got) byMode.set(p.mode, money2((byMode.get(p.mode) || 0) + money2(p.amount)));
  const spentExpenses = money2(books.expenses.filter((x) => inRange(x.date)).reduce((a, x) => a + x.total, 0));
  const paidSuppliers = money2(books.purchases.flatMap((b) => b.payments).filter((p) => inRange(p.date)).reduce((a, p) => a + money2(p.amount), 0));
  return {
    collected: money2(got.reduce((a, p) => a + money2(p.amount), 0)),
    byMode: [...byMode.entries()].sort((a, b) => b[1] - a[1]),
    spentExpenses, paidSuppliers, out: money2(spentExpenses + paidSuppliers),
  };
}

export function shortMoney(value: number): string {
  const n = Math.abs(value), sign = value < 0 ? '-' : '';
  if (n >= 1e7) return `${sign}₹${+(n / 1e7).toFixed(2)}Cr`;
  if (n >= 1e5) return `${sign}₹${+(n / 1e5).toFixed(2)}L`;
  if (n >= 1e3) return `${sign}₹${+(n / 1e3).toFixed(1)}K`;
  return `${sign}₹${Math.round(n)}`;
}

export interface Bucket { from: string; to: string; label: string; name: string }

/** The bars of the chart: one per day for this week and this month, one per calendar month for longer periods. */
export function chartBuckets(key: string, today: string): Bucket[] {
  const dayName = (d: string) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(`${d}T00:00:00`).getDay()];
  const out: Bucket[] = [];
  if (key === 'week' || key === 'month') {
    for (let d = key === 'week' ? dashRange('week', today).from : `${today.slice(0, 8)}01`; d <= today; d = addDays(d, 1)) {
      out.push({ from: d, to: d, label: key === 'week' ? dayName(d) : String(+d.slice(8)), name: `${dayName(d)} ${shortDate(d)}` });
    }
    return out;
  }
  const n = ({ m3: 3, m6: 6, y1: 12 } as Record<string, number>)[key] || 6;
  const [y, m] = today.split('-').map(Number);
  for (let i = n - 1; i >= 0; i--) {
    const from = isoDate(new Date(y, m - 1 - i, 1)), to = isoDate(new Date(y, m - i, 0));
    const month = MONTHS[+from.slice(5, 7) - 1];
    out.push({ from, to, label: month.slice(0, 3), name: `${month} ${from.slice(0, 4)}` });
  }
  return out;
}
