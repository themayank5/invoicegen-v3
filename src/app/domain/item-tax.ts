import { ItemRules, TaxMode } from './items';
import { Seller } from './profiles';

export interface ItemTax extends ItemRules {
  /** Fields the item forms ask for: one for each tax type any of your business profiles uses. */
  askGst: boolean;
  askFee: boolean;
  askHsn: boolean;
  showHsn: boolean; // in the list
  feeName: string; // on the forms
  taxName: string; // the list's column, for the active business
}

const modeOf = (s: Seller | undefined): TaxMode => (s?.taxMode === 'own' ? 'own' : s?.taxMode === 'none' || s?.taxMode === 'composition' ? 'none' : 'gst');

export function itemTax(sellers: readonly Seller[], bigTurnover: boolean, active: Seller | undefined = sellers[0]): ItemTax {
  const taxMode = modeOf(active);
  const modes = new Set([taxMode, ...sellers.map(modeOf)]);
  const own = sellers.find((s) => modeOf(s) === 'own' && s.taxName.trim()) ?? (taxMode === 'own' ? active : undefined);
  const showHsn = taxMode === 'gst' || (taxMode === 'none' && Boolean(active?.gstin));
  return {
    taxMode,
    bigTurnover: taxMode === 'gst' && bigTurnover,
    askGst: modes.has('gst'),
    askFee: modes.has('own'),
    askHsn: modes.has('gst') || sellers.some((s) => modeOf(s) === 'none' && s.gstin) || showHsn,
    showHsn,
    feeName: own ? own.taxName.trim() || 'Fee' : 'Own tax',
    taxName: active?.taxName.trim() || 'Fee',
  };
}
