/**
 * The money worked out on one invoice, the same way as the original app (calc() and
 * invoiceDiscountAmount() in app.js).
 */
import { taxModeOf } from './draft';

type Loose = Record<string, any>;
export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export interface Discount { amount: number; percent: number; capped: boolean; billDiscount: number }

/** The discount on the whole bill. It is taken off the taxable amount (before GST). */
export function invoiceDiscount(taxableBefore: number, discount: Loose | undefined, grossBefore = taxableBefore): Discount {
  const value = Math.max(0, Number(discount?.['value']) || 0);
  if (!(taxableBefore > 0) || !value) return { amount: 0, percent: 0, capped: false, billDiscount: 0 };
  const percentOf = (amount: number) => Math.round((amount / taxableBefore) * 1e6) / 1e4;
  if (discount!['type'] === 'amount') {
    if (discount!['basis'] === 'final' && grossBefore > 0) {
      // The rupees typed are what the customer pays less on the final bill (GST included).
      const billDiscount = Math.min(value, grossBefore);
      const amount = round2((billDiscount * taxableBefore) / grossBefore);
      return { amount, percent: percentOf(amount), capped: value > grossBefore, billDiscount };
    }
    const amount = Math.min(value, taxableBefore);
    return { amount: round2(amount), percent: percentOf(amount), capped: value > taxableBefore, billDiscount: 0 };
  }
  const percent = Math.min(value, 100);
  return { amount: round2((taxableBefore * percent) / 100), percent, capped: value > 100, billDiscount: 0 };
}

export interface CalcRow {
  name: string; hsn: string; g: number; q: number; unit: number; tx: number; tax: number; amt: number;
  filled: boolean; capped: boolean;
}
export interface Calc {
  mode: 'gst' | 'none' | 'own';
  intra: boolean;
  rows: CalcRow[];
  groups: Record<string, { tax: number; taxable?: number; discount?: number }>;
  taxable: number; sum: number; total: number; roundoff: number;
  beforeDiscount: number; discount: number; discountPercent: number; discountCapped: boolean; billDiscount: number;
}

export function calc(doc: Loose): Calc {
  const seller = doc['seller'] ?? {};
  const intra = Boolean(seller.state && doc['meta']?.pos && seller.state === doc['meta'].pos);
  const mode = taxModeOf(seller);
  const inclusive = doc['priceMode'] === 'incl' && mode === 'gst';
  const rows: CalcRow[] = ((doc['items'] ?? []) as Loose[]).map((i) => {
    const g = mode === 'none' ? 0 : Math.max(0, +i['gst'] || 0);
    const q = Math.max(0, +i['qty'] || 0);
    const r = Math.max(0, +i['rate'] || 0);
    const gross = r * q;
    const wanted = Math.max(0, +i['disc'] || 0);
    const base = gross - Math.min(wanted, gross); // a discount cannot be more than the line amount
    let tx: number, tax: number, amt: number;
    if (inclusive) { amt = round2(base); tx = round2(base / (1 + g / 100)); tax = round2(amt - tx); }
    else { tx = round2(base); tax = round2((tx * g) / 100); amt = round2(tx + tax); }
    // a quantity alone (the default 1) does not make a row count
    const filled = Boolean(String(i['name'] || '').trim() || String(i['hsn'] || '').trim() || +i['rate'] || +i['disc']);
    return {
      ...(i as { name: string; hsn: string }), g, q, unit: inclusive ? r / (1 + g / 100) : r, tx, tax, amt, filled, capped: wanted > gross,
    };
  });

  const groups: Calc['groups'] = {};
  const slabTaxable: Record<string, number> = {};
  for (const r of rows) {
    if (!r.filled) continue;
    const group = (groups[r.g] ||= { tax: 0 });
    group.tax = round2(group.tax + r.tax);
    slabTaxable[r.g] = round2((slabTaxable[r.g] || 0) + r.tx);
  }
  const beforeDiscount = round2(rows.reduce((a, r) => a + r.tx, 0));
  const grossBefore = round2(rows.reduce((a, r) => a + r.amt, 0));
  const disc = invoiceDiscount(beforeDiscount, doc['discount'], grossBefore);
  const slabs = Object.keys(groups);
  // Take `amount` off the taxable value, share it over the GST slabs, then work the GST out again on what is left.
  const applyDiscount = (amount: number) => {
    let given = 0;
    for (const g of slabs) {
      groups[g].taxable = slabTaxable[g] || 0;
      groups[g].discount = round2((amount * groups[g].taxable!) / beforeDiscount);
      given = round2(given + groups[g].discount!);
    }
    const largest = slabs.reduce<string | undefined>((best, g) => (groups[g].taxable! > (groups[best!]?.taxable ?? -1) ? g : best), slabs[0]);
    if (largest !== undefined) groups[largest].discount = round2(groups[largest].discount! + amount - given); // rounding leftover
    for (const g of slabs) groups[g].tax = round2(((groups[g].taxable! - groups[g].discount!) * Number(g)) / 100);
    const net = round2(beforeDiscount - amount);
    return { net, gross: round2(net + slabs.reduce((a, g) => a + groups[g].tax, 0)) };
  };

  let taxable = beforeDiscount;
  let sum = grossBefore;
  let discountAmount = disc.amount;
  let finalAdjust = 0; // paise needed so a "discount on the final amount" leaves exactly the bill asked for
  if (disc.amount > 0) {
    let result = applyDiscount(discountAmount);
    if (doc['discount']?.basis === 'final' && doc['discount']?.type === 'amount' && disc.billDiscount) {
      const target = round2(grossBefore - disc.billDiscount);
      const steps = [0];
      for (let p = 1; p <= 10; p++) steps.push(p / 100, -p / 100); // try up to 10 paise either way, nearest first
      for (const step of steps) {
        const candidate = round2(disc.amount + step);
        if (candidate <= 0 || candidate > beforeDiscount) continue;
        const attempt = applyDiscount(candidate);
        if (attempt.gross === target) { discountAmount = candidate; result = attempt; break; }
      }
      if (discountAmount === disc.amount) {
        // Some totals cannot be reached by any discount: the 1-2 paise left over become a round-off line.
        result = applyDiscount(discountAmount);
        finalAdjust = round2(target - result.gross);
      }
    }
    taxable = result.net;
    sum = result.gross;
  }
  const total = doc['round'] ? Math.round(sum) : round2(sum + finalAdjust);
  return {
    mode, intra, rows, groups, taxable, sum, total, roundoff: round2(total - sum), beforeDiscount, discount: discountAmount,
    discountPercent: beforeDiscount > 0 ? Math.round((discountAmount / beforeDiscount) * 1e6) / 1e4 : 0,
    discountCapped: disc.capped, billDiscount: round2(grossBefore - sum),
  };
}
