import {
  Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input, linkedSignal, output, signal, untracked, viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { DatabaseService } from '../../core/database/database.service';
import { Language } from '../../core/i18n/language';
import { InvoiceSheets, SheetResources, paperOf } from '../../core/invoice-sheets';
import { DraftStore } from '../../core/draft.service';
import { Printer } from '../../core/printer';
import { Confirm } from '../../shared/confirm';
import { InvoiceCustomerDrawer } from '../../shared/invoice-sheet/invoice-customer-drawer';
import { SheetEditor } from '../../shared/invoice-sheet/sheet-editor';
import { Draft } from '../../domain/draft';
import * as ops from '../../domain/editor';
import { Books } from '../../domain/ledger';
import { copyLabels } from '../../domain/invoice-sheet';
import { Toasts } from '../../shared/toasts';
import { finishDraft, fromQuotation, saveFinished, updateDraft } from '../../domain/invoice-save';
import { rupees } from '../../domain/format';
import { SheetModel, documentDate, hasGoods } from '../../domain/invoice-sheet';
import { isCancelled, isNote } from '../../domain/invoice-list';
import { InvoiceRecord } from '../../domain/invoices';
import { InvoiceSheet } from '../../shared/invoice-sheet/invoice-sheet';

type Loose = Record<string, any>;

/** "History: Cancelled on 3 Dec 2026 (Duplicate invoice); …" */
const historyText = (record: InvoiceRecord, date: (value: unknown) => string): string => {
  const log = (record.snapshot['audit'] as Loose[] | undefined) ?? [];
  return log.length ? ` History: ${log.map((a) => `${a['action']} on ${date(a['date'])}${a['reason'] ? ` (${a['reason']})` : ''}`).join('; ')}.` : '';
};

/** A saved invoice, quotation or note as it prints, with what can be done with it. */
@Component({
  selector: 'app-invoice-preview',
  imports: [InvoiceSheet, InvoiceCustomerDrawer],
  templateUrl: './invoice-preview.html',
  host: { style: 'display: contents', '(window:resize)': 'fit()', '(document:keydown.escape)': 'escape()' },
})
export class InvoicePreview {
  readonly record = input.required<InvoiceRecord>();
  readonly closed = output<void>();
  /** A draft was saved with its number: the list now holds this record instead. */
  readonly finished = output<InvoiceRecord>();
  readonly cancel = output<InvoiceRecord>();
  readonly restore = output<InvoiceRecord>();
  readonly eway = output<InvoiceRecord>();
  readonly note = output<{ kind: 'credit' | 'debit'; record: InvoiceRecord }>();

  private readonly database = inject(DatabaseService);
  private readonly builder = inject(InvoiceSheets);
  private readonly printer = inject(Printer);
  private readonly drafts = inject(DraftStore);
  private readonly toasts = inject(Toasts);
  private readonly injector = inject(Injector);
  private readonly holder = viewChild<ElementRef<HTMLElement>>('holder');
  private readonly printButton = viewChild<ElementRef<HTMLButtonElement>>('printButton');

  private readonly router = inject(Router);
  private readonly language = inject(Language);
  private readonly confirm = inject(Confirm);

  protected readonly money = rupees;
  protected readonly models = signal<SheetModel[]>([]);
  protected readonly problem = linkedSignal<InvoiceRecord, string>({ source: this.record, computation: () => '' });
  private saving = false;

  /** '' is the current version; otherwise the place of an earlier one in the history. */
  protected readonly version = linkedSignal<InvoiceRecord, string>({ source: this.record, computation: () => '' });
  private readonly history = computed(() => (this.record().status === 'saved' ? ((this.record().snapshot['history'] as Loose[] | undefined) ?? []) : []));
  protected readonly versions = computed(() => this.history().map((v, i) => {
    const when = new Date(v['replacedAt']);
    return {
      value: String(i),
      text: `Version before ${documentDate(String(v['replacedAt'] || '').slice(0, 10), this.record().snapshot['lang'])} ${when.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} (${rupees(v['total'])})`,
    };
  }).reverse());

  /** The invoice on the sheet: the saved one, or an earlier version with today's pictures. */
  private readonly document = computed<Loose>(() => {
    const record = this.record();
    const earlier = this.version() === '' ? null : this.history()[Number(this.version())];
    const snapshot = record.snapshot as Loose;
    const doc: Loose = { ...((earlier ? earlier['snapshot'] : snapshot) as Loose) };
    delete doc['history'];
    if (earlier) {
      doc['seller'] = { ...doc['seller'], logo: snapshot['seller']?.logo ?? null };
      doc['sign'] = { ...doc['sign'], sig: snapshot['sign']?.sig ?? null };
    }
    return doc;
  });

  protected readonly view = computed(() => {
    const record = this.record();
    const snapshot = record.snapshot as Loose;
    const gone = isCancelled(record);
    // like the original, dates here are written in the language of the document
    const date = (value: unknown) => documentDate(value, snapshot['lang']);
    const info: Loose = snapshot['cancelled'] || {};
    const goneText = `Cancelled on ${date(info['date'])}${info['reason'] ? ` · ${info['reason']}` : ''}${info['note'] ? ` · ${info['note']}` : ''}. It is not counted anywhere.${historyText(record, date)}`;
    const quote = record.status === 'quotation' || snapshot['docType'] === 'quotation';
    const draft = record.status === 'draft';
    const saved = record.status === 'saved';
    const current = this.version() === '';
    const base = {
      edit: false, editQuote: false, convert: false, notes: saved && current, eway: false, ewayText: '',
      cancel: saved && current ? 'Cancel invoice' : '', restore: '', print: '', savePrint: '',
    };
    if (record.status === 'cancelled') {
      return { ...base, title: `Invoice ${record.invoiceNo} (cancelled)`, intro: goneText, restore: 'Restore invoice', print: 'Print Invoice' };
    }
    if (isNote(record)) {
      const debit = record.status === 'debitnote';
      const note: Loose = (debit ? snapshot['debitNote'] : snapshot['creditNote']) || {};
      return {
        ...base,
        title: `${debit ? 'Debit' : 'Credit'} note ${record.invoiceNo}`,
        intro: gone ? goneText : `Against invoice ${note['against'] || ''} for ${record.customerName || 'the customer'}${note['reasonText'] ? ` · ${note['reasonText']}` : ''}.${historyText(record, date)}`,
        cancel: gone ? '' : `Cancel ${debit ? 'debit' : 'credit'} note`,
        restore: gone ? `Restore ${debit ? 'debit' : 'credit'} note` : '',
        print: debit ? 'Print Debit Note' : 'Print Credit Note',
      };
    }
    const word = quote ? 'quotation' : 'invoice';
    const customer = record.customerName || 'customer';
    return {
      ...base,
      title: draft ? `Draft ${word}` : `${quote ? 'Quotation' : 'Invoice'} ${record.invoiceNo}`,
      intro: draft ? `Draft ${word} for ${customer}. It gets its number when you save and print it.` : quote ? `Quotation for ${customer}.` : `Saved invoice for ${customer}.`,
      edit: draft,
      editQuote: record.status === 'quotation',
      convert: record.status === 'quotation',
      eway: saved && hasGoods(snapshot) && Boolean(String(snapshot['seller']?.gstin || '').trim()),
      ewayText: snapshot['eway']?.no ? 'E-way bill ✓' : 'E-way bill',
      print: draft ? '' : quote ? 'Print Quotation' : 'Print Invoice',
      savePrint: draft ? (quote ? 'Save & Print Quotation' : 'Save & Print Invoice') : '',
    };
  });

  /* ---------- editing a draft ---------- */

  /** The copy being edited; null while the draft is only being looked at. */
  protected readonly editing = linkedSignal<InvoiceRecord, Loose | null>({ source: this.record, computation: () => null });
  protected readonly editor = linkedSignal<InvoiceRecord, SheetEditor | null>({ source: this.record, computation: () => null });
  private readonly resources = signal<SheetResources | null>(null);

  protected readonly editModel = computed(() => {
    const doc = this.editing();
    const resources = this.resources();
    if (!doc || !resources) return null;
    this.database.data(); // item names show on the sheet
    return this.builder.sheet(doc, resources, { copy: copyLabels(doc)[0], status: 'draft' });
  });

  protected async edit(): Promise<void> {
    const record = this.record();
    if (record.status !== 'draft') return; // saved invoices are read-only
    const doc = structuredClone(record.snapshot) as Loose;
    this.resources.set(await this.builder.resources(doc['lang'], doc['seller']?.logo, doc['sign']?.sig));
    this.editing.set(doc);
    this.problem.set('');
    this.editor.set(new SheetEditor({
      doc: computed(() => this.editing() ?? doc),
      change: (change) => this.change(change),
      mode: 'draft',
      customers: computed(() => this.database.data()?.customers ?? []),
      items: computed(() => this.database.data()?.items ?? []),
      books: computed<Books>(() => ({ invoices: this.database.data()?.invoices ?? [], payments: this.database.data()?.payments ?? [] })),
      ewayLimit: this.drafts.ewayLimit,
      nextNumber: (date, quote) => this.drafts.nextNumber(date, '', quote),
      roundChosen: (on) => this.drafts.chooseRound(on),
      confirm: this.confirm,
      warn: (message) => this.toasts.show(message, 'warning'),
      openEway: () => undefined,
    }));
    document.body.classList.add('invoice-preview-editing');
    this.holder()?.nativeElement.querySelectorAll<HTMLElement>('.sheet').forEach((sheet) => (sheet.style.zoom = ''));
  }

  private change(edit: (doc: Loose) => void): void {
    const current = this.editing();
    if (!current) return;
    const next = structuredClone(current);
    edit(next);
    ops.enforceTaxMode(next);
    const data = this.database.data();
    const warning = data ? ops.clampStock(next, data.items) : '';
    this.editing.set(next);
    if (warning) this.toasts.show(warning, 'warning');
  }

  protected cancelEdit(): void {
    this.editing.set(null);
    this.editor.set(null);
    this.problem.set('');
    document.body.classList.remove('invoice-preview-editing');
    afterNextRender(() => requestAnimationFrame(() => this.fit()), { injector: this.injector });
  }

  /** Escape leaves the editing first, and does nothing while something else is open over the preview. */
  protected escape(): void {
    if (document.querySelector('.customer-drawer.is-open:not(#invoicePreviewDrawer), dialog[open], #actionConfirmModal')) return;
    if (this.editing()) this.cancelEdit();
    else this.closed.emit();
  }

  /** Saves what is being edited, as a draft again or as the real invoice. */
  protected async saveEdit(as: 'saved' | 'draft'): Promise<void> {
    if (as === 'saved') return this.saveAndPrint();
    const doc = this.editing();
    if (!doc || this.saving) return;
    const record = this.record();
    const next = updateDraft(record, { ...doc, paper: paperOf(doc) }, () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`);
    this.saving = true;
    try {
      await this.database.updateInvoices(next.change);
      const id = next.record.snapshot['draftId'];
      const saved = this.database.data()?.invoices.find((r) => r.status === 'draft' && r.snapshot['draftId'] === id);
      this.cancelEdit();
      if (saved) this.finished.emit(saved);
      this.toasts.show(`Draft ${doc['docType'] === 'quotation' ? 'quotation' : 'invoice'} was updated in invoices.csv.`, 'success');
    } catch (error) {
      console.error('Could not update the archived invoice.', error);
      this.problem.set(error instanceof Error ? error.message : 'Could not save this invoice.');
    } finally {
      this.saving = false;
    }
  }

  /* ---------- quotations ---------- */

  protected openQuotation(mode: 'edit' | 'convert'): void {
    const record = this.record();
    if (record.status !== 'quotation') return;
    const converted = record.snapshot['convertedTo'];
    if (mode === 'convert' && converted && !window.confirm(`This quotation was already turned into invoice ${converted}. Create another invoice from it?`)) return;
    const doc = fromQuotation(record, mode, (date) => this.drafts.nextNumber(date, '', false));
    this.language.choose(doc['lang'] || 'en'); // it opens in the language it was written in
    const data = this.database.data();
    const warning = data ? ops.clampStock(doc, data.items) : '';
    if (warning) this.toasts.show(warning, 'warning');
    this.drafts.edit(doc as Draft);
    this.closed.emit();
    void this.router.navigate(['/generate']);
    this.toasts.show(mode === 'convert'
      ? `Quotation ${record.invoiceNo} is ready as invoice ${doc['meta'].no}. Check it, then use Invoice Actions to save.`
      : `Editing quotation ${record.invoiceNo}. Saving it replaces the saved quotation.`, 'success');
  }

  constructor() {
    inject(DestroyRef).onDestroy(() => document.body.classList.remove('invoice-preview-editing'));
    let asked = 0;
    effect(() => {
      const doc = this.document();
      const status = this.record().status;
      this.database.data(); // payments and item names show on the sheet
      const mine = ++asked;
      untracked(() => void this.builder.build(doc, { status }).then((models) => {
        if (mine !== asked) return;
        this.models.set(models);
        afterNextRender(() => requestAnimationFrame(() => this.fit()), { injector: this.injector });
      }));
    });
    afterNextRender(() => this.printButton()?.nativeElement.focus());
  }

  /** Small screens: the page is shrunk to the width of the drawer. */
  protected fit(): void {
    const holder = this.holder()?.nativeElement;
    if (!holder) return;
    holder.querySelectorAll<HTMLElement>('.sheet').forEach((sheet) => {
      sheet.style.zoom = '';
      const available = holder.clientWidth - 8;
      if (window.innerWidth < 992 && sheet.offsetWidth > available && available > 0) sheet.style.zoom = String(Math.max(0.3, available / sheet.offsetWidth));
    });
  }

  /** A draft gets the next free number and today's date, is saved, and prints. */
  protected async saveAndPrint(): Promise<void> {
    if (this.saving) return;
    const record = this.record();
    const source = this.editing() ?? (record.snapshot as Loose);
    const { doc, problem } = finishDraft(source, {
      nextNumber: (date) => this.drafts.nextNumber(date, '', source['docType'] === 'quotation'),
      bigTurnover: this.database.data()?.bigTurnover === true,
    });
    this.problem.set(problem);
    if (problem) return;
    doc['paper'] = paperOf(doc, 'chosen');
    this.saving = true;
    try {
      await this.database.updateInvoices(saveFinished(record, doc));
      this.drafts.noteNumberUsed(doc['meta'].no);
      this.toasts.show(`${doc['docType'] === 'quotation' ? 'Quotation' : 'Invoice'} ${doc['meta'].no} was saved.`, 'success');
      const saved = this.database.data()?.invoices.find((r) => r.status !== 'draft' && r.invoiceNo === doc['meta'].no);
      this.cancelEdit();
      if (saved) this.finished.emit(saved);
      await this.print(doc);
    } catch (error) {
      console.error('Could not update the archived invoice.', error);
      this.problem.set(error instanceof Error ? error.message : 'Could not save this invoice.');
    } finally {
      this.saving = false;
    }
  }

  protected async print(doc: Loose = this.document()): Promise<void> {
    const paper = paperOf(doc);
    const status = doc['draftId'] ? 'draft' : this.record().status === 'draft' ? (doc['docType'] === 'quotation' ? 'quotation' : 'saved') : this.record().status;
    const sheets = await this.builder.build(doc, { status, copies: Number(doc['copies']) || 1, smallPaper: paper === 'a5' || paper === 'a4half' });
    this.printer.print({ sheets, paper });
  }
}
