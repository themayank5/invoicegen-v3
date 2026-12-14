import { Component, computed, input, model } from '@angular/core';

/** "Showing 1–10 of 42", rows per page and page buttons. Used under every list. */
@Component({
  selector: 'app-pager',
  template: `
    <div class="directory-table-footer">
      <div class="directory-table-count" aria-live="polite">Showing {{ from() }}–{{ to() }} of {{ total() }}</div>
      <div class="directory-table-controls">
        <label class="directory-page-size-label">Rows per page
          <select class="form-select form-select-sm" (change)="resize($event)">
            @for (size of sizes; track size) {
              <option [value]="size" [selected]="size === pageSize()">{{ size }}</option>
            }
          </select>
        </label>
        <nav aria-label="Table pages">
          <ul class="pagination pagination-sm mb-0">
            <li class="page-item" [class.disabled]="page() === 1">
              <button class="page-link" type="button" aria-label="Previous page" [disabled]="page() === 1" (click)="page.set(page() - 1)">‹</button>
            </li>
            @for (n of numbers(); track n) {
              <li class="page-item" [class.active]="n === page()">
                <button class="page-link" type="button" [attr.aria-current]="n === page() ? 'page' : null" (click)="page.set(n)">{{ n }}</button>
              </li>
            }
            <li class="page-item" [class.disabled]="page() === count()">
              <button class="page-link" type="button" aria-label="Next page" [disabled]="page() === count()" (click)="page.set(page() + 1)">›</button>
            </li>
          </ul>
        </nav>
      </div>
    </div>
  `,
})
export class Pager {
  readonly total = input.required<number>();
  readonly page = model.required<number>();
  readonly pageSize = model.required<number>();

  protected readonly sizes = [10, 20, 30, 40, 50, 100, 200, 300, 400, 500];
  protected readonly count = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize())));
  protected readonly from = computed(() => (this.total() ? (this.page() - 1) * this.pageSize() + 1 : 0));
  protected readonly to = computed(() => Math.min(this.page() * this.pageSize(), this.total()));
  /** Up to five page numbers around the current one. */
  protected readonly numbers = computed(() => {
    const first = Math.max(1, Math.min(this.page() - 2, this.count() - 4));
    const last = Math.min(this.count(), first + 4);
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
  });

  protected resize(event: Event): void {
    this.pageSize.set(Number((event.target as HTMLSelectElement).value));
    this.page.set(1);
  }
}
