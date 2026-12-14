import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { DatabaseService } from '../../core/database/database.service';
import { rupees, shortDate } from '../../domain/format';
import {
  Books, billGst, billPayState, billReturned, catalogItem, lineValue, qtyText, sumPaid, supplyBill, supplyPayState,
} from '../../domain/purchase-figures';
import {
  BILL_FILTERS, BillFilter, PurchaseTab, SORT_COLUMNS, SUPPLY_FILTERS, Sort, SupplyFilter, billList, itemBoughtList, lineMatches,
  nextSort, purchaseCards, purchaseFigures, supplyList, tabCounts,
} from '../../domain/purchase-lists';
import { billDeleteQuestion, billKept, planDeleteBill, planDeleteSupply, supplyDeleteQuestion } from '../../domain/purchase-plans';
import { Line, Purchase, Supply } from '../../domain/purchases';
import { Confirm } from '../../shared/confirm';
import { MobileCards } from '../../shared/mobile-cards';
import { Pager } from '../../shared/pager';
import { Toasts } from '../../shared/toasts';
import { DebitNoteDrawer } from './debit-note-drawer';
import { PaymentDrawer } from './payment-drawer';
import { PurchaseDrawer, PurchaseForm } from './purchase-drawer';
import { SupplierBooksDrawer } from './supplier-books-drawer';
import { DocumentRequest, SupplierDocument } from './supplier-document';

@Component({
  selector: 'app-purchases-page',
  imports: [NgTemplateOutlet, Pager, MobileCards, PurchaseDrawer, PaymentDrawer, SupplierBooksDrawer, DebitNoteDrawer, SupplierDocument],
  templateUrl: './purchases-page.html',
  host: { style: 'display: contents', '(document:keydown.escape)': 'closeTop()' },
})
export class PurchasesPage {
  protected readonly database = inject(DatabaseService);
  private readonly toasts = inject(Toasts);
  private readonly confirm = inject(Confirm);

  protected readonly money = rupees;
  protected readonly date = shortDate;
  protected readonly qty = qtyText;
  protected readonly gstOf = billGst;
  protected readonly returned = billReturned;
  protected readonly lineAmount = lineValue;
  protected readonly paidOf = sumPaid;
  protected readonly billFilters = BILL_FILTERS;
  protected readonly supplyFilters = SUPPLY_FILTERS;

  protected readonly tab = signal<PurchaseTab>('bills');
  protected readonly supplierChoice = signal('');
  protected readonly billFilter = signal<BillFilter>('all');
  protected readonly supplyFilter = signal<SupplyFilter>('unbilled');
  protected readonly search = signal('');
  protected readonly sort = signal<Sort>({ key: null, dir: 'asc' });
  protected readonly pageSize = signal(10);
  private readonly expanded = signal<ReadonlySet<string>>(new Set());
  /** Rows a search opened, closed again with "Hide items". */
  private readonly collapsed = signal<ReadonlySet<string>>(new Set());

  /* the drawers */
  protected readonly form = signal<PurchaseForm | null>(null);
  protected readonly paying = signal('');
  protected readonly supplierOpen = signal('');
  protected readonly returning = signal('');
  protected readonly document = signal<DocumentRequest | null>(null);

  constructor() {
    const supplier = inject(ActivatedRoute).snapshot.queryParamMap.get('supplier');
    if (supplier) this.supplierChoice.set(supplier);
  }

  protected readonly books = computed<Books>(() => {
    const data = this.database.data();
    return { suppliers: data?.suppliers ?? [], purchases: data?.purchases ?? [], supplies: data?.supplies ?? [], items: data?.items ?? [] };
  });
  /** '' when the chosen supplier is not there any more. */
  protected readonly supplierId = computed(() => (this.books().suppliers.some((s) => s.id === this.supplierChoice()) ? this.supplierChoice() : ''));
  protected readonly supplierName = computed(() => this.books().suppliers.find((s) => s.id === this.supplierId())?.name ?? '');
  protected readonly supplierOptions = computed(() => [...this.books().suppliers].sort((a, b) => a.name.localeCompare(b.name)));

  private readonly figures = computed(() => purchaseFigures(this.books()));
  protected readonly cards = computed(() => purchaseCards(this.figures()));
  protected readonly counts = computed(() => tabCounts(this.books(), this.supplierId()));
  protected readonly columns = computed(() => SORT_COLUMNS[this.tab()]);

  protected readonly bills = computed(() => (this.tab() === 'bills' ? billList(this.books(), this.supplierId(), this.search(), this.billFilter(), this.sort()) : []));
  protected readonly supplies = computed(() => (this.tab() === 'supplies' ? supplyList(this.books(), this.supplierId(), this.search(), this.supplyFilter(), this.sort()) : []));
  protected readonly bought = computed(() => (this.tab() === 'items' ? itemBoughtList(this.books(), this.supplierId(), this.search(), this.sort()) : []));
  protected readonly total = computed(() => ({ bills: this.bills(), supplies: this.supplies(), items: this.bought() })[this.tab()].length);

  // back to page 1 on a new search, tab, filter or sorting, and never past the last page
  private readonly lastPage = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize())));
  protected readonly page = linkedSignal<{ view: string; last: number }, number>({
    source: () => ({ view: JSON.stringify([this.tab(), this.search(), this.supplierId(), this.billFilter(), this.supplyFilter(), this.sort()]), last: this.lastPage() }),
    computation: ({ view, last }, previous) => (!previous || previous.source.view !== view ? 1 : Math.min(previous.value, last)),
  });
  protected readonly start = computed(() => (this.page() - 1) * this.pageSize());
  private slice<T>(list: T[]): T[] {
    return list.slice(this.start(), this.start() + this.pageSize());
  }
  protected readonly billRows = computed(() => this.slice(this.bills()).map((bill) => ({
    bill, pay: billPayState(bill, this.books().supplies), returned: billReturned(bill), open: !bill.fromSupplies.length && this.isOpen(bill),
  })));
  protected readonly supplyRows = computed(() => this.slice(this.supplies()).map((supply) => ({
    supply, billed: supplyBill(supply, this.books().purchases), advance: sumPaid(supply.payments), pay: supplyPayState(supply), open: this.isOpen(supply),
  })));
  protected readonly itemRows = computed(() => this.slice(this.bought()));

  protected readonly intro = computed(() => ({
    bills: "Final bills (made from supplies) and bills for a single delivery. Click a supplier's name to see their supplies.",
    supplies: this.supplyFilter() === 'unbilled'
      ? "Challans not in a final bill yet. Their stock is already added; at the month's end, click the supplier's name and make the final bill."
      : "Each supply is one delivery with its challan. It adds stock now; at the month's end, open the supplier and make the final bill.",
    items: 'What you bought, from which supplier, how much and at what price.',
  })[this.tab()]);
  protected readonly heading = computed(() => ({
    bills: 'Bills',
    supplies: { unbilled: 'Challans not billed yet', billed: 'Billed challans', all: 'All challans' }[this.supplyFilter()],
    items: 'Items bought',
  })[this.tab()]);
  protected readonly placeholder = computed(() => ({ bills: 'Bill no., supplier or item', supplies: 'Challan, supplier or item', items: 'Item or supplier' })[this.tab()]);

  protected readonly emptyText = computed(() => {
    const q = this.search().trim();
    const name = this.supplierName();
    const books = this.books();
    if (this.tab() === 'items') return q ? 'No items match your search.' : 'Nothing bought yet.';
    if (this.tab() === 'bills') {
      if (name && !books.purchases.some((b) => b.supplierId === this.supplierId())) return `No bills from ${name} yet. Open ${name} to make the final bill from their supplies.`;
      if (this.billFilter() !== 'all' && !q) return this.billFilter() === 'paid' ? 'No fully paid bills.' : 'Nothing owed here: every matching bill is paid.';
      return q ? 'No bills match your search.' : 'No bills yet. Supplies (challans) wait in the Supplies tab; open a supplier to make their final bill. A bill for a single delivery can be added with + Purchase bill.';
    }
    if (q) return 'No supplies match your search.';
    const any = books.supplies.some((s) => !this.supplierId() || s.supplierId === this.supplierId());
    if (this.supplyFilter() === 'unbilled' && any) return `Every challan${name ? ` from ${name}` : ''} is in a final bill. Nothing is waiting. Choose “Billed” or “All” to see past challans.`;
    if (this.supplyFilter() === 'billed' && any) return 'No challan is billed yet.';
    return name ? `No supplies from ${name} yet.` : "No supplies yet. When goods arrive with a challan, add them with + New supply: stock goes up, and the supply waits for the month's final bill.";
  });

  protected inItems(name: string): boolean {
    return Boolean(catalogItem(this.books().items, name));
  }

  protected matches(line: Line): boolean {
    return lineMatches([line], this.search());
  }

  private isOpen(record: Purchase | Supply): boolean {
    return this.expanded().has(record.id) || (lineMatches(record.lines, this.search()) && !this.collapsed().has(record.id));
  }

  protected toggle(id: string, open: boolean): void {
    const change = (set: ReadonlySet<string>, keep: boolean) => {
      const next = new Set(set);
      if (keep) next.add(id);
      else next.delete(id);
      return next;
    };
    this.expanded.update((set) => change(set, !open));
    this.collapsed.update((set) => change(set, open));
  }

  protected chooseTab(tab: PurchaseTab): void {
    this.tab.set(tab);
    this.sort.set({ key: null, dir: 'asc' });
  }

  protected onSearch(value: string): void {
    this.search.set(value);
    this.collapsed.set(new Set());
  }

  protected toggleDue(): void {
    this.billFilter.update((filter) => (filter === 'due' ? 'all' : 'due'));
  }

  protected sortBy(key: string): void {
    this.sort.update((sort) => nextSort(sort, key));
  }

  /* ---------- opening the forms ---------- */

  protected newRecord(kind: 'bill' | 'supply', supplierId = this.supplierId(), fromSupplies: string[] = []): void {
    this.form.set({ kind, id: '', supplierId, fromSupplies });
  }

  protected editBill(id: string): void {
    this.form.set({ kind: 'bill', id, supplierId: '', fromSupplies: [] });
  }

  protected editSupply(id: string): void {
    const supply = this.books().supplies.find((s) => s.id === id);
    const bill = supply && supplyBill(supply, this.books().purchases);
    if (supply && bill) {
      this.toasts.show(`Supply ${supply.challanNo} is in bill ${bill.billNo}, so it cannot be changed. To change it, delete that bill first.`, 'error', { duration: 8000 });
      return;
    }
    this.form.set({ kind: 'supply', id, supplierId: '', fromSupplies: [] });
  }

  protected onSaved(message: string): void {
    this.form.set(null);
    this.toasts.show(message, 'success', { duration: 8000 });
  }

  protected onPaid(message: string): void {
    this.paying.set('');
    this.toasts.show(message, 'success', { duration: 7000 });
  }

  /* ---------- deleting ---------- */

  protected async deleteBill(id: string): Promise<void> {
    const bill = this.books().purchases.find((b) => b.id === id);
    if (!bill) return;
    if (billKept(bill)) {
      this.toasts.show(billKept(bill), 'error', { duration: 8000 });
      return;
    }
    const q = billDeleteQuestion(bill, this.books());
    if (!(await this.confirm.ask(q.title, q.message, q.confirm))) return;
    await this.run(() => this.database.updateBooks((books) => planDeleteBill(id, books)), bill.fromSupplies.length ? 7000 : 8000);
  }

  protected async deleteSupply(id: string): Promise<void> {
    const supply = this.books().supplies.find((s) => s.id === id);
    if (!supply) return;
    const bill = supplyBill(supply, this.books().purchases);
    if (bill) {
      this.toasts.show(`Supply ${supply.challanNo} is in bill ${bill.billNo}. Delete that bill first.`, 'error', { duration: 7000 });
      return;
    }
    const q = supplyDeleteQuestion(supply);
    if (!(await this.confirm.ask(q.title, q.message, q.confirm))) return;
    await this.run(() => this.database.updateBooks((books) => planDeleteSupply(id, books)), 7000);
  }

  private async run(save: () => Promise<string>, duration: number): Promise<void> {
    try {
      this.toasts.show(await save(), 'info', { duration });
    } catch (error) {
      this.toasts.show((error as Error).message, 'error', { duration: 9000 });
    }
  }

  /** Escape closes what is on top. The bill form and a question close themselves. */
  protected closeTop(): void {
    if (this.form() || window.document.querySelector('#actionConfirmModal')) return;
    if (this.document()) this.document.set(null);
    else if (this.paying()) this.paying.set('');
    else if (this.returning()) this.returning.set('');
    else this.supplierOpen.set('');
  }
}
