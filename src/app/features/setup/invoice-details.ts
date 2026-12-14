import { EINVOICE_WARNING } from '../../domain/gstr1';
import { Component, computed, inject } from '@angular/core';
import { DraftStore } from '../../core/draft.service';
import { taxModeOf } from '../../domain/draft';
import { isoDate } from '../../domain/format';
import { financialYearLabel, parseNumber } from '../../domain/numbering';
import { STATES } from '../../domain/values';
import { Toasts } from '../../shared/toasts';

const QUOTE_VALID_DAYS = 15;

/** The Invoice Details tab: number, dates, place of supply, numbering and the turnover question. */
@Component({
  selector: 'app-invoice-details',
  host: { style: 'display: contents' },
  templateUrl: './invoice-details.html',
})
export class InvoiceDetails {
  protected readonly store = inject(DraftStore);
  private readonly toasts = inject(Toasts);

  protected readonly states = STATES;
  protected readonly warning = EINVOICE_WARNING;
  protected readonly meta = computed(() => this.store.draft().meta);
  protected readonly gst = computed(() => taxModeOf(this.store.draft().seller) === 'gst');
  protected readonly next = computed(() => this.store.nextNumber(this.meta().date || isoDate(), this.meta().no));

  protected set(field: 'date' | 'due' | 'pos', value: string): void {
    this.store.change((d) => {
      const meta = { ...d.meta, [field]: value };
      if (field === 'date') {
        if (d.docType === 'quotation' && (!meta.valid || meta.valid < value)) {
          const until = new Date(`${value || isoDate()}T00:00:00`);
          until.setDate(until.getDate() + QUOTE_VALID_DAYS);
          meta.valid = isoDate(until);
        }
        // a date in another financial year takes a number of that year
        const parsed = parseNumber(meta.no);
        if (parsed && parsed.fy !== financialYearLabel(value)) meta.no = this.store.nextNumber(value);
      }
      return { ...d, meta };
    });
  }

  protected resetNumbering(): void {
    if (window.confirm('Start invoice numbers again from 001? Saved invoices stay in the database; only the numbering starts over.')) this.store.resetNumbering();
  }

  protected setTurnover(patch: { bigTurnover?: boolean; everBig?: boolean }): void {
    const monthly = this.store.setTurnover(patch);
    if (monthly) this.toasts.show('Filing changed to Monthly: quarterly filing is only for a yearly turnover up to ₹5 crore.', 'info', { duration: 7000 });
    if (patch.bigTurnover || patch.everBig) this.toasts.show(EINVOICE_WARNING, 'info', { duration: 12000 });
  }
}
