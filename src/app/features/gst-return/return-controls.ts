import { Component, computed, inject, input } from '@angular/core';
import { DraftStore } from '../../core/draft.service';
import { returnGstin, returnPeriod, showAllProblems } from '../../core/return-view';
import { EINVOICE_WARNING, filedPeriods, periodOf } from '../../domain/gstr1';
import { Toasts } from '../../shared/toasts';
import { ReturnSource } from './return-source';

/** How often the return is filed and for which period; GSTR-1 also keeps "filed" and the turnover answer here. */
@Component({
  selector: 'app-return-controls',
  host: { style: 'display: contents' },
  template: `
    @let s = source.settings();
    @let data = source.data();
    <div class="gstr1-controls">
      <label class="gstr1-field">Filing<select class="form-select form-select-sm" data-gstr1-frequency (change)="chooseFrequency($any($event.target).value)"><option value="monthly" [selected]="s.frequency === 'monthly'">Monthly</option><option value="quarterly" [selected]="s.frequency === 'quarterly'" [disabled]="s.bigTurnover">Quarterly (QRMP)</option></select></label>
      <label class="gstr1-field">{{ quarterly() ? 'Quarter' : 'Month' }}<select class="form-select form-select-sm" data-gstr1-period (change)="choosePeriod($any($event.target).value)">@for (p of source.periods(); track p.id) {<option [value]="p.id" [selected]="p.id === data.period.id">{{ p.label }}</option>}</select></label>
      @if (data.gstins.length > 1) {
        <label class="gstr1-field">Business GSTIN<select class="form-select form-select-sm" data-gstr1-gstin (change)="gstin.set($any($event.target).value)">@for (g of data.gstins; track g) {<option [value]="g" [selected]="g === data.chosen">{{ g }}</option>}</select></label>
      }
      @if (full()) {
        <label class="gstr1-check"><input type="checkbox" class="form-check-input" [attr.data-gstr1-filed]="data.period.id" [checked]="filed()" (change)="setFiled($any($event.target).checked)"> I have filed {{ quarterly() ? 'this quarter' : 'this month' }} <span class="text-muted">(locks cancelling and changing documents dated in it)</span></label>
        <label class="gstr1-check"><input type="checkbox" class="form-check-input" data-gstr1-big [checked]="s.bigTurnover" (change)="setBig($any($event.target).checked)"> Last financial year's turnover was above ₹5 crore, all your GST registrations under the same PAN added together <span class="text-muted">(monthly filing only, 6-digit HSN)</span></label>
        @if (s.bigTurnover || s.everBig) {<div class="einvoice-warning" role="note"><strong>E-invoicing is not covered.</strong> {{ warning }}</div>}
      }
    </div>
  `,
})
export class ReturnControls {
  protected readonly source = inject(ReturnSource);
  private readonly store = inject(DraftStore);
  private readonly toasts = inject(Toasts);
  readonly full = input(false);

  protected readonly warning = EINVOICE_WARNING;
  protected readonly gstin = returnGstin;
  protected readonly quarterly = computed(() => this.source.settings().frequency === 'quarterly');
  protected readonly filed = computed(() => filedPeriods(this.source.settings()).includes(this.source.data().period.id));

  protected chooseFrequency(frequency: string): void {
    returnPeriod.set('');
    void this.store.setReturns({ frequency });
  }

  protected choosePeriod(id: string): void {
    returnPeriod.set(id);
    showAllProblems.set(false);
  }

  protected setFiled(on: boolean): void {
    const id = this.source.data().period.id, filed = filedPeriods(this.source.settings());
    returnPeriod.set(id);
    void this.store.setReturns({ filed: on ? [...new Set([...filed, id])] : filed.filter((x) => x !== id) });
    const { label } = periodOf(id);
    this.toasts.show(on ? `${label} is marked as filed. Its invoices and notes are now locked.` : `${label} is open again.`, 'info', { duration: 6000 });
  }

  protected setBig(on: boolean): void {
    if (on && this.source.settings().frequency === 'quarterly') {
      returnPeriod.set('');
      showAllProblems.set(false);
      this.toasts.show('Filing changed to Monthly: quarterly filing is only for a yearly turnover up to ₹5 crore.', 'info', { duration: 7000 });
    }
    void this.store.setReturns({ bigTurnover: on });
  }
}
