/**
 * The invoice being made, kept in this browser under the same key and shape as the original app.
 * It holds which business, bank account and terms are "active". The invoice page will edit the rest.
 */
import { Bank, Seller, TermsSet, TaxMode } from './profiles';
import { isoDate } from './format';
import { STATES } from './values';

export const DRAFT_KEY = 'gst_invoice_v1';

export interface DraftSeller {
  name: string; gstin: string; addr: string; mobile: string; email: string; state: string; logo: string | null;
  showGstin?: boolean; taxMode?: TaxMode; taxName?: string; billTitle?: string;
}

export interface Draft {
  seller: DraftSeller;
  meta: { no: string; date: string; due: string; pos: string; valid?: string };
  customer: { name: string; gstin: string; [key: string]: unknown };
  items: { name: string; [key: string]: unknown }[];
  bank: Bank;
  sign: { sig: string | null; companyName: string };
  terms: { list: string[] };
  docType: string;
  [key: string]: unknown;
}

export function blankDraft(today = isoDate()): Draft {
  return {
    seller: { name: '', gstin: '', addr: '', mobile: '', email: '', state: '', logo: null },
    meta: { no: '', date: today, due: '', pos: '' },
    customer: { name: '', gstin: '', phone: '', email: '', billing: '', shipSame: true, shipping: '', shippingPhone: '', shippingEmail: '' },
    items: [{ name: '', hsn: '', rate: '', qty: '', unit: 'Nos', unitExplicit: false, gst: '', disc: '' }],
    bank: { bank: '', acc: '', ifsc: '', branch: '', upi: '', qrAmt: false },
    sign: { sig: null, companyName: '' },
    terms: { list: [''] },
    priceMode: 'excl', round: false, copies: 1, docType: 'invoice', lang: 'en', watermark: 'paid', paper: '',
    discount: { type: 'percent', value: '' },
    style: {
      template: 'classic', accent: '#000000', showLogo: true, compact: false, fontSize: 'md', logoPosition: 'right',
      showBank: true, showQr: true, showSignature: true, showTerms: true,
    },
  };
}

/** A stored draft, completed where an older one lacks a part. */
export function parseDraft(saved: string | null): Draft {
  const blank = blankDraft();
  try {
    const data = JSON.parse(saved ?? '') as Partial<Draft>;
    if (!data || typeof data !== 'object') return blank;
    const draft: Draft = {
      ...blank, ...data,
      seller: { ...blank.seller, ...data.seller }, meta: { ...blank.meta, ...data.meta },
      customer: { ...blank.customer, ...data.customer }, bank: { ...blank.bank, ...data.bank },
      sign: { ...blank.sign, ...data.sign }, terms: { list: Array.isArray(data.terms?.list) ? data.terms.list : blank.terms.list },
      items: Array.isArray(data.items) ? data.items : blank.items,
    };
    // invoices saved before watermarks existed start with the default
    if (draft['watermark'] === 'draft') draft['watermark'] = 'paid';
    // a ₹ discount is always taken off before GST now
    const discount = draft['discount'] as { basis?: string } | undefined;
    if (discount?.basis === 'final') draft['discount'] = { ...discount, basis: 'taxable' };
    if (!draft.meta.pos) draft.meta.pos = placeOfSupply(draft.customer, draft.seller);
    return draft;
  } catch {
    return blank;
  }
}

export function loadDraft(): Draft {
  try {
    return parseDraft(localStorage.getItem(DRAFT_KEY));
  } catch {
    return blankDraft();
  }
}

export const taxModeRaw = (seller: { taxMode?: string } | undefined): TaxMode =>
  seller?.taxMode === 'none' || seller?.taxMode === 'composition' || seller?.taxMode === 'own' ? seller.taxMode : 'gst';

/** The kind of tax charged: a composition seller charges none. */
export function taxModeOf(seller: { taxMode?: string } | undefined): 'gst' | 'none' | 'own' {
  const mode = taxModeRaw(seller);
  return mode === 'composition' ? 'none' : mode;
}

export function placeOfSupply(customer: { gstin?: string }, seller: { state: string }): string {
  const code = String(customer.gstin ?? '').trim().slice(0, 2);
  return STATES.some(([c]) => c === code) ? code : seller.state;
}

/** Turns a stored picture value into one an <img> can show. */
export type Pictures = (value: string | null) => string;

/** Each business has its own signature: choosing it puts its signature (or none) on the invoice. */
export function applySeller(draft: Draft, profile: Seller, picture: Pictures): Draft {
  const { sig, signName, ...seller } = profile;
  const previous = draft.seller.state;
  const next: DraftSeller = { ...seller, showGstin: true, logo: picture(seller.logo) || null };
  const pos = !draft.meta.pos || draft.meta.pos === previous ? placeOfSupply(draft.customer, next) : draft.meta.pos;
  return { ...draft, seller: next, meta: { ...draft.meta, pos }, sign: { ...draft.sign, sig: picture(sig) || null, companyName: signName || profile.name } };
}

export const applyBank = (draft: Draft, bank: Bank): Draft => ({ ...draft, bank: { ...bank } });
export const applyTerms = (draft: Draft, set: TermsSet): Draft => ({ ...draft, terms: { list: [...set.terms] } });

export function isActiveSeller(draft: Draft, profile: Seller, picture: Pictures): boolean {
  const current = draft.seller;
  if (taxModeRaw(profile) !== taxModeRaw(current) || current.showGstin === false) return false;
  return (['name', 'gstin', 'addr', 'mobile', 'email', 'state', 'taxName', 'billTitle'] as const).every((f) => String(profile[f] ?? '') === String(current[f] ?? ''))
    && picture(profile.logo) === picture(current.logo);
}

export const isActiveBank = (draft: Draft, bank: Bank): boolean =>
  (['bank', 'acc', 'ifsc', 'branch', 'upi', 'qrAmt'] as const).every((f) => String(bank[f] ?? '') === String(draft.bank[f] ?? ''));

export const isActiveTerms = (draft: Draft, set: TermsSet): boolean => JSON.stringify(set.terms) === JSON.stringify(draft.terms.list);

/** There used to be one signature for the whole app: the business on the invoice keeps the one in use. */
export function adoptSignature(sellers: Seller[], { seller, sign }: Draft): Seller[] {
  const index = sellers.findIndex((s) => s.name === seller.name && s.gstin === seller.gstin && s.addr === seller.addr);
  if (!sign.sig || index < 0 || sellers[index].sig) return sellers;
  const signName = sign.companyName && sign.companyName !== sellers[index].name ? sign.companyName : '';
  return sellers.map((s, i) => (i === index ? { ...s, sig: sign.sig, signName } : s));
}
