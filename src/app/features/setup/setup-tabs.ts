export type SetupTab = 'seller' | 'meta' | 'bank' | 'terms';

export const SETUP_TABS: [SetupTab, string][] = [['seller', 'Seller Info'], ['meta', 'Invoice Details'], ['bank', 'Bank & UPI'], ['terms', 'Terms & Conditions']];

/** The line under the page title, per tab. */
export const SETUP_INTROS: Record<SetupTab, string> = {
  seller: 'Manage your business identity, contact details and signature shown on invoices.',
  meta: 'Set the invoice number, dates, and place of supply.',
  bank: 'Manage bank transfer and UPI payment details printed on invoices.',
  terms: 'Manage the terms and conditions shown on invoices.',
};
