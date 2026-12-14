import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { Router } from '@angular/router';
import { DatabaseService } from '../../core/database/database.service';
import { supplierInUse } from '../../core/database/save-suppliers';
import { removeSupplier } from '../../core/database/supplier-changes';
import { dateLanguage, rupees, shortDate } from '../../domain/format';
import { Supplier } from '../../domain/purchases';
import { SUPPLIER_COLUMNS, SupplierSort, SupplierSortKey, matchesSupplier, nextSupplierSort, sortSuppliers, supplierRows, supplierTotals } from '../../domain/supplier-rows';
import { HINDI_STATES, STATES } from '../../domain/values';
import { Confirm } from '../../shared/confirm';
import { GstinStatus } from '../../shared/gstin';
import { MobileCards } from '../../shared/mobile-cards';
import { Pager } from '../../shared/pager';
import { Toasts } from '../../shared/toasts';
import { SupplierDrawer } from './supplier-drawer';

/** The drawer: adding, or editing one supplier. */
type Open = { supplier: Supplier | null };

@Component({
  selector: 'app-suppliers-page',
  imports: [Pager, MobileCards, GstinStatus, SupplierDrawer],
  templateUrl: './suppliers-page.html',
  host: { style: 'display: contents' },
})
export class SuppliersPage {
  protected readonly database = inject(DatabaseService);
  private readonly toasts = inject(Toasts);
  private readonly confirm = inject(Confirm);
  private readonly router = inject(Router);

  protected readonly columns = SUPPLIER_COLUMNS;
  protected readonly money = rupees;
  protected readonly date = shortDate;

  protected readonly search = signal('');
  protected readonly sort = signal<SupplierSort>({ key: null, dir: 'asc' });
  protected readonly pageSize = signal(10);
  protected readonly open = signal<Open | null>(null);

  private readonly rows = computed(() => {
    const data = this.database.data();
    return data ? supplierRows(data.suppliers, data.purchases, data.supplies) : [];
  });
  protected readonly filtered = computed(() => sortSuppliers(this.rows().filter((r) => matchesSupplier(r, this.search())), this.sort()));

  // back to page 1 on a new search, and never past the last page
  private readonly lastPage = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.pageSize())));
  protected readonly page = linkedSignal<{ search: string; last: number }, number>({
    source: () => ({ search: this.search(), last: this.lastPage() }),
    computation: ({ search, last }, previous) => (!previous || previous.source.search !== search ? 1 : Math.min(previous.value, last)),
  });
  protected readonly pageRows = computed(() => {
    const start = (this.page() - 1) * this.pageSize();
    return this.filtered().slice(start, start + this.pageSize());
  });

  protected readonly cards = computed(() => {
    const data = this.database.data();
    const t = supplierTotals(this.rows(), data?.purchases ?? [], data?.supplies ?? []);
    return [
      { color: 'kpi-blue', label: 'Total Suppliers', value: String(t.count), sub: `${t.withBills} with purchase bills` },
      { color: 'kpi-green', label: 'Total Purchases', value: rupees(t.bought), sub: `${t.bills} bill${t.bills === 1 ? '' : 's'}` },
      { color: 'kpi-amber', label: 'You Owe', value: rupees(t.owed), sub: t.owed ? `to ${t.owing} supplier${t.owing === 1 ? '' : 's'}` : 'Every bill is paid' },
      { color: 'kpi-violet', label: 'Top Supplier', value: t.top ? t.top.supplier.name : '—', sub: t.top ? `${rupees(t.top.total)} bought` : 'No purchases yet' },
      { color: 'kpi-rose', label: 'Missing GSTIN', value: String(t.noGstin), sub: t.noGstin ? 'No input tax credit on their bills' : 'Every supplier has a GSTIN' },
    ];
  });

  protected stateName(code: string): string {
    const name = STATES.find(([c]) => c === code)?.[1];
    if (!name) return code;
    return dateLanguage() === 'hi' ? (HINDI_STATES[name] ?? name) : name;
  }

  protected seeBills(supplier: string): void {
    void this.router.navigate(['/purchases'], { queryParams: { supplier } });
  }

  protected sortBy(key: SupplierSortKey): void {
    this.sort.update((s) => nextSupplierSort(s, key));
  }

  protected async remove(supplier: Supplier): Promise<void> {
    const data = this.database.data();
    const refusal = supplierInUse(supplier.name,
      data?.purchases.filter((b) => b.supplierId === supplier.id).length ?? 0,
      data?.supplies.filter((s) => s.supplierId === supplier.id).length ?? 0);
    if (refusal) {
      this.toasts.show(refusal, 'error', { duration: 7000 });
      return;
    }
    if (!(await this.confirm.ask('Delete this supplier?', `${supplier.name} will be deleted from suppliers.csv.`, 'Delete Supplier'))) return;
    try {
      await this.database.deleteSupplier(supplier, removeSupplier(supplier));
      this.toasts.show(`${supplier.name} was deleted.`, 'info');
    } catch (error) {
      this.toasts.show((error as Error).message, 'error');
    }
  }

  protected onSaved(text: string): void {
    this.open.set(null);
    this.toasts.show(text, 'success');
  }
}
