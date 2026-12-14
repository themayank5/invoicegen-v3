/** Reads every data file in the chosen folder. Nothing is ever written here. */
import { Customer, parseCustomers } from '../../domain/customers';
import { Expense, parseExpenses } from '../../domain/expenses';
import { InvoiceRecord, parseInvoices } from '../../domain/invoices';
import { Item, parseItems } from '../../domain/items';
import { Payment, parsePayments } from '../../domain/payments';
import { Bank, Seller, TermsSet } from '../../domain/profiles';
import { readProfileImport } from '../../domain/profile-rules';
import { Purchase, Supplier, Supply, parsePurchases, parseSuppliers, parseSupplies } from '../../domain/purchases';
import { taxModeOf } from '../../domain/draft';
import { isSampleReadme } from './folder-checks';
import { SETTINGS_FILE, Settings, parseSettings } from './settings-file';

export interface DatabaseData {
  customers: Customer[];
  items: Item[];
  sellers: Seller[];
  banks: Bank[];
  terms: TermsSet[];
  invoices: InvoiceRecord[];
  payments: Payment[];
  suppliers: Supplier[];
  purchases: Purchase[];
  supplies: Supply[];
  expenses: Expense[];
  /** From app-settings.json: yearly turnover above ₹5 crore. */
  bigTurnover: boolean;
  /** The whole of app-settings.json, or null when the folder has none. */
  settings: Settings | null;
  /** The downloadable sample folder, with made-up data. */
  sample: boolean;
}

/** The part of the browser's folder handle that reading needs. */
export interface ReadableFolder {
  getFileHandle(name: string): Promise<{ getFile(): Promise<{ text(): Promise<string> }> }>;
}

async function readText(folder: ReadableFolder, name: string): Promise<string | null> {
  try {
    return await (await (await folder.getFileHandle(name)).getFile()).text();
  } catch (error) {
    if ((error as Error).name === 'NotFoundError') return null;
    throw error;
  }
}

function parse<T>(name: string, text: string, parser: (text: string) => T[]): T[] {
  try {
    return parser(text);
  } catch (error) {
    throw new Error(`${name}: ${(error as Error).message}`);
  }
}

// a damaged settings file reads as none: it must not stop the data from opening
const bigTurnover = (settings: Settings | null) => (settings?.['gstr1'] as { bigTurnover?: unknown } | undefined)?.bigTurnover === true;

/** `active`: the business on the invoice, when one is chosen; otherwise the first profile's tax type is used. */
export async function readFolder(folder: ReadableFolder, active?: { name: string; taxMode?: string }): Promise<DatabaseData> {
  // the six files every data folder has
  async function required<T>(name: string, parser: (text: string) => T[]): Promise<T[]> {
    const text = await readText(folder, name);
    if (text === null) throw new Error(`The selected csv folder is missing ${name}. Choose a folder that has all six data files, or an empty folder to start fresh.`);
    return parse(name, text, parser);
  }
  // added later to the app, so an older folder may not have them
  async function optional<T>(name: string, parser: (text: string) => T[]): Promise<T[]> {
    const text = await readText(folder, name);
    return text?.trim() ? parse(name, text, parser) : [];
  }

  const sellers = await required('seller.csv', (text) => readProfileImport('seller', text));
  const gstSeller = taxModeOf(active?.name ? active : sellers[0]) === 'gst';

  const settings = parseSettings(await readText(folder, SETTINGS_FILE));

  return {
    sellers,
    customers: await required('customers.csv', parseCustomers),
    items: await required('items.csv', (text) => parseItems(text, gstSeller)),
    banks: await required('bank.csv', (text) => readProfileImport('bank', text)),
    terms: await required('terms.csv', (text) => readProfileImport('terms', text)),
    invoices: await required('invoices.csv', parseInvoices),
    payments: await optional('payments.csv', parsePayments),
    suppliers: await optional('suppliers.csv', parseSuppliers),
    purchases: await optional('purchases.csv', parsePurchases),
    supplies: await optional('supplies.csv', parseSupplies),
    expenses: await optional('expenses.csv', parseExpenses),
    bigTurnover: bigTurnover(settings),
    settings,
    sample: isSampleReadme(await readText(folder, 'README.txt')),
  };
}
