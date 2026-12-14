import { Component, computed, inject, input, output, signal } from '@angular/core';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { Customer } from '../../domain/customers';
import { isoDate, rupees, sameName, shortDate } from '../../domain/format';
import { InvoiceRecord, InvoiceStatus } from '../../domain/invoices';
import { dueInfo, gstAmount, itemsBought, paymentState, quantityText } from '../../domain/ledger';
import { STATES, money2, normalizeState } from '../../domain/values';
import { checkGstin } from '../../domain/validation';
import { whatsappNumber } from '../../shared/download';
import { GstinStatus } from '../../shared/gstin';

const STATUS: Record<InvoiceStatus, [string, string]> = {
  draft: ['Draft', 'text-bg-warning'], quotation: ['Quotation', 'text-bg-info'], creditnote: ['Credit note', 'text-bg-secondary'],
  debitnote: ['Debit note', 'text-bg-secondary'], cancelled: ['Cancelled', 'text-bg-secondary'], saved: ['Saved', 'text-bg-success'],
};

function ago(iso: string): string {
  const days = Math.max(0, Math.floor((Date.now() - new Date(`${iso}T00:00:00`).getTime()) / 86400000));
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : days < 60 ? `${days} days ago`
    : days < 730 ? `${Math.round(days / 30)} months ago` : `${Math.round(days / 365)} years ago`;
}

@Component({
  selector: 'app-customer-detail',
  imports: [GstinStatus],
  templateUrl: './customer-detail.html',
  host: { '(document:keydown.escape)': 'closed.emit()' },
})
export class CustomerDetail {
  readonly customer = input.required<Customer>();
  readonly closed = output<void>();
  readonly edit = output<void>();
  readonly statement = output<void>();
  readonly invoice = output<void>();
  readonly view = output<InvoiceRecord>();

  private readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  protected readonly money = rupees;
  protected readonly date = shortDate;
  protected readonly ago = ago;
  protected readonly qty = quantityText;
  protected readonly status = STATUS;
  protected readonly copied = signal('');

  protected readonly info = computed(() => {
    const c = this.customer();
    const data = this.database.data()!;
    const history = data.invoices.filter((r) => sameName(r.customerName, c.name))
      .sort((a, b) => String(b.invoiceDate || '').localeCompare(String(a.invoiceDate || '')));
    const saved = history.filter((r) => r.status === 'saved');
    const total = saved.reduce((sum, r) => sum + (r.total || 0), 0);
    const today = isoDate();
    const payments = saved.map((r: InvoiceRecord) => ({ r, state: paymentState(data, r) }));
    const received = money2(payments.reduce((sum, p) => sum + p.state.paid, 0));
    const dates = saved.map((r) => r.invoiceDate).filter(Boolean).sort();

    const gstin = checkGstin(c.gstin);
    const code = c.gstin.trim().match(/^(\d{2})/)?.[1];
    const stateName = STATES.find(([s]) => s === code)?.[1];
    const sellerCode = normalizeState(this.store.business()?.state);
    const missing: string[] = [];
    if (!c.phone.trim()) missing.push('No phone number – the customer can’t be reached on WhatsApp.');
    if (!c.gstin.trim()) missing.push('No GSTIN – invoices are billed as an unregistered customer.');

    return {
      history, saved: saved.length, total,
      drafts: history.filter((r) => r.status === 'draft').length,
      gst: saved.reduce((sum, r) => sum + gstAmount(r), 0),
      owed: money2(payments.reduce((sum, p) => sum + p.state.due, 0)),
      received,
      receivedPercent: Math.round(total ? (received / total) * 100 : 0),
      overdue: payments.filter((p) => dueInfo(p.r, p.state, today).overdue).length,
      first: dates[0] ?? '',
      last: dates[dates.length - 1] ?? '',
      items: itemsBought(saved),
      gstin,
      state: stateName ? `${stateName} (${code})` : '',
      tax: stateName && sellerCode ? (code === sellerCode ? 'CGST + SGST (same state)' : 'IGST (other state)') : '',
      whatsapp: whatsappNumber(c.phone),
      missing,
    };
  });

  protected wa(phone: string): string {
    return whatsappNumber(phone);
  }

  protected tel(phone: string): string {
    return phone.replace(/[^\d+]/g, '');
  }

  protected async copy(value: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      this.copied.set(value);
      setTimeout(() => this.copied.set(''), 1400);
    } catch (error) {
      console.warn('Could not copy to the clipboard.', error);
    }
  }
}
