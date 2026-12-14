import { readTable, toCsv } from './csv';
import { emailProblem, phoneProblem } from './validation';
import { isNotNo, jsonList } from './values';

export interface Contact { name: string; role: string; phone: string; email: string }
export interface ShipAddress { label: string; address: string; phone: string; email: string }

export interface Customer {
  name: string;
  billing: string;
  phone: string;
  email: string;
  gstin: string;
  active: boolean;
  priceList: 'retail' | 'wholesale';
  contacts: Contact[];
  shippingAddresses: ShipAddress[];
}

const MAX_ENTRIES = 10;
const clean = (value: unknown, max: number) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
type Loose = Record<string, unknown>;
const objects = (value: unknown) => jsonList<Loose>(value).filter((item) => item && typeof item === 'object');

export const normalizeContacts = (value: unknown): Contact[] =>
  objects(value)
    .map((c) => ({ name: clean(c['name'], 80), role: clean(c['role'], 40), phone: clean(c['phone'], 50), email: clean(c['email'], 254) }))
    .filter((c) => c.name || c.phone || c.email)
    .slice(0, MAX_ENTRIES);

export const normalizeShipAddresses = (value: unknown): ShipAddress[] =>
  objects(value)
    .map((a) => ({ label: clean(a['label'], 60), address: String(a['address'] ?? '').trim().slice(0, 500), phone: clean(a['phone'], 50), email: clean(a['email'], 254) }))
    .filter((a) => a.address)
    .slice(0, MAX_ENTRIES);

/**
 * Why rewriting this file would lose something ('' when nothing would be lost):
 * rows the reader skips, or columns it does not know.
 */
export function customersSaveRisk(text: string): string {
  const table = readTable(text);
  const fields = [
    ['name', 'customername', 'businessname'], ['address', 'billing', 'billingaddress'], ['phone', 'mobile', 'phonenumber', 'mobilenumber'],
    ['email', 'emailid'], ['gstin'], ['pricelist', 'pricetype', 'customertype'], ['contacts', 'extracontacts', 'othercontacts'],
    ['shippingaddresses', 'shippingaddress', 'shipto', 'deliveryaddresses', 'deliveryaddress'], ['active', 'status'],
  ];
  const used = fields.filter((names) => table.column(...names) >= 0).length;
  if (used !== table.headers.length) return 'it has columns the app does not know';
  const nameColumn = table.column(...fields[0]);
  const rows = table.rows.filter((row) => !/^example\b/i.test((row[nameColumn] || '').trim()));
  const skipped = rows.length - parseCustomers(text).length;
  return skipped ? `${skipped} row(s) have no name or address, or too many values` : '';
}

/** Two customers are the same if the GSTIN matches or, without one, the name, phone and address. */
export function customerKey(c: Pick<Customer, 'name' | 'phone' | 'billing' | 'gstin'>): string {
  const gstin = c.gstin.trim().toLowerCase();
  return gstin ? `gstin:${gstin}` : `details:${[c.name, c.phone, c.billing].map((v) => v.trim().toLowerCase()).join('|')}`;
}

export function parseCustomers(text: string): Customer[] {
  const table = readTable(text);
  if (!table.headers.length) throw new Error('The CSV file is empty.');
  const columns = {
    name: table.column('name', 'customername', 'businessname'),
    billing: table.column('address', 'billing', 'billingaddress'),
    phone: table.column('phone', 'mobile', 'phonenumber', 'mobilenumber'),
    email: table.column('email', 'emailid'),
    gstin: table.column('gstin'),
    priceList: table.column('pricelist', 'pricetype', 'customertype'),
    contacts: table.column('contacts', 'extracontacts', 'othercontacts'),
    ship: table.column('shippingaddresses', 'shippingaddress', 'shipto', 'deliveryaddresses', 'deliveryaddress'),
    active: table.column('active', 'status'),
  };
  if (columns.name < 0) throw new Error('A "Customer name" column is required.');
  if (columns.billing < 0) throw new Error('A "Billing address" column is required.');

  return table.rows.flatMap((row) => {
    if (row.length > table.headers.length) return [];
    const value = (index: number) => (index < 0 ? '' : String(row[index] || '').trim());
    const name = value(columns.name);
    if (!name || /^example\b/i.test(name) || !value(columns.billing)) return [];
    const ship = value(columns.ship);
    const priceList: Customer['priceList'] = value(columns.priceList).toLowerCase() === 'wholesale' ? 'wholesale' : 'retail';
    return [{
      name,
      billing: value(columns.billing),
      phone: value(columns.phone),
      email: value(columns.email),
      gstin: value(columns.gstin),
      active: isNotNo(value(columns.active)),
      priceList,
      contacts: normalizeContacts(value(columns.contacts)),
      // a plain address, or the list saved by the app
      shippingAddresses: normalizeShipAddresses(/^\s*\[/.test(ship) || !ship ? ship : [{ label: 'Shipping address', address: ship }]),
    }];
  });
}

export function customersCsv(list: readonly Customer[]): string {
  const csv = toCsv(
    ['name', 'address', 'phone', 'email', 'gstin', 'active', 'price_list', 'contacts', 'shipping_addresses'],
    list.map((c) => [
      c.name, c.billing, c.phone, c.email, c.gstin, c.active ? 'yes' : 'no', c.priceList,
      c.contacts.length ? JSON.stringify(c.contacts) : '',
      c.shippingAddresses.length ? JSON.stringify(c.shippingAddresses) : '',
    ]),
  );
  return list.length ? csv : `${csv}\r\n`; // the original app ends an empty customers.csv with a blank line
}

export interface ImportRead {
  customers: Customer[];
  invalidRows: number;
  notes: { examples: number; noAddress: number; phone: number; email: number };
}

/** A CSV the user picked to import: the customers in it, and what was left out. */
export function readImport(text: string): ImportRead {
  const customers = parseCustomers(text);
  const table = readTable(text);
  const name = table.column('name', 'customername', 'businessname');
  const address = table.column('address', 'billing', 'billingaddress');
  const notes = { examples: 0, noAddress: 0, phone: 0, email: 0 };
  let invalidRows = 0;
  for (const row of table.rows) {
    if (row.length > table.headers.length) { invalidRows++; continue; }
    const value = (i: number) => String(row[i] || '').trim();
    if (/^example\b/i.test(value(name))) notes.examples++;
    else if (!value(name)) invalidRows++;
    else if (!value(address)) { notes.noAddress++; invalidRows++; }
  }
  notes.phone = customers.filter((c) => c.phone && phoneProblem(c.phone)).length;
  notes.email = customers.filter((c) => c.email && emailProblem(c.email)).length;
  if (table.rows.length) {
    if (!customers.length && notes.examples && !invalidRows) throw new Error('The file only has the example row. Add your customers below it (or replace it), then import again.');
    if (!customers.length) throw new Error('No valid customer rows were found. Each row needs a customer name and a billing address.');
  }
  return { customers, invalidRows, notes };
}

/** The fields and order of the "Add a customer" form. Its example row is skipped on import. */
export function customerTemplateCsv(): string {
  const rows = [
    ['Customer name', 'GSTIN', 'Phone', 'Email', 'Billing address', 'Shipping address', 'Price list', 'Active'],
    ['EXAMPLE - Sharma General Store (this row is not imported)', '07ABCPE1234F1ZD', '9876543210', 'sharma.store@example.com', '12 Gandhi Road, Karol Bagh, New Delhi 110005', 'Plot 5, Okhla Industrial Area, New Delhi 110020', 'Retail', 'yes'],
  ];
  return `\uFEFF${rows.map((row) => row.map((value) => `"${value.replace(/"/g, '""')}"`).join(',')).join('\r\n')}\r\n`;
}
