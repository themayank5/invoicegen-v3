import { Component, computed, inject, input } from '@angular/core';
import { GST_PORTAL_URL, checkGstin } from '../domain/validation';
import { Toasts } from './toasts';

/** "badge": the short warning in a table. "hint": the full line under a GSTIN box. */
@Component({
  selector: 'app-gstin-status',
  // in a table the badge and the link sit straight in the cell, which matters when phones lay the cell out
  host: { '[style.display]': "variant() === 'badge' ? 'contents' : null" },
  template: `
    @let c = check();
    @if (variant() === 'badge') {
      @if (c.status === 'error') { <span class="badge text-bg-danger" [title]="c.message">Invalid</span> }
      @if (c.status === 'warn') {
        <span class="badge text-bg-warning" [title]="c.message">May be wrong</span>&ngsp;
        <button type="button" class="gstin-verify-link" title="Copies the GSTIN and opens the GST portal's Search Taxpayer page" (click)="verify($event)">Verify ↗</button>
      }
    } @else if (c.status === 'error') {
      <span class="gstin-msg is-error">✕ {{ c.message }}</span>
    } @else if (c.status !== 'empty') {
      <span class="gstin-msg" [class.is-ok]="c.status === 'ok'" [class.is-warn]="c.status === 'warn'">{{ c.status === 'ok' ? '✓' : '⚠' }} {{ c.message }}</span>&ngsp;
      <button type="button" class="btn btn-link btn-sm p-0 gstin-verify" title="Copies the GSTIN and opens the official GST portal search page" (click)="verify($event)">Verify on GST portal ↗</button>
    }
  `,
})
export class GstinStatus {
  readonly value = input.required<string>();
  readonly variant = input<'badge' | 'hint'>('hint');
  protected readonly check = computed(() => checkGstin(this.value()));
  private readonly toasts = inject(Toasts);

  protected verify(event: Event): void {
    event.preventDefault();
    const gstin = this.check().gstin;
    navigator.clipboard?.writeText(gstin).catch(() => undefined);
    window.open(GST_PORTAL_URL, '_blank', 'noopener');
    this.toasts.show(`GSTIN ${gstin} copied. Paste it on the GST portal’s “Search Taxpayer” page.`);
  }
}
