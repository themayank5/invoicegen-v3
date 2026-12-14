import { Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { Customer } from '../../domain/customers';
import { whatsappNumber } from '../../shared/download';

/** One editable message, one Send button per customer (WhatsApp opens one chat at a time). */
@Component({
  selector: 'app-whatsapp-dialog',
  host: { '(document:keydown.escape)': 'closed.emit()' },
  template: `
    <div class="modal-backdrop fade show"></div>
    <div class="modal fade show d-block no-print" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="waTitle">
      <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title" id="waTitle">Share on WhatsApp</h5>
            <button type="button" class="btn-close" aria-label="Close" (click)="closed.emit()"></button>
          </div>
          <div class="modal-body">
            <label class="form-label" for="waMessage">Message</label>
            <textarea class="form-control" id="waMessage" rows="4" [value]="message()" (input)="message.set($any($event.target).value)"></textarea>
            <div class="form-text mb-3">Use <code>{{ '{name}' }}</code> for the customer's name and <code>{{ '{business}' }}</code> for your business name.</div>
            <p class="small text-muted mb-2">{{ reachable() }} of {{ customers().length }} selected customer{{ customers().length === 1 ? ' has' : 's have' }} a valid phone number.</p>
            <ul class="wa-recipients">
              @for (c of customers(); track $index) {
                <li class="wa-recipient">
                  <div class="wa-recipient-info"><strong>{{ c.name }}</strong><span>{{ number(c) ? c.phone : 'No valid phone number' }}</span></div>
                  <button type="button" class="btn btn-sm" [class.btn-success]="!opened().has(c)" [class.btn-outline-success]="opened().has(c)"
                    [disabled]="!number(c)" (click)="send(c)">{{ !number(c) ? 'No phone' : opened().has(c) ? 'Opened ✓' : 'Send' }}</button>
                </li>
              }
            </ul>
            <div class="form-text">WhatsApp opens one chat at a time, so press <strong>Send</strong> next to each customer.</div>
          </div>
          <div class="modal-footer"><button type="button" class="btn btn-outline-secondary" (click)="closed.emit()">Close</button></div>
        </div>
      </div>
    </div>
  `,
})
export class WhatsappDialog {
  readonly customers = input.required<readonly Customer[]>();
  readonly closed = output<void>();

  private readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  private readonly business = computed(() => this.store.business()?.name ?? '');
  protected readonly message = linkedSignal(() => `Hello {name},\n\nGreetings from ${this.business() || '{business}'}. `);
  protected readonly opened = signal<ReadonlySet<Customer>>(new Set());
  protected readonly reachable = computed(() => this.customers().filter((c) => this.number(c)).length);

  protected number(customer: Customer): string {
    return whatsappNumber(customer.phone);
  }

  protected send(customer: Customer): void {
    const text = this.message().replace(/\{name\}/gi, customer.name).replace(/\{business\}/gi, this.business());
    window.open(`https://wa.me/${this.number(customer)}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    this.opened.update((set) => new Set(set).add(customer));
  }
}
