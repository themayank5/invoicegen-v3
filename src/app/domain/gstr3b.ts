/**
 * GSTR-3B check sheet: what the saved documents say for tables 3.1 and 3.2, worked out from the
 * same rounded rows as GSTR-1. The same rules as the original app (gstr3b.js).
 */
import { Money, ReturnData, gst } from './gstr1';
import { money2 } from './values';

export const RULES_CHECKED = '9 December 2026';
export const TOLERANCE = 1; // rupees: the most the 3.1 totals may differ from GSTR-1 (rounding of the rows)

export const NOT_COVERED: readonly (readonly [string, string, string])[] = [
  ['3.1(b)', 'Zero-rated supplies (exports and supplies to a SEZ)', 'InvoiceGen has no export or SEZ invoices yet.'],
  ['3.1(d)', 'Inward supplies on reverse charge', 'There is no reverse charge field yet. The portal fills this row from GSTR-2B.'],
  ['3.1.1', 'Supplies through an online marketplace (section 9(5))', 'Not covered.'],
  ['4', 'Input tax credit', 'Next step. The portal fills this from GSTR-2B; use the GSTR-2B figures and your CA.'],
  ['5', 'Inward supplies that are exempt, nil-rated or non-GST', 'Not covered. Enter the value from your purchase records.'],
  ['6.1 and 6.2', 'Tax to pay and how credit is used', 'Next step. The Estimated GST position report gives a rough idea.'],
];

export interface StateRow { pos: string; taxable: number; igst: number }
export interface Gstr3b {
  a: Money;
  nil: number; exempt: number; nongst: number; unmarked: number;
  /** 3.1(c): nil-rated and exempt. */
  c: number;
  states: StateRow[]; statesTaxable: number; statesIgst: number;
  check: { diff: Money; ok: boolean };
}

export function gstr3bFigures(data: ReturnData): Gstr3b {
  const a: Money = { taxable: 0, igst: 0, cgst: 0, sgst: 0 };
  const add = (o: Money, s = 1) => { for (const k of ['taxable', 'igst', 'cgst', 'sgst'] as const) a[k] += s * (o[k] || 0); };
  const sign = (n: { noteType: string }) => (n.noteType === 'C' ? -1 : 1); // a credit note takes off, a debit note adds

  // 3.1(a): sales taxed above 0%, less credit notes, plus debit notes
  for (const d of [...data.b2b, ...data.b2cl]) d.rates.forEach((r) => add(r));
  for (const n of [...data.cdnr, ...data.cdnur]) n.rates.forEach((r) => add(r, sign(n)));
  data.b2cs.forEach((r) => add(r)); // already net of its credit notes

  // 3.1(c) and (e); "not marked" is 0% sales the user has not classified yet
  let nil = 0, exempt = 0, nongst = 0, unmarked = 0;
  for (const r of data.nil) { nil += r.nil; exempt += r.exempt; nongst += r.nongst; unmarked += r.unknown; }

  // 3.2: inter-state sales to buyers without a GSTIN, by place of supply
  const byState = new Map<string, StateRow>();
  const addState = (pos: string, taxable: number, igst: number) => {
    const e = byState.get(pos) ?? { pos, taxable: 0, igst: 0 };
    e.taxable += taxable;
    e.igst += igst;
    byState.set(pos, e);
  };
  for (const d of data.b2cl) d.rates.forEach((r) => addState(d.pos, r.taxable, r.igst));
  for (const n of data.cdnur) if (n.inter) n.rates.forEach((r) => addState(n.pos, sign(n) * r.taxable, sign(n) * r.igst));
  for (const r of data.b2cs) if (r.inter) addState(r.pos, r.taxable, r.igst);
  const states = [...byState.values()].map((r) => ({ pos: r.pos, taxable: money2(r.taxable), igst: money2(r.igst) }))
    .filter((r) => r.taxable || r.igst).sort((x, y) => String(x.pos).localeCompare(String(y.pos)));

  const figures = {
    a: { taxable: money2(a.taxable), igst: money2(a.igst), cgst: money2(a.cgst), sgst: money2(a.sgst) },
    nil: money2(nil), exempt: money2(exempt), nongst: money2(nongst), unmarked: money2(unmarked),
    c: money2(money2(nil) + money2(exempt)),
    states, statesTaxable: money2(states.reduce((s, r) => s + r.taxable, 0)), statesIgst: money2(states.reduce((s, r) => s + r.igst, 0)),
  };
  // the check that guards the page: these totals must agree with the GSTR-1 totals
  const t = data.totals;
  const diff = {
    taxable: money2(figures.a.taxable + figures.c + figures.nongst + figures.unmarked - t.taxable),
    igst: money2(figures.a.igst - t.igst), cgst: money2(figures.a.cgst - t.cgst), sgst: money2(figures.a.sgst - t.sgst),
  };
  return { ...figures, check: { diff, ok: Object.values(diff).every((v) => Math.abs(v) <= TOLERANCE) } };
}

/** The total tax of a row. */
export const taxOf = gst;

/** A figure typed from the portal: null when empty, NaN when it is not a number. */
export const portalNumber = (text: string | undefined): number | null => {
  const s = String(text ?? '').replace(/[₹,\s]/g, '');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};
