/** seller.csv, bank.csv and terms.csv. Form checks (GSTIN, IFSC and so on) come with the setup page. */
import { readTable, toCsv } from './csv';
import { normalizeState } from './values';

export type TaxMode = 'gst' | 'none' | 'composition' | 'own';

export interface Seller {
  name: string;
  gstin: string;
  addr: string;
  mobile: string;
  email: string;
  state: string;
  logo: string | null;
  sig: string | null;
  signName: string;
  taxMode: TaxMode;
  taxName: string;
  billTitle: string;
}

export interface Bank { bank: string; acc: string; ifsc: string; branch: string; upi: string; qrAmt: boolean }
export interface TermsSet { profileName: string; terms: string[] }

const SELLER_HEADERS = ['name', 'gstin', 'address', 'mobile', 'email', 'state', 'logo', 'signature', 'signature_name', 'show_gstin', 'tax_type', 'tax_name', 'bill_title'];
const BANK_HEADERS = ['bank', 'account', 'ifsc', 'branch', 'upi', 'include_invoice_total'];
const TERMS_HEADERS = ['set_name', 'term'];

const isExample = (name: string) => /^example\b/i.test(name);
const taxMode = (value: string): TaxMode => (value === 'none' || value === 'composition' || value === 'own' ? value : 'gst');

function open(file: string, text: string) {
  const table = readTable(text);
  if (!table.headers.length) throw new Error('The CSV file is empty.');
  const required = (...names: string[]) => {
    const index = table.column(...names);
    if (index < 0) throw new Error(`${file} is missing a required column: ${names[0]}.`);
    return index;
  };
  const value = (row: string[], index: number) => (index < 0 ? '' : String(row[index] || '').trim());
  return { table, required, value };
}

export function parseSellers(text: string): Seller[] {
  const { table, required, value } = open('seller.csv', text);
  const c = {
    name: required('name', 'businessname'),
    addr: required('address', 'addr', 'billingaddress'),
    gstin: table.column('gstin'),
    taxMode: table.column('taxtype', 'taxmode'),
    taxName: table.column('taxname', 'feename'),
    billTitle: table.column('billtitle', 'title'),
    mobile: table.column('mobile', 'phone'),
    email: table.column('email'),
    state: table.column('state', 'sellerstate'),
    logo: table.column('logo', 'logourl', 'logopath'),
    sig: table.column('signature', 'sig', 'signatureimage'),
    signName: table.column('signaturename', 'signname', 'namebelowsignature', 'nameshownbelowsignature'),
  };
  return table.rows
    .map((row) => ({
      name: value(row, c.name),
      gstin: value(row, c.gstin),
      addr: value(row, c.addr),
      mobile: value(row, c.mobile),
      email: value(row, c.email),
      state: normalizeState(value(row, c.state)),
      logo: value(row, c.logo) || null,
      sig: value(row, c.sig) || null,
      signName: value(row, c.signName),
      taxMode: taxMode(value(row, c.taxMode)),
      taxName: value(row, c.taxName),
      billTitle: value(row, c.billTitle),
    }))
    .filter((seller) => !isExample(seller.name));
}

export function sellersCsv(list: readonly Seller[]): string {
  return toCsv(SELLER_HEADERS, list.map((s) => [
    s.name, s.gstin, s.addr, s.mobile, s.email, s.state, s.logo || '', s.sig || '', s.signName,
    'true', // the GSTIN is always shown
    s.taxMode, s.taxName, s.billTitle,
  ]));
}

export function parseBanks(text: string): Bank[] {
  const { table, required, value } = open('bank.csv', text);
  const c = {
    bank: required('bank', 'bankname'),
    acc: table.column('account', 'accountnumber', 'acc'),
    ifsc: table.column('ifsc'),
    branch: table.column('branch'),
    upi: table.column('upi', 'upiid'),
    qrAmt: table.column('includeinvoicetotal', 'includeinvoicetotalinqr', 'qramt', 'includeamount'),
  };
  return table.rows
    .map((row) => ({
      bank: value(row, c.bank),
      acc: value(row, c.acc),
      ifsc: value(row, c.ifsc),
      branch: value(row, c.branch),
      upi: value(row, c.upi),
      qrAmt: /^(true|yes|1)$/i.test(value(row, c.qrAmt)),
    }))
    .filter((bank) => !isExample(bank.bank));
}

export function banksCsv(list: readonly Bank[]): string {
  return toCsv(BANK_HEADERS, list.map((b) => [b.bank, b.acc, b.ifsc, b.branch, b.upi, b.qrAmt ? 'true' : 'false']));
}

export function parseTerms(text: string): TermsSet[] {
  const { table, required, value } = open('terms.csv', text);
  const nameColumn = required('setname', 'profilename', 'name');
  const termColumn = required('term', 'terms', 'condition');
  const sets = new Map<string, TermsSet>();
  for (const row of table.rows) {
    const name = value(row, nameColumn);
    const term = value(row, termColumn);
    if (!name && !term) continue;
    if (!name || !term) throw new Error('Every terms CSV row needs both a set name and a term.');
    const key = name.toLowerCase();
    if (!sets.has(key)) sets.set(key, { profileName: name, terms: [] });
    sets.get(key)!.terms.push(term);
  }
  return [...sets.values()].filter((set) => !isExample(set.profileName));
}

export function termsCsv(list: readonly TermsSet[]): string {
  return toCsv(TERMS_HEADERS, list.flatMap((set) => set.terms.map((term) => [set.profileName, term])));
}

/** Why rewriting the file would lose something; '' when it would not. */
export function profilesSaveRisk(kind: 'seller' | 'bank' | 'terms', text: string): string {
  const table = readTable(text);
  const names = {
    seller: [['name', 'businessname'], ['gstin'], ['address', 'addr', 'billingaddress'], ['mobile', 'phone'], ['email'], ['state', 'sellerstate'],
      ['logo', 'logourl', 'logopath'], ['signature', 'sig', 'signatureimage'], ['signaturename', 'signname', 'namebelowsignature', 'nameshownbelowsignature'],
      ['showgstin', 'showgstinoninvoices', 'showmygstinoninvoices'], ['taxtype', 'taxmode'], ['taxname', 'feename'], ['billtitle', 'title']],
    bank: [['bank', 'bankname'], ['account', 'accountnumber', 'acc'], ['ifsc'], ['branch'], ['upi', 'upiid'],
      ['includeinvoicetotal', 'includeinvoicetotalinqr', 'qramt', 'includeamount']],
    terms: [['setname', 'profilename', 'name'], ['term', 'terms', 'condition']],
  }[kind];
  const used = names.filter((alternatives) => table.column(...alternatives) >= 0).length;
  return used !== table.headers.length ? 'it has columns the app does not know' : '';
}
