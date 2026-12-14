/**
 * The controls of the invoice sheet while an invoice is being made or a draft is being edited: what they
 * show, what is open, and what they do to the document.
 */
import { Signal, computed, signal } from '@angular/core';
import { Customer } from '../../domain/customers';
import * as ops from '../../domain/editor';
import { calc } from '../../domain/invoice-calc';
import { CreditInfo, creditInfo, partPaidAmount } from '../../domain/invoice-save';
import { documentDate, hasGoods } from '../../domain/invoice-sheet';
import { GST_RATES, Item, gstLabel, isLegacyGst } from '../../domain/items';
import { Books } from '../../domain/ledger';
import { PAY_CHOICES, defaultPayMode, rememberPayMode } from '../../domain/payments';
import { mayNeedEway } from '../../domain/eway';
import { rupees } from '../../domain/format';
import { HINDI_STATES, STATES, money2 } from '../../domain/values';
import { QUANTITY_UNITS } from '../../domain/items';
import { Confirm } from '../confirm';

type Loose = Record<string, any>;

export interface EditorDeps {
  /** The document being edited. */
  doc: Signal<Loose>;
  /** Changes a copy of the document and keeps it. */
  change: (edit: (doc: Loose) => void) => void;
  /** 'new' is the invoice being made; 'draft' is a saved draft being edited. */
  mode: 'new' | 'draft';
  customers: Signal<readonly Customer[]>;
  items: Signal<readonly Item[]>;
  books: Signal<Books>;
  ewayLimit: Signal<number>;
  nextNumber: ops.NextNumber;
  roundChosen: (on: boolean) => void;
  confirm: Confirm;
  warn: (message: string) => void;
  openEway: () => void;
}

export const WATERMARKS: [key: string, label: string][] = [['paid', 'Paid'], ['partpaid', 'Part paid'], ['notpaid', 'Not paid']];
export const PRICE_LISTS: [string, string][] = [['retail', 'Retail price'], ['wholesale', 'Wholesale price']];
const SUGGESTIONS = { percent: [5, 10, 15, 20], amount: [50, 100, 250, 500, 1000] };
const QUANTITIES = Array.from({ length: 100 }, (_, i) => i + 1);
const CUSTOMER_FIELDS = ['name', 'gstin', 'phone', 'email', 'billing', 'shipping', 'shippingPhone', 'shippingEmail'];

export class SheetEditor {
  readonly quantities = QUANTITIES;
  readonly units = QUANTITY_UNITS;
  readonly watermarks = WATERMARKS;
  readonly payModes = PAY_CHOICES;
  readonly priceLists = PRICE_LISTS;
  readonly money = rupees;
  readonly gstLabel = gstLabel;

  /** Sections of the phone layout that are open: they stay open while editing. */
  readonly mobileOpen = signal<ReadonlySet<string>>(new Set());
  readonly quantityMenu = signal(-1);
  readonly customQuantity = signal(-1);
  readonly quantityError = signal('');
  /** Which search list is open: the customers, or the items of a row. */
  readonly list = signal<'customer' | number | null>(null);
  /** What has been typed in the open search box. */
  readonly search = signal<string | null>(null);
  readonly discountMenu = signal<{ left: number; top: number; width: number } | null>(null);
  readonly customerDrawer = signal<{ mode: 'add' | 'edit'; otherAddress?: boolean } | null>(null);
  /** Shown while the box "Received now" needs attention. */
  readonly partBox = signal(0);

  private readonly doc = computed(() => this.deps.doc());

  constructor(private readonly deps: EditorDeps) {}

  private readonly catalog = computed(() => new Set(this.deps.items().map((i) => i.name.trim().toLowerCase())));
  private readonly totals = computed(() => calc(this.doc()));

  readonly isNew = () => this.deps.mode === 'new';
  readonly quote = computed(() => ops.isQuote(this.doc()));
  readonly mode = computed(() => ops.modeOf(this.doc()));
  readonly feeName = computed(() => String(this.doc()['seller']?.taxName || '').trim() || 'Fee');

  readonly credit = computed<CreditInfo | null>(() => (this.isNew() ? creditInfo(this.doc(), this.deps.books()) : null));

  readonly rows = computed(() => {
    const doc = this.doc();
    const catalog = this.catalog();
    const C = this.totals();
    const oldOn = doc['meta']?.oldRate === true;
    return (doc['items'] as Loose[]).map((line, i) => {
      const r = C.rows[i];
      // while the name is being searched for, the row stays a search box
      const custom = this.list() !== i && ops.isCustomRow(line, catalog);
      const unit = QUANTITY_UNITS.includes(line['unit']) ? (line['unit'] as string) : 'Nos';
      const gst = line['gst'];
      const extra = oldOn ? [12, 28] : isLegacyGst(gst) ? [Number(gst)] : [];
      return {
        custom, unit, qty: +line['qty'] || 0,
        name: this.list() === i && this.search() !== null ? this.search()! : String(line['name'] ?? ''),
        hsn: String(line['hsn'] ?? ''),
        rate: line['rate'] === '' ? '' : r.unit.toFixed(2),
        value: r.filled ? r.tx.toFixed(2) : '',
        fee: gst === '' ? '' : String(r.g),
        gst: gst === '' ? '' : r.g,
        gstOptions: [...new Set([...GST_RATES, ...extra])].sort((a, b) => a - b),
        qtyLabel: `${+line['qty'] > 0 ? r.q : 'Qty'} ${unit}`,
        customQty: String(this.customQuantity() === i && +line['qty'] > 0 ? line['qty'] : +line['qty'] > 100 ? line['qty'] : ''),
      };
    });
  });

  readonly customerList = computed(() => {
    const typed = this.list() === 'customer' ? (this.search() ?? String(this.doc()['customer']?.name ?? '')).toLowerCase() : '';
    return this.deps.customers()
      .map((c, index) => ({ c, index }))
      .filter(({ c }) => c.active !== false)
      .map(({ c, index }) => ({ index, name: c.name, place: c.billing.split('\n').pop() ?? '', shown: c.name.toLowerCase().includes(typed) }));
  });

  readonly itemList = computed(() => {
    const open = this.list();
    const doc = this.doc();
    const typed = typeof open === 'number' ? (this.search() ?? String(doc['items'][open]?.name ?? '')).toLowerCase() : '';
    const showHsn = this.mode() === 'gst' || (this.mode() === 'none' && Boolean(doc['seller']?.gstin));
    return this.deps.items()
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.active !== false)
      .map(({ item, index }) => ({
        index, name: item.name, shown: item.name.toLowerCase().includes(typed),
        info: `${showHsn ? `HSN ${item.hsn} · ` : ''}₹${ops.itemRate(item, doc['customer']?.priceList).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      }));
  });

  readonly customer = computed(() => {
    const doc = this.doc();
    const c: Loose = doc['customer'] ?? {};
    const options = ops.shipOptions(this.deps.customers(), c);
    const at = options.findIndex((a) => a.address === c['shipping']);
    return {
      name: String(c['name'] ?? ''),
      priceList: c['priceList'] === 'wholesale' ? 'wholesale' : 'retail',
      hasDetails: CUSTOMER_FIELDS.some((k) => String(c[k] || '').trim()),
      canShip: Boolean(String(c['name'] || '').trim()),
      shipValue: c['shipSame'] ? '' : at >= 0 ? String(at) : 'other',
      shipOptions: options.map((a, i) => {
        const short = String(a.address || '').replace(/\s+/g, ' ').trim();
        const text = short.length > 34 ? `${short.slice(0, 33)}…` : short;
        return { value: String(i), label: a.label && a.label !== 'Shipping address' ? `${a.label}: ${text}` : text || `Saved address ${i + 1}` };
      }),
      oldRate: doc['meta']?.oldRate === true,
      oldRateShown: this.mode() === 'gst' && !this.quote() && !['creditnote', 'debitnote'].includes(doc['docType']),
    };
  });

  readonly dateMin = computed(() => String(this.doc()['meta']?.date ?? ''));
  readonly dates = computed(() => {
    const m: Loose = this.doc()['meta'] ?? {};
    return { date: String(m['date'] ?? ''), due: String(m['due'] ?? ''), valid: String(m['valid'] ?? '') } as Record<string, string>;
  });

  private readonly stateName = (code: unknown) => {
    const found = STATES.find(([k]) => k === code);
    return found ? (this.doc()['lang'] === 'hi' ? HINDI_STATES[found[1]] || found[1] : found[1]) : String(code ?? '');
  };

  readonly eway = computed(() => {
    const doc = this.doc();
    if (!this.isNew()) return null;
    const number = doc['eway']?.no;
    if (number && hasGoods(doc)) return { done: true, text: String(number), date: doc['eway'].date ? documentDate(doc['eway'].date, doc['lang']) : '' };
    return mayNeedEway(doc, this.totals().total, this.deps.ewayLimit()) ? { done: false, text: rupees(this.deps.ewayLimit()), date: '' } : null;
  });

  readonly warnings = computed(() => {
    const doc = this.doc();
    const C = this.totals();
    const out: string[] = [];
    const capped = C.rows.map((r, i) => (r.capped ? i + 1 : 0)).filter(Boolean);
    if (capped.length) out.push(capped.map((n) => `Discount on item ${n} is more than its amount, so it was limited to the amount.`).join(' '));
    if (C.discountCapped) out.push('The invoice discount is more than the amount, so it was limited to the amount.');
    const seller: Loose = doc['seller'] ?? {};
    if (seller['taxMode'] === 'composition' && seller['state'] && doc['meta']?.pos && seller['state'] !== doc['meta'].pos) {
      out.push(`You are a composition scheme seller, so you cannot sell to another state. The place of supply is ${this.stateName(doc['meta'].pos)}, but your state is ${this.stateName(seller['state'])}. The invoice cannot be saved like this.`);
    }
    if (this.mode() === 'none' && seller['gstin']) {
      const missing = C.rows.map((r, i) => (r.filled && !String(r.hsn || '').trim() ? i + 1 : 0)).filter(Boolean);
      if (missing.length) out.push(`HSN/SAC is missing on item${missing.length === 1 ? '' : 's'} ${missing.join(', ')}. A bill of supply from a GST-registered seller should show it. Add it in Item Details.`);
    }
    return out;
  });

  readonly footer = computed(() => {
    const doc = this.doc();
    const C = this.totals();
    const mark = String(doc['watermark'] ?? '');
    const amount = doc['discount']?.type === 'amount';
    const value = String(doc['discount']?.value ?? '');
    const received = partPaidAmount(doc);
    const credit = this.credit()?.applied ?? 0;
    const toPay = money2(C.total - credit);
    const full = received > 0 && received >= toPay;
    return {
      mark,
      markLabel: mark === 'draft' ? 'Draft' : (WATERMARKS.find(([k]) => k === mark)?.[1] ?? 'None'),
      note: mark === 'paid' ? 'The full amount is saved as received.' : mark === 'notpaid' ? 'Nothing is received now. Record the payment later from View All Invoices.'
        : mark === 'partpaid' ? 'Enter what the customer paid now.' : 'No stamp. Choose one, or leave it empty.',
      payMode: String(doc['payMode'] || defaultPayMode()),
      payPick: this.isNew() && mark === 'paid' && !this.quote(),
      part: this.isNew() && mark === 'partpaid' && !this.quote()
        ? {
            typed: String(doc['paidAmount'] ?? ''), total: rupees(money2(C.total)), credit: credit ? `−${rupees(credit)}` : '', received: rupees(received),
            full, due: full ? 'Nil' : rupees(money2(Math.max(0, toPay - received))),
            hint: !(received > 0) ? 'Enter the amount the customer paid now. The rest is shown as balance due.'
              : full ? 'This is the full amount, so the invoice will be saved as Paid.' : 'Record the rest later from View All Invoices (+ Record payment).',
          }
        : null,
      discount: value,
      amount,
      result: !C.discount ? '' : !amount ? `= −${rupees(C.discount)}` : doc['discount']?.basis === 'final' ? `= −${rupees(C.discount)} before GST` : `= ${+C.discountPercent.toFixed(2)}%`,
      capped: C.discountCapped,
      round: Boolean(doc['round']),
    };
  });

  readonly suggestions = computed(() => {
    const amount = this.doc()['discount']?.type === 'amount';
    const current = Number(this.doc()['discount']?.value);
    return SUGGESTIONS[amount ? 'amount' : 'percent'].map((n) => ({ value: String(n), label: amount ? `₹${n.toLocaleString('en-IN')}` : `${n}%`, active: current === n }));
  });

  /* ---------- what the controls do ---------- */

  private change(edit: (doc: Loose) => void): void {
    this.deps.change(edit);
  }

  toggleMobile(section: string): void {
    this.mobileOpen.update((open) => {
      const next = new Set(open);
      if (next.has(section)) next.delete(section);
      else {
        if (section.startsWith('row:')) for (const k of next) if (k.startsWith('row:')) next.delete(k); // one item open at a time
        next.add(section);
      }
      return next;
    });
  }

  setDate(field: string, value: string): void {
    this.change((d) => ops.setDate(d, field, value, this.deps.nextNumber));
  }

  oldRate(on: boolean): void {
    this.change((d) => (d['meta'].oldRate = on));
  }

  priceList(value: string): void {
    this.change((d) => {
      d['customer'].priceList = value;
      ops.reprice(d, this.deps.items());
    });
  }

  /* ----- customer ----- */

  openList(which: 'customer' | number): void {
    if (this.list() === which) return;
    this.closeList();
    this.list.set(which);
  }

  type(which: 'customer' | number, text: string): void {
    this.list.set(which);
    this.search.set(text);
  }

  /** A typed item name that was not picked from the list is kept: the row becomes a custom one. */
  closeList(): void {
    const open = this.list();
    const typed = this.search();
    this.list.set(null);
    this.search.set(null);
    if (typeof open === 'number' && typed !== null && this.doc()['items'][open] && this.doc()['items'][open].name !== typed) {
      this.change((d) => (d['items'][open].name = typed));
    }
  }

  private dropList(): void {
    this.list.set(null);
    this.search.set(null);
  }

  pickCustomer(index: number): void {
    const customer = this.deps.customers()[index];
    this.dropList();
    if (customer) this.change((d) => ops.pickCustomer(d, customer, this.deps.items()));
  }

  readonly customers = computed(() => this.deps.customers());

  /** What the customer drawer gave: written on this invoice only. */
  saveCustomer(values: Loose): void {
    this.customerDrawer.set(null);
    this.change((d) => ops.setCustomer(d, values));
  }

  addCustomer(): void {
    this.closeList();
    this.customerDrawer.set({ mode: 'add' });
  }

  editCustomer(): void {
    this.customerDrawer.set({ mode: 'edit' });
  }

  async clearCustomer(): Promise<void> {
    const name = String(this.doc()['customer']?.name ?? '').trim();
    const yes = await this.deps.confirm.ask('Clear the selected customer?', name
      ? `${name} and its details will be cleared from this invoice. Your saved customer records will not be affected.`
      : 'The customer details will be cleared from this invoice. Your saved customer records will not be affected.', 'Clear Customer');
    if (yes) this.change((d) => ops.clearCustomer(d));
  }

  shipTo(select: HTMLSelectElement): void {
    const choice = select.value;
    if (choice === 'other') {
      select.value = this.customer().shipValue; // shows the current choice until the drawer is saved
      this.customerDrawer.set({ mode: 'edit', otherAddress: true });
      return;
    }
    this.change((d) => ops.shipTo(d, choice, this.deps.customers()));
  }

  /* ----- item rows ----- */

  pickItem(row: number, index: number): void {
    const item = this.deps.items()[index];
    this.dropList();
    if (item) this.change((d) => ops.pickItem(d, row, item));
  }

  customItem(row: number): void {
    this.dropList();
    this.change((d) => ops.customItem(d, row));
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-icustomname="${row}"]`)?.focus());
  }

  backToList(row: number): void {
    this.change((d) => ops.backToList(d, row));
  }

  customName(row: number, value: string): void {
    this.change((d) => (d['items'][row].name = value.trim()));
  }

  setHsn(row: number, value: string): void {
    this.change((d) => (d['items'][row].hsn = value));
  }

  setRate(row: number, value: string): void {
    this.change((d) => ops.setRate(d, row, value));
  }

  setValue(row: number, box: HTMLInputElement): void {
    if (box.value !== '' && !(+this.doc()['items'][row].qty > 0)) {
      alert('Set the item quantity before editing its value.');
      box.value = this.rows()[row].value;
      return;
    }
    this.change((d) => ops.setValue(d, row, box.value));
  }

  setGst(row: number, value: string): void {
    this.change((d) => (d['items'][row].gst = +value));
  }

  addRow(): void {
    this.change((d) => ops.addRow(d));
    const row = this.doc()['items'].length - 1;
    requestAnimationFrame(() => {
      const box = document.querySelector<HTMLElement>(`[data-itempick="${row}"]`);
      box?.focus();
      box?.scrollIntoView({ block: 'nearest' });
    });
  }

  async deleteRow(row: number): Promise<void> {
    const name = String(this.doc()['items'][row]?.name ?? '').trim();
    const yes = await this.deps.confirm.ask('Delete this invoice item?', name
      ? `${name} and its quantity, rate, and tax will be deleted from this invoice.` : 'This item row will be deleted from this invoice.');
    if (yes) this.change((d) => ops.deleteRow(d, row));
  }

  /* ----- quantity and unit ----- */

  toggleQuantity(row: number): void {
    this.customQuantity.set(-1);
    this.quantityError.set('');
    this.quantityMenu.update((open) => (open === row ? -1 : row));
  }

  closeQuantity(): void {
    if (this.quantityMenu() === -1 && this.customQuantity() === -1) return;
    this.quantityMenu.set(-1);
    this.customQuantity.set(-1);
    this.quantityError.set('');
  }

  openCustomQuantity(row: number): void {
    this.quantityMenu.set(row);
    this.customQuantity.set(row);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-custom-quantity-input="${row}"]`)?.focus());
  }

  pickQuantity(row: number, qty: number): void {
    this.customQuantity.set(-1);
    this.change((d) => (d['items'][row].qty = qty));
    this.afterQuantity(row);
  }

  pickUnit(row: number, unit: string): void {
    this.change((d) => ops.setUnit(d, row, unit));
    this.afterQuantity(row);
  }

  private afterQuantity(row: number): void {
    this.quantityMenu.set(ops.closesQuantityMenu(this.doc(), row) ? -1 : row);
  }

  typeQuantity(row: number, box: HTMLInputElement): void {
    const value = Number(box.value);
    if (!Number.isFinite(value) || value <= 0) {
      this.quantityError.set(box.value ? 'Enter a quantity greater than zero.' : '');
      return;
    }
    this.quantityError.set('');
    this.change((d) => (d['items'][row].qty = value));
    const kept = this.doc()['items'][row].qty;
    if (kept !== value) {
      box.value = String(kept);
      this.quantityError.set(`Only ${kept} in stock.`);
    }
  }

  enterQuantity(row: number, box: HTMLInputElement, event: Event): void {
    event.preventDefault();
    const value = Number(box.value);
    if (!Number.isFinite(value) || value <= 0) {
      this.quantityError.set('Enter a quantity greater than zero.');
      return;
    }
    this.change((d) => (d['items'][row].qty = value));
    this.customQuantity.set(-1);
    this.afterQuantity(row);
  }

  /* ----- watermark, payment, discount ----- */

  /** Clicking the chosen stamp again removes it. A draft being edited stays stamped DRAFT, as in the original. */
  watermark(key: string): void {
    if (!this.isNew()) return;
    this.change((d) => (d['watermark'] = d['watermark'] === key ? '' : key));
  }

  payMode(value: string): void {
    rememberPayMode(value);
    this.change((d) => (d['payMode'] = value));
  }

  useCredit(on: boolean): void {
    this.change((d) => (d['useCredit'] = on));
  }

  /** The amount box takes only a number. */
  partAmount(box: HTMLInputElement): void {
    const clean = box.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/^(\d+\.\d{2}).+$/, '$1');
    if (clean !== box.value) box.value = clean;
    this.change((d) => (d['paidAmount'] = clean));
  }

  private setDiscount(patch: Loose): void {
    this.change((d) => (d['discount'] = { type: 'percent', value: '', ...d['discount'], ...patch }));
  }

  typeDiscount(box: HTMLInputElement): void {
    let text = box.value.replace(/[^0-9.]/g, '');
    const dot = text.indexOf('.');
    if (dot >= 0) text = text.slice(0, dot + 1) + text.slice(dot + 1).replace(/\./g, '');
    if (text !== box.value) box.value = text;
    this.discountMenu.set(null);
    this.setDiscount({ value: text });
  }

  openDiscountMenu(box: HTMLElement): void {
    const r = box.getBoundingClientRect();
    this.discountMenu.set({ left: r.left, top: r.bottom + 4, width: Math.max(r.width, 96) });
  }

  pickDiscount(value: string): void {
    this.discountMenu.set(null);
    this.setDiscount({ value });
  }

  discountType(type: 'percent' | 'amount'): void {
    this.discountMenu.set(null);
    const now = this.doc()['discount'];
    if ((now?.type || 'percent') === type) return;
    const C = this.totals(); // keep the same discount when switching between % and ₹
    const value = type === 'amount' ? (now?.basis === 'final' ? C.billDiscount : C.discount) : C.discountPercent;
    this.setDiscount({ type, value: value ? String(+value.toFixed(type === 'amount' ? 2 : 4)) : '' });
  }

  clearDiscount(): void {
    this.setDiscount({ value: '' });
  }

  roundOff(on: boolean): void {
    this.deps.roundChosen(on);
    this.change((d) => (d['round'] = on));
  }

  openEway(): void {
    this.deps.openEway();
  }

  /** A click elsewhere closes the lists. */
  outside(target: HTMLElement): void {
    if (!target.closest('.quantity-unit-picker')) this.closeQuantity();
    const list = this.list();
    if (list !== null && !target.closest(list === 'customer' ? '.cust-picker-wrap' : '.item-picker-wrap')) this.closeList();
    if (!target.closest('.disc-menu, [data-disc="value"]')) this.discountMenu.set(null);
  }

  escape(): void {
    this.closeQuantity();
    this.discountMenu.set(null);
  }
}
