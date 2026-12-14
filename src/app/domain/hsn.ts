/** HSN/SAC search and GST rate suggestions. Loaded only when the HSN box is used. */
import rateData from './hsn-data/rates.json';

export interface RateRow { sch: string; rate: number; codes: string[]; desc: string; low: string }
export interface Code { c: string; d: string; low: string; sac: boolean }
export interface Codes { hsn: Code[]; sac: Code[]; byCode: Map<string, Code> }
export interface Suggestion { code: string; text: string; sac: boolean; rows: RateRow[] }

export const RATE_CHART_DATE: string = rateData.date;
const ROWS: RateRow[] = (rateData.rows as unknown as [string, number, string[], string][])
  .map(([sch, rate, codes, desc]) => ({ sch, rate, codes, desc, low: desc.toLowerCase() }));
const NAMES = rateData.names as unknown as [string[], string[]][];

let loading: Promise<Codes> | null = null;

/** The official code lists are large, so they come in only when first needed. */
export function loadCodes(): Promise<Codes> {
  loading ??= import('./hsn-data/codes.json').then(({ default: text }) => {
    const parse = (list: string, sac: boolean): Code[] => list.split('\n').map((line) => {
      const tab = line.indexOf('\t');
      const d = line.slice(tab + 1);
      return { c: line.slice(0, tab), d, low: d.toLowerCase(), sac };
    });
    const hsn = parse(text.hsn, false);
    return { hsn, sac: parse(text.sac, true), byCode: new Map(hsn.map((r) => [r.c, r])) };
  });
  loading.catch(() => (loading = null));
  return loading;
}

export function rateByCode(typed: string, deepAny = false): RateRow[] {
  const q = String(typed || '').replace(/\D/g, '');
  if (q.length < 2) return [];
  const exact: [number, RateRow][] = [], deeper: RateRow[] = [];
  for (const row of ROWS) {
    let best = -1, deep = false;
    for (const c of row.codes) {
      if (q.startsWith(c)) best = Math.max(best, c.length);
      else if ((q.length >= 4 || deepAny) && c.startsWith(q)) deep = true;
    }
    if (best >= 0) exact.push([best, row]);
    else if (deep) deeper.push(row);
  }
  exact.sort((a, b) => b[0] - a[0]);
  const hasHeading = exact.some((x) => x[0] >= 4);
  const key = (r: RateRow) => Math.min(...r.codes.filter((c) => c.startsWith(q)).map((c) => Number(c.padEnd(8, '0'))));
  deeper.sort((a, b) => key(a) - key(b));
  return [...exact.filter((x) => !hasHeading || x[0] >= 4).map((x) => x[1]), ...deeper];
}

const cleanWords = (text: string) => {
  const t = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9\- ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  return { t, words: t.trim().split(' ').filter((w) => w.length > 2) };
};
const headsFor = (t: string) => NAMES.flatMap(([keys, codes]) => (keys.some((k) => t.includes(' ' + k + ' ')) ? codes : []));
const wordPattern = (w: string) => new RegExp('\\b' + w.replace(/[^a-z0-9]/g, '') + '(s|es)?\\b');

export function rateByText(text: string): RateRow[] {
  const { t, words } = cleanWords(text);
  const heads = headsFor(t);
  if (!heads.length && !words.length) return [];
  const has = (row: RateRow, w: string) => wordPattern(w).test(row.low);
  if (!heads.length) return ROWS.filter((r) => words.every((w) => has(r, w)));
  const rows = heads.flatMap((h) => rateByCode(h, true));
  const score = (r: RateRow) => words.filter((w) => has(r, w)).length;
  return [...new Set(rows.map((r, i) => [r, i] as const).sort((a, b) => score(b[0]) - score(a[0]) || a[1] - b[1]).map((x) => x[0]))];
}

function officialItems(codes: Codes, raw: string): { items: Code[]; note: string } {
  const q = String(raw || '').trim();
  const digits = q.replace(/[\s.\-]/g, '');
  if (/^\d{2,}$/.test(digits)) {
    const startAt = (list: Code[], p: string) => {
      let lo = 0, hi = list.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid].c < p) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };
    for (let prefix = digits; prefix.length >= 2; prefix = prefix.slice(0, -1)) {
      const found: Code[] = [];
      for (const list of [codes.hsn, codes.sac]) {
        for (let i = startAt(list, prefix); i < list.length && list[i].c.startsWith(prefix); i++) found.push(list[i]);
      }
      if (!found.length) continue;
      const exact = found.filter((r) => r.c === prefix);
      const deeper = found.filter((r) => r.c.length > prefix.length);
      const nextLength = deeper.length ? Math.min(...deeper.map((r) => r.c.length)) : 0;
      return { items: [...exact, ...deeper.filter((r) => r.c.length === nextLength)], note: prefix === digits ? '' : prefix };
    }
    return { items: [], note: '' };
  }
  if (!/^[a-z][a-z \-]{2,}$/i.test(q)) return { items: [], note: '' };
  const { t, words } = cleanWords(q);
  const heads = headsFor(t);
  const items = new Set<Code>();
  for (const h of heads) {
    const head = codes.byCode.get(h);
    if (head) items.add(head);
    for (const r of codes.hsn) if (r.c.length === (h.length < 4 ? 4 : h.length + 2) && r.c.startsWith(h)) items.add(r);
  }
  if (!heads.length && words.length) {
    const patterns = words.map(wordPattern);
    const hits = [...codes.hsn, ...codes.sac].filter((r) => words.every((w, i) => r.low.includes(w) && patterns[i].test(r.low)));
    hits.sort((a, b) => a.c.length - b.c.length || (a.c < b.c ? -1 : 1));
    for (const hit of hits) items.add(hit);
  }
  return { items: [...items], note: '' };
}

/** A code's meaning, with the line above it when its own words are only "Other" or very short. */
function codeText(codes: Codes, item: Code): string {
  if (item.sac || (item.d.length >= 18 && !/^other\b/i.test(item.d))) return item.d;
  for (let n = item.c.length - 1; n >= 2; n--) {
    const parent = codes.byCode.get(item.c.slice(0, n));
    if (parent && parent.d.length > 6) {
      const up = parent.d.replace(/\s*:\s*$/, '');
      return item.d + ' — ' + (up.length > 80 ? up.slice(0, 80) + '…' : up);
    }
  }
  return item.d;
}

/** The official codes once loaded; until then (or offline) the rate chart's rows. */
export function suggest(codes: Codes | null, raw: string): { items: Suggestion[]; near: string } {
  const q = String(raw || '').trim();
  if (codes) {
    const found = officialItems(codes, q);
    return { items: found.items.map((r) => ({ code: r.c, text: codeText(codes, r), sac: r.sac, rows: r.sac ? [] : rateByCode(r.c) })), near: found.note };
  }
  const digits = q.replace(/[\s.\-]/g, '');
  const rows = /^\d{2,}$/.test(digits) ? rateByCode(digits, true) : /^[a-z][a-z \-]{2,}$/i.test(q) ? rateByText(q) : [];
  return { items: rows.map((r) => ({ code: r.codes.find((c) => c.length >= 4) || r.codes[0] || '', text: r.desc, sac: false, rows: [r] })), near: '' };
}

export const rateLabel = (row: RateRow) => (row.sch === 'E' ? 'Nil' : row.rate + '%');
export const schedule = (row: RateRow) => (row.sch === 'E' ? 'Exempt' : 'Schedule ' + ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII'][Number(row.sch)]);

/** The different rates the chart gives a suggestion. */
export function itemRates(item: Suggestion): { rates: number[]; label: string } {
  const rates = [...new Set(item.rows.map((r) => r.rate))];
  return { rates, label: rates.map((r) => (item.rows.find((x) => x.rate === r)!.sch === 'E' ? 'Nil' : r + '%')).join(' / ') };
}
