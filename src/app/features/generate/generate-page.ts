import { Component, DestroyRef, ElementRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { Language } from '../../core/i18n/language';
import { InvoiceSheets, SheetResources, defaultStyle, paperOf } from '../../core/invoice-sheets';
import { Printer } from '../../core/printer';
import { PageHeading } from '../../layout/page-heading';
import { Confirm } from '../../shared/confirm';
import { InvoiceCustomerDrawer } from '../../shared/invoice-sheet/invoice-customer-drawer';
import { InvoiceSheet } from '../../shared/invoice-sheet/invoice-sheet';
import { SheetEditor } from '../../shared/invoice-sheet/sheet-editor';
import { Toasts } from '../../shared/toasts';
import { Draft, taxModeOf } from '../../domain/draft';
import * as ops from '../../domain/editor';
import { rupees } from '../../domain/format';
import { calc } from '../../domain/invoice-calc';
import { Override, planSave } from '../../domain/invoice-save';
import { copyLabels } from '../../domain/invoice-sheet';
import { PAPERS } from '../../domain/invoice-style';
import { InvoiceRecord } from '../../domain/invoices';
import { Books } from '../../domain/ledger';
import { EwayDialog } from '../invoices/eway-dialog';
import { NoteDrawer } from '../invoices/note-drawer';
import { chosenTab } from '../invoices/asked-preview';

type Loose = Record<string, any>;

const newDraftId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** The invoice being made: the sheet with its controls, the settings above it and what can be done with it. */
import { WelcomeNotices } from '../../shared/welcome-notices';

@Component({
  selector: 'app-generate-page',
  imports: [InvoiceSheet, InvoiceCustomerDrawer, EwayDialog, NoteDrawer, WelcomeNotices],
  templateUrl: './generate-page.html',
  host: {
    style: 'display: contents',
    '(document:click)': 'outside($any($event.target))',
    '(document:keydown.escape)': 'menu.set(false)',
  },
})
export class GeneratePage {
  private readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  private readonly confirm = inject(Confirm);
  private readonly toasts = inject(Toasts);
  private readonly language = inject(Language);
  private readonly builder = inject(InvoiceSheets);
  private readonly printer = inject(Printer);
  private readonly router = inject(Router);
  private readonly menuBox = viewChild<ElementRef<HTMLElement>>('menuBox');

  protected readonly money = rupees;
  protected readonly papers = Object.entries(PAPERS).map(([key, paper]) => [key, paper.label] as const);

  protected readonly doc = computed(() => this.store.draft() as Loose);
  private readonly books = computed<Books>(() => ({ invoices: this.database.data()?.invoices ?? [], payments: this.database.data()?.payments ?? [] }));

  protected readonly menu = signal(false);
  protected readonly settingsOpen = signal(false);
  protected readonly ewayRecord = signal<InvoiceRecord | null>(null);
  protected readonly override = signal<(Override & { answer: (yes: boolean) => void }) | null>(null);
  protected readonly creditNoteFor = signal<InvoiceRecord | null>(null);
  protected readonly storageFull = signal(false);
  private saving = false;
  /** A fresh invoice follows once the saved one has been printed. */
  private startNewAfterPrint = false;

  protected readonly editor = new SheetEditor({
    doc: this.doc,
    change: (edit) => this.change(edit),
    mode: 'new',
    customers: computed(() => this.database.data()?.customers ?? []),
    items: computed(() => this.database.data()?.items ?? []),
    books: this.books,
    ewayLimit: this.store.ewayLimit,
    nextNumber: (date, quote) => this.store.nextNumber(date, '', quote),
    roundChosen: (on) => this.store.chooseRound(on),
    confirm: this.confirm,
    warn: (message) => this.toasts.show(message, 'warning'),
    openEway: () => this.openEway(),
  });

  /* ----- the sheet ----- */

  private readonly resources = signal<SheetResources | null>(null);
  private readonly resourceKey = computed(() => {
    const doc = this.doc();
    return JSON.stringify([doc['lang'], doc['seller']?.logo, doc['sign']?.sig]);
  });
  protected readonly model = computed(() => {
    const resources = this.resources();
    if (!resources) return null;
    this.database.data(); // payments and item names show on the sheet
    const doc = this.doc();
    return this.builder.sheet(doc, resources, { copy: copyLabels(doc)[0], status: null, liveCredit: this.editor.credit()?.applied });
  });

  /* ----- what surrounds it ----- */

  protected readonly quote = computed(() => ops.isQuote(this.doc()));
  private readonly businessMode = computed(() => taxModeOf(this.store.business() ?? this.doc()['seller']));
  protected readonly labels = computed(() => copyLabels(this.doc()).length);
  protected readonly copies = computed(() => Math.min(Number(this.doc()['copies']) || 1, this.labels()));
  protected readonly paper = computed(() => paperOf(this.doc(), 'chosen'));
  protected readonly priceMode = computed(() => (this.doc()['priceMode'] === 'incl' ? 'incl' : 'excl'));
  protected readonly summary = computed(() => {
    const word = this.resources()?.word ?? ((text: string) => text);
    const copies = Number(this.doc()['copies']) || 1;
    return [
      this.quote() ? word('Quotation') : '',
      word(this.priceMode() === 'incl' ? 'GST included' : 'GST on top'),
      word(`${copies} ${copies === 1 ? 'copy' : 'copies'}`),
      PAPERS[this.paper()].label.replace(/\s*\(.*\)/, ''),
    ].filter(Boolean).join(' · ');
  });

  protected readonly total = computed(() => rupees(calc(this.doc()).total));
  protected readonly itemCount = computed(() => {
    const count = (this.doc()['items'] as Loose[]).filter((item) => String(item['name'] || '').trim()).length;
    return `${count} item${count === 1 ? '' : 's'}`;
  });

  constructor() {
    // the invoice follows the app's language and template, and its tax type
    effect(() => {
      this.language.code();
      this.database.data();
      this.store.draft();
      untracked(() => this.settle());
    });

    let asked = 0;
    effect(() => {
      this.resourceKey();
      const mine = ++asked;
      untracked(() => {
        const doc = this.doc();
        void this.builder.resources(doc['lang'], doc['seller']?.logo, doc['sign']?.sig).then((found) => {
          if (mine === asked) this.resources.set(found);
        });
      });
    });

    const heading = inject(PageHeading);
    effect(() => {
      const gst = this.businessMode() === 'gst';
      heading.override.set(this.quote()
        ? { heading: 'Quotation Preview', intro: 'Create and preview your quotation.' }
        : gst
          ? { heading: 'Tax Invoice Preview', intro: 'Create and preview your GST invoice.' }
          : { heading: 'Bill Preview', intro: 'Create and preview your bill.' });
    });

    // the existing stylesheet hides tax columns from these classes on <body>
    effect(() => {
      const mode = this.businessMode();
      const classes = document.body.classList;
      classes.toggle('tax-nongst', mode !== 'gst');
      classes.toggle('tax-mode-none', mode === 'none');
      classes.toggle('tax-mode-own', mode === 'own');
    });

    const afterPrint = () => {
      if (!this.startNewAfterPrint) return;
      this.startNewAfterPrint = false;
      this.startNew();
    };
    window.addEventListener('afterprint', afterPrint);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('afterprint', afterPrint);
      heading.override.set(null);
      if (this.startNewAfterPrint) this.startNew();
    });
  }

  private settle(): void {
    const next = structuredClone(this.store.draft()) as Loose;
    next['lang'] = this.language.code();
    next['style'] = defaultStyle();
    ops.enforceTaxMode(next);
    if (JSON.stringify(next) !== JSON.stringify(this.store.draft())) this.keepOnScreen(next);
  }

  private keepOnScreen(next: Loose): void {
    this.storageFull.set(!this.store.edit(next as Draft));
  }

  /** Every change made to the invoice: a quantity that is more than the stock is lowered at once. */
  private change(edit: (doc: Loose) => void): void {
    const next = structuredClone(this.store.draft()) as Loose;
    edit(next);
    const data = this.database.data();
    const warning = data ? ops.clampStock(next, data.items) : '';
    this.keepOnScreen(next);
    if (warning) this.toasts.show(warning, 'warning');
  }

  /* ----- settings ----- */

  protected setPriceMode(value: string): void {
    this.change((d) => (d['priceMode'] = value));
  }

  protected setCopies(value: string): void {
    this.change((d) => (d['copies'] = +value));
  }

  protected setPaper(value: string): void {
    this.change((d) => (d['paper'] = PAPERS[value] ? value : ''));
  }

  protected setQuote(on: boolean): void {
    this.change((d) => ops.setDocType(d, on, (date, quote) => this.store.nextNumber(date, '', quote)));
  }

  /* ----- actions ----- */

  protected async newInvoice(): Promise<void> {
    if (!ops.isBlank(this.doc()) && !(await this.confirm.ask('Discard the current invoice?',
      'The invoice you are working on has not been saved. Discard it and start a new invoice, or cancel to keep working on it.', 'Discard'))) return;
    this.startNew();
  }

  private startNew(): void {
    this.change((d) => ops.startNew(d, this.store.roundDefault(), (date, quote) => this.store.nextNumber(date, '', quote)));
    this.editor.quantityMenu.set(-1);
    this.editor.customQuantity.set(-1);
    this.editor.mobileOpen.set(new Set());
  }

  protected outside(target: Element): void {
    if (this.menu() && !this.menuBox()?.nativeElement.contains(target)) this.menu.set(false);
  }

  protected async preview(): Promise<void> {
    this.menu.set(false);
    await this.print();
  }

  private async print(): Promise<void> {
    const doc = this.doc();
    const paper = paperOf(doc, 'chosen');
    const sheets = await this.builder.build(doc, {
      status: null, copies: Number(doc['copies']) || 1, smallPaper: paper === 'a5' || paper === 'a4half', liveCredit: this.editor.credit()?.applied,
    });
    this.printer.print({ sheets, paper });
  }

  protected async save(as: 'saved' | 'draft'): Promise<void> {
    this.menu.set(false);
    this.editor.closeList();
    if (this.saving) return;
    this.saving = true;
    try {
      if (await this.keep(as)) await this.afterSave(as);
    } finally {
      this.saving = false;
    }
  }

  private async keep(as: 'saved' | 'draft'): Promise<boolean> {
    const quote = this.quote();
    const word = quote ? 'quotation' : 'invoice';
    const fail = (message: string) => {
      this.toasts.show(message, 'error');
      return false;
    };
    const data = this.database.data();
    if (!this.database.connected() || !data) {
      return fail(`Connect the database, including invoices.csv, before saving ${word === 'invoice' ? 'an' : 'a'} ${word}.`);
    }
    // never save an invoice that sells more than the stock
    if (!quote && as === 'saved') {
      const checked = structuredClone(this.doc()) as Loose;
      const warning = ops.clampStock(checked, data.items);
      if (warning) {
        this.keepOnScreen(checked);
        this.toasts.show(warning, 'warning');
        return false;
      }
    }
    const plan = planSave(this.doc(), as, {
      nextNumber: (date) => this.store.nextNumber(date, '', quote),
      bigTurnover: data.bigTurnover === true,
      books: this.books(),
      filed: (this.store.gstr1()['filed'] as string[] | undefined) ?? [],
      paper: this.paper(),
      newDraftId,
    });
    if (plan.problem) {
      if (plan.field === 'part') {
        requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-part-amount]')?.focus());
      }
      return fail(plan.problem);
    }
    if (plan.confirm && !(await this.ask(plan.confirm))) return false;
    try {
      await this.database.updateInvoices(plan.change!);
    } catch (error) {
      console.error('Could not save invoice to the archive.', error);
      return fail(error instanceof Error && error.message ? error.message : 'Could not save this invoice.');
    }
    // the invoice on screen now matches what was saved (its own stock is not checked against itself)
    const shown = structuredClone(this.doc()) as Loose;
    shown['meta'].pos = plan.doc!['meta'].pos;
    shown['watermark'] = plan.doc!['watermark'];
    if (plan.draftId) shown['draftId'] = plan.draftId;
    this.keepOnScreen(shown);
    if (plan.no) this.store.noteNumberUsed(plan.no);
    if (as === 'draft') this.toasts.show('Draft invoice saved. It gets its invoice number when you save and print it.', 'success');
    else if (quote) this.toasts.show(`Quotation ${plan.no} was saved.`, 'success');
    else if (plan.confirm) this.toasts.show(`Invoice ${plan.no} is already saved. The previous saved invoice has been overridden.`, 'success');
    else this.toasts.show(`Invoice ${plan.no} saved to invoices.csv.`, 'success');
    return true;
  }

  private async afterSave(as: 'saved' | 'draft'): Promise<void> {
    if (as === 'draft') {
      chosenTab.set(this.quote() ? 'quotation' : 'draft');
      this.startNew();
      return;
    }
    chosenTab.set(this.quote() ? 'quotation' : 'saved');
    this.startNewAfterPrint = true;
    await this.print(); // saved first, then printed; a fresh invoice follows
  }

  /* ----- saving over a saved invoice ----- */

  private ask(question: Override): Promise<boolean> {
    return new Promise((answer) => this.override.set({ ...question, answer }));
  }

  protected answer(yes: boolean): void {
    this.override()?.answer(yes);
    this.override.set(null);
  }

  protected creditNoteInstead(): void {
    const issued = this.override()?.issued ?? null;
    this.answer(false);
    this.creditNoteFor.set(issued);
  }

  protected creditNoteSaved(): void {
    this.creditNoteFor.set(null);
    chosenTab.set('creditnote');
    void this.router.navigate(['/invoices']);
  }

  /* ----- e-way bill ----- */

  private openEway(): void {
    const doc = this.doc();
    this.ewayRecord.set({
      invoiceNo: String(doc['meta']?.no || ''),
      customerName: String(doc['customer']?.name || ''),
      total: calc(doc).total,
      invoiceDate: String(doc['meta']?.date || ''),
      status: 'saved',
      snapshot: structuredClone(doc),
    } as InvoiceRecord);
  }
}
