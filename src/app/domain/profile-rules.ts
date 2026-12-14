/** The rules of the three profile lists (businesses, bank accounts, terms sets), as in the original app. */
import { readTable } from './csv';
import { Bank, Seller, TermsSet, TaxMode } from './profiles';
import { normalizeState } from './values';
import { GSTIN_PATTERN, IFSC_PATTERN, accountProblem, emailProblem, gstinStateProblem, phoneProblem, upiProblem } from './validation';

export type ProfileKind = 'seller' | 'bank' | 'terms';
export interface ProfileOf { seller: Seller; bank: Bank; terms: TermsSet }
export type Profile = ProfileOf[ProfileKind];

export const TAX_MODES: [TaxMode, string][] = [
  ['gst', 'GST: a tax invoice with GSTIN, HSN and GST'],
  ['none', 'No tax: a plain bill or bill of supply'],
  ['composition', 'Composition scheme: a bill of supply with no GST'],
  ['own', 'My own tax or fee, for example a mandi fee'],
];
export const COMPOSITION_WORDING = 'Composition taxable person, not eligible to collect tax on supplies';

export function profileTitle<K extends ProfileKind>(kind: K, profile: ProfileOf[K]): string {
  if (kind === 'seller') return (profile as Seller).name;
  if (kind === 'terms') return (profile as TermsSet).profileName;
  const { bank, acc, upi } = profile as Bank;
  return bank.trim() && acc.trim() ? `${bank.trim()} ••••${acc.trim().slice(-4)}` : bank.trim() || acc.trim() || upi.trim() || 'Bank profile';
}

/** Two profiles with the same identity are the same one: no list holds it twice. */
export function profileIdentity<K extends ProfileKind>(kind: K, profile: ProfileOf[K]): string {
  if (kind !== 'bank') return profileTitle(kind, profile).trim().toLowerCase();
  const { bank, acc, upi } = profile as Bank;
  return [bank, acc, upi].map((v) => v.trim().toLowerCase()).join('|');
}

const text = (value: unknown) => String(value ?? '').trim();
const taxModeOfValue = (value: unknown): TaxMode => (value === 'none' || value === 'composition' || value === 'own' ? value : 'gst');

export function normalizeSeller(v: Partial<Record<keyof Seller, unknown>>): Seller {
  return {
    name: text(v.name), gstin: text(v.gstin), addr: text(v.addr), mobile: text(v.mobile), email: text(v.email),
    state: normalizeState(text(v.state)), logo: text(v.logo) || null, sig: text(v.sig) || null, signName: text(v.signName),
    taxMode: taxModeOfValue(v.taxMode), taxName: text(v.taxName), billTitle: text(v.billTitle),
  };
}

export function normalizeBank(v: Partial<Record<keyof Bank, unknown>>): Bank {
  return { bank: text(v.bank), acc: text(v.acc), ifsc: text(v.ifsc), branch: text(v.branch), upi: text(v.upi), qrAmt: Boolean(v.qrAmt) };
}

export function normalizeTermsSet(v: { profileName?: unknown; terms?: unknown }): TermsSet {
  const lines = Array.isArray(v.terms) ? v.terms : String(v.terms ?? '').split(/\r?\n/);
  return { profileName: text(v.profileName), terms: lines.map(text).filter(Boolean) };
}

/** Why a typed or imported profile cannot be saved; '' when it can. */
export function profileProblem<K extends ProfileKind>(kind: K, profile: ProfileOf[K]): string {
  if (kind === 'seller') {
    const s = profile as Seller;
    if (!s.name || !s.addr) return 'Business name and address are required.';
    if (s.taxMode === 'own' && !s.taxName) return 'Enter the name of your tax or fee, for example Mandi fee.';
    if (s.taxMode === 'own' && s.gstin) return 'A seller with a GSTIN cannot use your own tax or fee instead of GST. Choose GST (a tax invoice), or No tax if everything you sell is exempt. Remove the GSTIN only if you are not registered.';
    if (!s.gstin && /tax\s*invoice/i.test(s.billTitle)) return 'A seller without a GSTIN must not call a bill a Tax Invoice or charge GST (section 32). Use BILL or Cash memo.';
    if (s.taxMode === 'composition' && !s.gstin) return 'A composition scheme seller has a GSTIN. Enter it, or choose another tax type.';
    const details = phoneProblem(s.mobile) || emailProblem(s.email) || gstinStateProblem(s.gstin, s.state);
    if (details) return details;
    if (s.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email)) return 'Enter a valid business email address.';
    if (s.gstin && !GSTIN_PATTERN.test(s.gstin.toUpperCase())) return 'Enter a valid GSTIN or leave it blank.';
    return '';
  }
  if (kind === 'bank') {
    const b = profile as Bank;
    if (!b.bank) return 'Bank name is required.';
    if (b.ifsc && !IFSC_PATTERN.test(b.ifsc.toUpperCase())) return 'Enter a valid IFSC code or leave it blank.';
    return accountProblem(b.acc) || upiProblem(b.upi);
  }
  const t = profile as TermsSet;
  return !t.profileName || !t.terms.length ? 'Set name and at least one term are required.' : '';
}

/* ----- import and templates ----- */

function withoutExamples<T>(list: T[], nameOf: (item: T) => string): T[] {
  const kept = list.filter((item) => !/^example\b/i.test(nameOf(item)));
  if (!kept.length && list.length) throw new Error('The file only has the example row. Add your own details below it (or replace it), then import again.');
  return kept;
}

/** The profiles of a CSV file, whether imported or read from the data folder: every row must pass the form checks. */
export function readProfileImport<K extends ProfileKind>(kind: K, file: string): ProfileOf[K][] {
  const table = readTable(file);
  if (!table.headers.length) throw new Error('The CSV file is empty.');
  const column = (...names: string[]) => table.column(...names);
  const required = (...names: string[]) => {
    const index = column(...names);
    if (index < 0) throw new Error(`The CSV is missing a required column: ${names[0]}.`);
    return index;
  };
  const rows = table.rows.filter((row) => row.some((v) => v.trim()));
  const at = (row: string[], index: number) => (index < 0 ? '' : row[index] || '');
  const checked = <T extends Profile>(list: T[], nameless: string, nameOf: (p: T) => string): T[] => {
    for (const profile of list) {
      const problem = profileProblem(kind, profile as ProfileOf[K]);
      if (problem) throw new Error(`${nameOf(profile) || nameless}: ${problem}`);
    }
    return list;
  };

  if (kind === 'seller') {
    const c = {
      name: required('name', 'businessname'), gstin: column('gstin'), taxMode: column('taxtype', 'taxmode'), taxName: column('taxname', 'feename'),
      billTitle: column('billtitle', 'title'), addr: required('address', 'addr', 'billingaddress'), mobile: column('mobile', 'phone'),
      email: column('email'), state: column('state', 'sellerstate'), logo: column('logo', 'logourl', 'logopath'),
      sig: column('signature', 'sig', 'signatureimage'), signName: column('signaturename', 'signname', 'namebelowsignature', 'nameshownbelowsignature'),
    };
    const list = rows.map((row) => normalizeSeller(Object.fromEntries(Object.entries(c).map(([key, index]) => [key, at(row, index)]))));
    return checked(withoutExamples(list, (p) => p.name), 'A row without a business name', (p) => p.name) as ProfileOf[K][];
  }
  if (kind === 'bank') {
    const c = {
      bank: required('bank', 'bankname'), acc: column('account', 'accountnumber', 'acc'), ifsc: column('ifsc'), branch: column('branch'),
      upi: column('upi', 'upiid'), qrAmt: column('includeinvoicetotal', 'includeinvoicetotalinqr', 'qramt', 'includeamount'),
    };
    const list = rows.map((row) => normalizeBank({
      bank: at(row, c.bank), acc: at(row, c.acc), ifsc: at(row, c.ifsc), branch: at(row, c.branch), upi: at(row, c.upi),
      qrAmt: /^(true|yes|1)$/i.test(at(row, c.qrAmt)),
    }));
    return checked(withoutExamples(list, (p) => p.bank), 'A row without a bank name', (p) => p.bank) as ProfileOf[K][];
  }
  const nameColumn = required('setname', 'profilename', 'name');
  const termColumn = required('term', 'terms', 'condition');
  const sets = new Map<string, TermsSet>();
  for (const row of table.rows) {
    const name = at(row, nameColumn).trim();
    const term = at(row, termColumn).trim();
    if (!name && !term) continue;
    if (!name || !term) throw new Error('Every terms CSV row needs both a set name and a term.');
    const key = name.toLowerCase();
    if (!sets.has(key)) sets.set(key, { profileName: name, terms: [] });
    sets.get(key)!.terms.push(term);
  }
  const list = withoutExamples([...sets.values()].map(normalizeTermsSet), (p) => p.profileName);
  const problem = list.map((p) => profileProblem('terms', p)).find(Boolean);
  if (problem) throw new Error(problem);
  return list as ProfileOf[K][];
}

/** The fields and order of each "Add …" drawer, with one example that is never imported. */
export function profileTemplateCsv(kind: ProfileKind): string {
  const rows = kind === 'seller' ? [
    ['Business name', 'GSTIN', 'Show GSTIN on invoices', 'Tax type', 'Tax name', 'Bill title', 'Address', 'Mobile', 'Email', 'Seller state', 'Name shown below signature'],
    ['EXAMPLE - Sunrise Traders (this row is not imported)', '07ABCPE1234F1ZD', 'yes', 'gst', '', '', 'Shop 12, Market Road, New Delhi 110001', '9876543210', 'sunrise@example.com', 'Delhi', 'Rakesh Kumar'],
  ] : kind === 'bank' ? [
    ['Bank name', 'Account number', 'IFSC', 'Branch', 'UPI ID', 'Include invoice total in QR'],
    ['EXAMPLE - State Bank of India (this row is not imported)', '12345678901', 'SBIN0001234', 'Karol Bagh, New Delhi', 'sunrisetraders@okaxis', 'yes'],
  ] : [
    ['Set name', 'Term'],
    ['EXAMPLE - Standard terms (these rows are not imported)', 'Goods once sold will not be taken back.'],
    ['EXAMPLE - Standard terms (these rows are not imported)', 'Payment is due within 15 days of the invoice date.'],
  ];
  return `﻿${rows.map((row) => row.map((v) => `"${v.replace(/"/g, '""')}"`).join(',')).join('\r\n')}\r\n`;
}
