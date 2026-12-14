/** The tax an item carries on an invoice, which depends on the tax type of the business. */
import { taxModeOf } from './draft';
import { Item, normalizeGst } from './items';

type Loose = Record<string, any>;

export const itemTax = (doc: Loose, item: Partial<Item>): number => {
  const mode = taxModeOf(doc['seller']);
  return mode === 'none' ? 0 : mode === 'own' ? (Number(item.fee) > 0 ? Number(item.fee) : 0) : normalizeGst(item.gst);
};

/** Puts the right tax on every row after the business (and so its tax type) changes. */
export function refreshRowTaxes(doc: Loose, previous: string, items: readonly Item[]): void {
  const mode = taxModeOf(doc['seller']);
  if (mode !== 'gst' && doc['priceMode'] === 'incl') doc['priceMode'] = 'excl';
  const key = (value: unknown) => String(value || '').trim().toLowerCase();
  const byName = new Map(items.map((i) => [key(i.name), i]));
  for (const row of doc['items'] as Loose[]) {
    const item = byName.get(key(row['name']));
    if (mode === 'none') row['gst'] = 0;
    else if (item) row['gst'] = itemTax(doc, item);
    else if (mode === 'own' && previous !== 'own') row['gst'] = 0;
  }
}
