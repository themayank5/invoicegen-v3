/**
 * testing/original-items.json holds what the ORIGINAL app computes for invented items.
 * The Angular code must give the same.
 */
import original from '../../testing/original-items.json';
import { loadCodes, rateByCode, rateByText, suggest } from './hsn';
import { InvoiceRecord } from './invoices';
import { itemRows, pricePlan, stockPlan, PriceField, PriceMethod, Rounding } from './item-rows';
import { Item, ItemRules, TaxMode, itemProblem, itemTemplateCsv, itemWarnings, readItemImport, similarItems } from './items';

const items = original.items as unknown as Item[];
const invoices = original.invoices as unknown as InvoiceRecord[];

// the recorded results went through JSON, where -0 is 0
const asJson = (value: unknown) => JSON.parse(JSON.stringify(value));

describe('item rules match the original app', () => {
  it.each(original.rules)('$mode, big turnover: $big', ({ mode, big, checks, rows }) => {
    const rules: ItemRules = { taxMode: mode as TaxMode, bigTurnover: big };
    for (const { item, problem, warnings } of checks) {
      expect([itemProblem(item as Item, String(item.rate), rules), itemWarnings(item as Item, rules)]).toEqual([problem, warnings]);
    }
    const mine = itemRows(items, invoices, rules, new Date(original.now)).map(({ item, ...row }) => row);
    expect(mine.map(({ sold, recent, ...r }) => ({ ...r, sold, recent, active: items[r.index].active }))).toEqual(rows);
  });

  it('finds similar names', () => {
    for (const { name, found } of original.similar) {
      expect(similarItems(items, { name } as Item).map((i) => i.name)).toEqual(found);
    }
  });

  it('reads import files the same way', () => {
    for (const { mode, text, result, error } of original.imports as { mode: string; text: string; result?: unknown; error?: string }[]) {
      if (error) expect(() => readItemImport(text, mode === 'gst'), text).toThrow(error);
      else expect(readItemImport(text, mode === 'gst'), text).toEqual(result);
    }
    expect(itemTemplateCsv()).toBe(original.template);
  });

  it('plans bulk price changes the same way', () => {
    for (const { field, method, value, rounding, rows } of original.prices) {
      const mine = pricePlan(items, field as PriceField, method as PriceMethod, value, rounding as Rounding).map(({ item, ...row }) => row);
      expect(asJson(mine), `${field} ${method} ${value}`).toEqual(rows);
    }
  });

  it('plans bulk stock changes the same way', () => {
    for (const { method, value, rows } of original.stocks) {
      expect(stockPlan(items, method as 'add', value).map(({ item, ...row }) => row), `${method} ${value}`).toEqual(rows);
    }
  });
});

describe('HSN search matches the original app', () => {
  const simple = (codes: Parameters<typeof suggest>[0], q: string) => {
    const found = suggest(codes, q);
    return { total: found.items.length, near: found.near, items: found.items.slice(0, 7).map((i) => ({ code: i.code, text: i.text, sac: i.sac, rates: i.rows.map((r) => r.rate + r.sch) })) };
  };

  it('uses the rate chart before the code list has loaded', () => {
    for (const { q, chart, ...expected } of original.hsn.before) {
      expect(simple(null, q), q).toEqual(expected);
      const rows = !q.trim() ? [] : /^[\d\s.\-]+$/.test(q) ? rateByCode(q) : rateByText(q);
      expect(rows.slice(0, 7).map((r) => r.desc), q).toEqual(chart);
    }
  });

  it('uses the official codes once loaded', async () => {
    const codes = await loadCodes();
    for (const { q, ...expected } of original.hsn.loaded) expect(simple(codes, q), q).toEqual(expected);
  });
});
