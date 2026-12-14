import { pick, readTable, toCsv } from './csv';
import { isYes, money2, newRecordId } from './values';

export const PAYMENT_MODES = ['cash', 'upi', 'bank', 'cheque', 'card', 'other', 'credit'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

const PAY_LABELS: Record<PaymentMode, string> = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer', cheque: 'Cheque', card: 'Card', other: 'Other', credit: 'Customer credit' };

/** The ways money can be paid. "credit" (a customer's credit) is not one the user picks here. */
export const PAY_CHOICES: [PaymentMode, string][] = PAYMENT_MODES.filter((mode) => mode !== 'credit').map((mode) => [mode, PAY_LABELS[mode]]);

export const payModeLabel = (mode: string): string => PAY_LABELS[mode as PaymentMode] ?? PAY_LABELS.other;

// the "Paid by" box starts with whatever was used last: the same key as the original app
const PAY_MODE_KEY = 'gst_invoice_pay_mode_v1';

export function defaultPayMode(): string {
  try {
    const mode = localStorage.getItem(PAY_MODE_KEY);
    return PAY_CHOICES.some(([key]) => key === mode) ? mode! : 'cash';
  } catch {
    return 'cash';
  }
}

export function rememberPayMode(mode: string): void {
  try {
    localStorage.setItem(PAY_MODE_KEY, mode);
  } catch {
    /* storage blocked */
  }
}

export interface Payment {
  id: string;
  date: string;
  invoiceNo: string;
  customerName: string;
  amount: number;
  mode: PaymentMode;
  reference: string;
  note: string;
  auto: boolean;
}

export function parsePayments(text: string): Payment[] {
  const t = readTable(text);
  const columns = {
    id: t.column('paymentid', 'id'), date: t.column('date', 'paymentdate'),
    invoiceNo: t.column('invoiceno', 'invoice', 'invoicenumber'), customerName: t.column('customername', 'customer'),
    amount: t.column('amount'), mode: t.column('mode', 'paymentmode'),
    reference: t.column('reference', 'ref', 'referenceno'), note: t.column('note', 'notes'), auto: t.column('auto'),
  };
  return t.rows
    .map((row) => {
      const v = pick(row, columns);
      return {
        ...v,
        id: v.id || newRecordId('P'),
        amount: money2(v.amount),
        mode: PAYMENT_MODES.find((mode) => mode === v.mode.toLowerCase()) ?? ('other' as const),
        auto: isYes(v.auto),
      };
    })
    .filter((p) => p.invoiceNo && p.amount > 0);
}

export function paymentsCsv(list: readonly Payment[]): string {
  return toCsv(
    ['payment_id', 'date', 'invoice_no', 'customer_name', 'amount', 'mode', 'reference', 'note', 'auto'],
    list.map((p) => [p.id, p.date, p.invoiceNo, p.customerName, money2(p.amount).toFixed(2), p.mode, p.reference, p.note, p.auto ? 'yes' : '']),
  );
}
