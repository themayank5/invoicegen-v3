import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { Router } from '@angular/router';
import { importCustomers, removeCustomers, replaceCustomer, setActive } from '../../core/database/customer-changes';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { Draft } from '../../domain/draft';
import * as ops from '../../domain/editor';
import { InvoiceRecord } from '../../domain/invoices';
import { askedPreview } from '../invoices/asked-preview';
import { CustomerChange } from '../../core/database/save-customers';
import { Trash, TrashEntry } from '../../core/trash';
import { ACTIVE_DAYS, COLUMNS, CustomerRow, FILTERS, Filter, Sort, SortKey, customerRows, matchesFilter, matchesSearch, nextSort, sortRows } from '../../domain/customer-rows';
import { Customer, customerTemplateCsv, customersCsv, readImport } from '../../domain/customers';
import { rupees, shortDate } from '../../domain/format';
import { checkGstin } from '../../domain/validation';
import { Confirm } from '../../shared/confirm';
import { downloadCsv } from '../../shared/download';
import { GstinStatus } from '../../shared/gstin';
import { MobileCards } from '../../shared/mobile-cards';
import { Pager } from '../../shared/pager';
import { Toasts } from '../../shared/toasts';
import { CustomerDetail } from './customer-detail';
import { CustomerDrawer } from './customer-drawer';
import { CustomerStatement } from './customer-statement';
import { WhatsappDialog } from './whatsapp-dialog';

/** What is open over the list. */
type Open =
  | { view: 'add' }
  | { view: 'edit' | 'detail' | 'statement'; customer: Customer }
  | { view: 'whatsapp'; customers: Customer[] };

const plural = (n: number) => `${n} customer${n === 1 ? '' : 's'}`;

@Component({
  selector: 'app-customers-page',
  imports: [Pager, MobileCards, GstinStatus, CustomerDrawer, CustomerDetail, CustomerStatement, WhatsappDialog],
  templateUrl: './customers-page.html',
  host: { style: 'display: contents' },
})
export class CustomersPage {
  protected readonly database = inject(DatabaseService);
  private readonly trash = inject(Trash);
  private readonly toasts = inject(Toasts);
  private readonly confirm = inject(Confirm);

  protected readonly columns = COLUMNS;
  protected readonly filters = FILTERS;
  protected readonly money = rupees;
  protected readonly date = shortDate;

  protected readonly search = signal('');
  protected readonly filter = signal<Filter>('all');
  protected readonly sort = signal<Sort>({ key: null, dir: 'asc' });
  protected readonly pageSize = signal(10);
  protected readonly open = signal<Open | null>(null);

  private readonly customers = computed(() => this.database.data()?.customers ?? []);
  private readonly rows = computed(() => {
    const data = this.database.data();
    return data ? customerRows(data.customers, data) : [];
  });
  protected readonly filtered = computed(() =>
    sortRows(this.rows().filter((r) => matchesFilter[this.filter()](r) && matchesSearch(r, this.search())), this.sort()));

  // back to page 1 on a new search, filter or sort, and never past the last page
  private readonly lastPage = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.pageSize())));
  protected readonly page = linkedSignal<{ view: string; last: number }, number>({
    source: () => ({ view: `${this.search()}|${this.filter()}|${this.sort().key}|${this.sort().dir}`, last: this.lastPage() }),
    computation: ({ view, last }, previous) => (!previous || previous.source.view !== view ? 1 : Math.min(previous.value, last)),
  });
  protected readonly pageRows = computed(() => {
    const start = (this.page() - 1) * this.pageSize();
    return this.filtered().slice(start, start + this.pageSize());
  });

  // ticks are cleared whenever the list itself changes
  protected readonly selected = linkedSignal<Customer[], ReadonlySet<Customer>>({ source: this.customers, computation: () => new Set() });
  protected readonly allPageSelected = computed(() => this.pageRows().length > 0 && this.pageRows().every((r) => this.selected().has(r.customer)));
  private readonly chosen = computed(() => this.customers().filter((c) => this.selected().has(c)));

  protected readonly cards = computed(() => {
    const rows = this.rows();
    const count = (test: (r: CustomerRow) => unknown) => rows.filter(test).length;
    const active = count((r) => r.active);
    const top = rows.filter((r) => r.total > 0).sort((a, b) => b.total - a.total)[0];
    type Card = { color: string; label: string; value: string; sub: string; filter?: Filter };
    const cards: Card[] = [
      { color: 'kpi-blue', label: 'Total Customers', value: String(rows.length), sub: `${count((r) => r.count)} with invoices`, filter: 'all' },
      { color: 'kpi-green', label: 'Active Customers', value: String(active), sub: `${rows.length ? Math.round((active / rows.length) * 100) : 0}% of customers · last ${ACTIVE_DAYS} days`, filter: 'active' },
      { color: 'kpi-rose', label: 'Top Customer', value: top ? top.customer.name : '—', sub: top ? `${rupees(top.total)} · ${top.count} invoice${top.count === 1 ? '' : 's'}` : 'No invoices yet' },
      { color: 'kpi-violet', label: 'New This Month', value: String(count((r) => r.isNew)), sub: 'First invoice this month', filter: 'new' },
      { color: 'kpi-amber', label: 'Inactive Customers', value: String(rows.length - active), sub: `No invoice in ${ACTIVE_DAYS}+ days or never`, filter: 'inactive' },
      { color: 'kpi-rose', label: 'Missing Details', value: String(count((r) => r.noPhone || r.noGstin)), sub: `${count((r) => r.noPhone)} without phone · ${count((r) => r.noGstin)} without GSTIN`, filter: 'missing' },
    ];
    return cards;
  });

  private readonly drafts = inject(DraftStore);
  private readonly router = inject(Router);

  protected viewInvoice(record: InvoiceRecord): void {
    this.open.set(null);
    askedPreview.set(record);
    void this.router.navigate(['/invoices']);
  }

  /** Opens the invoice page with this customer on it. */
  protected async startInvoice(customer: Customer): Promise<void> {
    const blank = ops.isBlank(this.drafts.draft());
    if (!blank && !(await this.confirm.ask('Discard the current invoice?',
      `The invoice you are working on has not been saved. Discard it and start a new invoice for ${customer.name}, or cancel to keep working on it.`, 'Discard'))) return;
    const doc: Record<string, any> = structuredClone(this.drafts.draft());
    if (!blank) ops.startNew(doc, this.drafts.roundDefault(), (date, quote) => this.drafts.nextNumber(date, '', quote));
    ops.pickCustomer(doc, customer, this.database.data()?.items ?? []);
    this.drafts.edit(doc as Draft);
    this.open.set(null);
    void this.router.navigate(['/generate']);
  }

  protected current(): Customer | null {
    const open = this.open();
    return open && 'customer' in open ? open.customer : null;
  }

  protected recipients(): Customer[] {
    const open = this.open();
    return open?.view === 'whatsapp' ? open.customers : [];
  }

  protected sortBy(key: SortKey): void {
    this.sort.update((s) => nextSort(s, key));
  }

  protected select(customer: Customer, on: boolean): void {
    this.selected.update((set) => {
      const next = new Set(set);
      if (on) next.add(customer);
      else next.delete(customer);
      return next;
    });
  }

  protected selectPage(on: boolean): void {
    for (const row of this.pageRows()) this.select(row.customer, on);
  }

  protected clearSelection(): void {
    this.selected.set(new Set());
  }

  protected whatsapp(): void {
    this.open.set({ view: 'whatsapp', customers: this.chosen() });
  }

  protected exportSelected(): void {
    const chosen = this.chosen();
    downloadCsv(customersCsv(chosen), 'customers-selected.csv');
    this.toasts.show(`${plural(chosen.length)} exported to customers-selected.csv.`, 'success');
  }

  protected async markSelected(active: boolean): Promise<void> {
    const chosen = this.chosen();
    await this.apply(setActive(chosen, active), `${plural(chosen.length)} marked ${active ? 'active' : 'inactive'} and saved to customers.csv.`);
  }

  protected async toggle(customer: Customer, event: Event): Promise<void> {
    const box = event.target as HTMLInputElement;
    const active = box.checked;
    const saved = await this.apply(replaceCustomer(customer, { ...customer, active }),
      `${customer.name} is now ${active ? 'active' : 'inactive and hidden from the invoice customer list'}.`);
    if (!saved) box.checked = !active;
  }

  protected async remove(row: CustomerRow): Promise<void> {
    const { customer } = row;
    if (await this.confirm.ask('Delete this customer?', `${customer.name} will be deleted from the saved customers.csv file.`)) {
      await this.delete([row], `${customer.name} was deleted.`);
    }
  }

  protected async removeSelected(): Promise<void> {
    const rows = this.rows().filter((r) => this.selected().has(r.customer));
    const one = rows.length === 1;
    if (await this.confirm.ask(`Delete ${rows.length} selected customer${one ? '' : 's'}?`,
      `${one ? 'This customer' : 'These customers'} will be deleted from the saved customers.csv file. Saved invoices are not affected.`)) {
      await this.delete(rows, `${plural(rows.length)} deleted and saved to customers.csv.`);
    }
  }

  private async delete(rows: CustomerRow[], message: string): Promise<void> {
    let entries: TrashEntry[] = [];
    try {
      await this.database.updateCustomers(removeCustomers(rows.map((r) => r.customer)));
      entries = this.trash.add('customer', rows.map((r) => ({ label: r.customer.name || 'Customer', data: r.customer, index: r.index })));
    } catch (error) {
      this.toasts.show((error as Error).message, 'error');
      return;
    }
    this.toasts.show(message, 'info', { action: { label: 'Undo', run: () => void this.undo(entries) } });
  }

  private async undo(entries: TrashEntry[]): Promise<void> {
    try {
      if (entries.length === 1) {
        await this.trash.restoreOne(entries[0]);
        this.toasts.show(`${entries[0].label} was restored.`, 'success');
        return;
      }
      const { restored } = await this.trash.restore(entries);
      this.toasts.show(`${plural(restored)} restored.`, 'success');
    } catch (error) {
      this.toasts.show((error as Error).message, 'error');
    }
  }

  private async apply(change: CustomerChange, success: string): Promise<boolean> {
    try {
      await this.database.updateCustomers(change);
      this.toasts.show(success, 'success');
      return true;
    } catch (error) {
      this.toasts.show((error as Error).message, 'error');
      return false;
    }
  }

  protected onSaved(text: string): void {
    const added = this.open()?.view === 'add';
    this.open.set(null);
    this.toasts.show(text, 'success');
    if (added) {
      this.search.set('');
      this.filter.set('all');
      this.sort.set({ key: null, dir: 'asc' });
      this.page.set(this.lastPage());
    }
  }

  protected template(): void {
    downloadCsv(customerTemplateCsv(), 'customers-template.csv');
  }

  protected async importFile(file: File): Promise<void> {
    try {
      if (!/\.csv$/i.test(file.name)) throw new Error('Choose a CSV file.');
      // the permission question needs the click that picked the file, so read the file inside the save
      const { customers, invalidRows, notes } = readImport(await file.text());
      let added = 0;
      await this.database.updateCustomers(importCustomers(customers, (n) => (added = n)));
      const skipped = invalidRows ? ` ${invalidRows} invalid row(s) skipped${notes.noAddress ? ` (${notes.noAddress} without a billing address)` : ''}.` : '';
      if (!added) {
        this.toasts.show(`No new customers to add.${skipped || ' All valid rows were already imported.'}`, 'error');
        return;
      }
      this.open.set(null);
      const badGstin = customers.filter((c) => ['error', 'warn'].includes(checkGstin(c.gstin).status)).length;
      this.toasts.show(`${added} customer(s) imported and saved to customers.csv. ${customers.length - added} duplicate(s) skipped.${skipped}`
          + (notes.examples ? ` ${notes.examples} example row left out.` : '')
          + (badGstin ? ` ${badGstin} GSTIN(s) need checking – look for the “May be wrong” or “Invalid” tag in the table.` : '')
          + (notes.phone ? ` ${notes.phone} phone number(s) look wrong.` : '')
          + (notes.email ? ` ${notes.email} email address(es) look wrong.` : '')
          + (notes.phone || notes.email ? ' Open those customers with Edit to correct them.' : ''),
      badGstin || notes.phone || notes.email ? 'info' : 'success');
    } catch (error) {
      this.toasts.show((error as Error).message, 'error');
    }
  }
}
