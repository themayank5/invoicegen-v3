import { Component, computed, inject, signal } from '@angular/core';
import { DatabaseService } from '../../core/database/database.service';
import { DAY_MS, TRASH_DAYS, Trash, TrashEntry, TrashKind } from '../../core/trash';
import { rupees, shortDate } from '../../domain/format';
import { Confirm } from '../../shared/confirm';
import { MobileCards } from '../../shared/mobile-cards';
import { Toasts } from '../../shared/toasts';

// kept while the app is open, like the original
const trashTab = signal<TrashKind>('invoice');

@Component({
  selector: 'app-trash-page',
  imports: [MobileCards],
  templateUrl: './trash-page.html',
  host: { style: 'display: contents' },
})
export class TrashPage {
  protected readonly trash = inject(Trash);
  protected readonly database = inject(DatabaseService);
  private readonly confirm = inject(Confirm);
  private readonly toasts = inject(Toasts);

  protected readonly days = TRASH_DAYS;
  protected readonly tabs: [TrashKind, string][] = [['invoice', 'Invoices'], ['customer', 'Customers'], ['item', 'Items']];
  protected readonly tab = trashTab;
  protected readonly list = computed(() => this.trash.entries().filter((e) => e.kind === this.tab()).sort((a, b) => b.deletedAt - a.deletedAt));

  protected count(kind: TrashKind): number {
    return this.trash.entries().filter((e) => e.kind === kind).length;
  }

  protected detail({ kind, data }: TrashEntry): string {
    const parts = kind === 'customer' ? [data.phone, data.billing]
      : kind === 'invoice' ? [data.customerName, rupees(data.total), shortDate(data.invoiceDate)]
        : [data.hsn ? `HSN ${data.hsn}` : '', rupees(data.rate), data.unit];
    return parts.filter(Boolean).join(' · ');
  }

  protected deletedOn(entry: TrashEntry): string {
    return new Date(entry.deletedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  protected daysLeft(entry: TrashEntry): number {
    return Math.max(1, Math.ceil((entry.deletedAt + TRASH_DAYS * DAY_MS - Date.now()) / DAY_MS));
  }

  protected async restoreOne(entry: TrashEntry): Promise<void> {
    try {
      await this.trash.restoreOne(entry);
      this.toasts.show(`${entry.label} was restored.`, 'success');
    } catch (error) {
      this.toasts.show((error as Error).message || 'Could not restore this item.', 'error');
    }
  }

  protected async restore(entries: readonly TrashEntry[]): Promise<void> {
    try {
      const { restored, skipped } = await this.trash.restore(entries);
      this.toasts.show(`${restored} item${restored === 1 ? '' : 's'} restored${skipped ? `, ${skipped} skipped because they already exist` : ''}.`, restored ? 'success' : 'info');
    } catch (error) {
      this.toasts.show((error as Error).message, 'error');
    }
  }

  protected async purge(entry: TrashEntry): Promise<void> {
    if (await this.confirm.ask('Delete forever?', `${entry.label} will be deleted for good. It cannot be brought back.`, 'Delete forever')) this.trash.purge(entry);
  }

  protected async emptyAll(): Promise<void> {
    if (await this.confirm.ask('Empty all trash?', 'Everything in the trash will be deleted for good. It cannot be brought back.', 'Empty all trash')) this.trash.empty();
  }
}
