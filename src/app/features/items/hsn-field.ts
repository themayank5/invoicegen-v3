import { Component, computed, inject, input, model, output, signal } from '@angular/core';
import type { Codes, RateRow, Suggestion } from '../../domain/hsn';
import { hsnFormatOk } from '../../domain/items';
import { Toasts } from '../../shared/toasts';

type Lookup = typeof import('../../domain/hsn');
const SHOWN = 7;

/** The HSN/SAC box: format hint, and a list of codes with the GST rate the chart gives each. */
@Component({
  selector: 'app-hsn-field',
  host: { class: 'customer-drawer-field has-hsn-suggest' },
  template: `
    <label for="itemHsn">HSN/SAC</label>
    <input #box id="itemHsn" class="form-control" maxlength="50" autocomplete="off" placeholder="Enter HSN/SAC code" [required]="mustFill()" [value]="value()"
      (focus)="load()" (input)="typed(box.value)" (keydown)="key($event)" (blur)="closeSoon()">
    @if (open(); as list) {
      <div class="hsn-suggest no-print" role="listbox" [style.top.px]="box.offsetTop + box.offsetHeight + 2">
        @if (list.kind === 'rates') {
          <div class="hsn-suggest-warn">Code {{ list.code }} has more than one rate in the chart. Pick the row that fits your product.</div>
          @for (row of list.rows; track $index; let i = $index) {
            <div class="hsn-suggest-item hsn-suggest-row" role="option" [class.is-active]="i === active()" [attr.aria-selected]="i === active()" (mousedown)="$event.preventDefault(); pick(i)">
              <span class="rate-pill" [class]="'rate-pill-' + row.sch">{{ lib()!.rateLabel(row) }}</span>
              <span class="hsn-suggest-body"><b>{{ row.codes.slice(0, 3).join(', ') || 'Any chapter' }}</b>&ngsp;<small>{{ lib()!.schedule(row) }}</small><br>{{ short(row.desc, 160) }}</span>
            </div>
          }
          <div class="hsn-suggest-note">Rates change, and some goods have different rates for different types or prices. Please confirm with your CA.</div>
        } @else if (!list.items.length) {
          <div class="hsn-suggest-more">No code found. Check the number, or type a word for the product, for example laptop.</div>
        } @else {
          @if (!codes()) { <div class="hsn-suggest-more">Loading the full code list…</div> }
          @if (list.near) { <div class="hsn-suggest-more">No code starts with {{ digits() }}. These are the codes under {{ list.near }}.</div> }
          @for (item of list.items.slice(0, shown); track $index; let i = $index) {
            <div class="hsn-suggest-item hsn-suggest-row" role="option" [class.is-active]="i === active()" [attr.aria-selected]="i === active()" (mousedown)="$event.preventDefault(); pick(i)">
              @if (item.sac) {
                <span class="rate-pill">SAC</span>
              } @else if (item.rows.length) {
                <span class="rate-pill" [class]="'rate-pill-' + (rates(item).rates.length === 1 ? item.rows[0].sch : 'many')">{{ rates(item).label }}</span>
              } @else {
                <span class="rate-pill rate-pill-2" title="No row names this code in the chart; the chart's catch-all rate is 18%">18%*</span>
              }
              <span class="hsn-suggest-body"><b>{{ item.code }}</b>@if (item.sac) { <small> Service</small> }<br>{{ short(item.text, 130) }}</span>
            </div>
          }
          @if (list.items.length > shown) { <div class="hsn-suggest-more">{{ list.items.length - shown }} more rows. Type more of the code to narrow it.</div> }
          <div class="hsn-suggest-note">Codes from the GST portal's HSN directory. Rates from the GST rate chart ({{ lib()!.RATE_CHART_DATE }}); * means no row names the code, so the chart's catch-all rate. Changes made after that date may be missing (for example from 1 Nov 2026: retreaded tractor tyres 5%, other retreaded tyres 18%, psyllium seed exempt). Only the notification has legal force. Please confirm with your CA.</div>
        }
      </div>
    }
    <span class="hsn-hint" [class]="hint().state ? 'is-' + hint().state : ''">
      <span data-hsn-hint-text>{{ hint().text }}</span> · <a class="hsn-check-link" href="https://services.gst.gov.in/services/searchhsnsac" target="_blank" rel="noopener noreferrer" title="Search the GST-approved HSN/SAC codes on services.gst.gov.in">Check on GST portal ↗</a>
    </span>
  `,
})
export class HsnField {
  readonly value = model.required<string>();
  readonly bigTurnover = input(false);
  /** A GST business cannot leave the code out. */
  readonly mustFill = input(false);
  /** Codes are only suggested where there is a GST % to go with them. */
  readonly suggestions = input(true);
  /** A rate chosen from the chart, for the GST % box. */
  readonly rate = output<RateRow>();

  private readonly toasts = inject(Toasts);
  protected readonly shown = SHOWN;
  protected readonly lib = signal<Lookup | null>(null);
  protected readonly codes = signal<Codes | null>(null);
  private readonly listing = signal(false);
  private readonly choosing = signal<{ code: string; rows: RateRow[] } | null>(null);
  protected readonly active = signal(-1);

  protected readonly hint = computed(() => {
    const code = this.value().trim();
    const big = this.bigTurnover();
    const state = !code ? '' : hsnFormatOk(code, big) ? 'ok' : 'bad';
    const text = state === 'ok' ? '✓ Format OK'
      : big ? (state === 'bad' ? 'Your turnover is above ₹5 crore: enter 6 digits (numbers only)' : 'Your turnover is above ₹5 crore, so enter a 6-digit HSN code')
      : state === 'bad' ? 'Numbers only: 4, 6 or 8 digits' : '4, 6 or 8 digits';
    return { state, text };
  });

  protected readonly digits = computed(() => this.value().replace(/\D/g, ''));

  protected readonly open = computed(() => {
    const lib = this.lib();
    const rates = this.choosing();
    if (rates) return { kind: 'rates' as const, ...rates };
    if (!lib || !this.listing()) return null;
    const found = lib.suggest(this.codes(), this.value());
    const q = this.value().trim();
    // with the whole list loaded and nothing fitting, say so
    if (!found.items.length && !(this.codes() && (this.digits().length >= 2 || q.length >= 3))) return null;
    return { kind: 'codes' as const, ...found };
  });

  protected async load(): Promise<void> {
    if (!this.suggestions() || this.codes()) return;
    try {
      const lib = this.lib() ?? (await import('../../domain/hsn'));
      this.lib.set(lib);
      this.codes.set(await lib.loadCodes());
    } catch (error) {
      console.warn('Could not load the HSN list.', error); // the rate chart still works
    }
  }

  protected typed(text: string): void {
    this.value.set(text);
    this.choosing.set(null);
    this.active.set(-1);
    this.listing.set(this.suggestions());
    void this.load();
  }

  protected rates(item: Suggestion) {
    return this.lib()!.itemRates(item);
  }

  protected short(text: string, length: number): string {
    return text.length > length ? text.slice(0, length) + '…' : text;
  }

  private close(): void {
    this.listing.set(false);
    this.choosing.set(null);
    this.active.set(-1);
  }

  protected closeSoon(): void {
    setTimeout(() => this.close(), 120);
  }

  private count(): number {
    const list = this.open();
    return !list ? 0 : list.kind === 'rates' ? list.rows.length : Math.min(list.items.length, SHOWN);
  }

  protected key(event: KeyboardEvent): void {
    if (!this.open()) return;
    const count = this.count();
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (count) this.active.set((this.active() + (event.key === 'ArrowDown' ? 1 : -1) + count) % count);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation(); // closes the list, not the form
      this.close();
    } else if (event.key === 'Enter' && this.active() >= 0) {
      event.preventDefault();
      this.pick(this.active());
    }
  }

  protected pick(index: number): void {
    const list = this.open();
    if (!list) return;
    this.close();
    if (list.kind === 'rates') {
      this.rate.emit(list.rows[index]);
      return;
    }
    const item = list.items[index];
    // a longer code typed by hand is kept
    const typed = this.digits();
    if (!(typed.length > item.code.length && typed.startsWith(item.code))) this.value.set(item.code);
    if (item.sac) {
      this.toasts.show('This is a service code (SAC). The rate chart covers goods only, so choose the GST % yourself or ask your CA.', 'info', { duration: 8000 });
      return;
    }
    const { rates } = this.rates(item);
    if (rates.length === 1) this.rate.emit(item.rows[0]);
    else if (!rates.length) {
      this.rate.emit({ sch: '2', rate: 18, codes: [], desc: '', low: '' });
      this.toasts.show("No row in the chart names this code, so the chart's catch-all rate of 18% was set. Please confirm it with your CA.", 'info', { duration: 9000 });
    } else this.choosing.set({ code: item.code, rows: item.rows });
  }
}
