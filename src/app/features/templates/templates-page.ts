import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { DraftStore } from '../../core/draft.service';
import { Language } from '../../core/i18n/language';
import { InvoiceSheets, SheetResources } from '../../core/invoice-sheets';
import { SheetModel, copyLabels, sheetModel } from '../../domain/invoice-sheet';
import { PAPERS, TEMPLATES, Template, templateStyle } from '../../domain/invoice-style';
import { sampleInvoice } from '../../domain/template-sample';
import { InvoiceSheet } from '../../shared/invoice-sheet/invoice-sheet';
import { Toasts } from '../../shared/toasts';
import { FitPreview } from './fit-preview';

const INFO: Record<Template, { label: string; description: string }> = {
  classic: { label: 'Classic', description: 'Boxed header with the logo beside your company details.' },
  modern: { label: 'Modern', description: 'Coloured banner, invoice details as chips and card-style bank and signature.' },
  elegant: { label: 'Elegant', description: 'Centred letterhead with framed details and a one-row bottom.' },
  minimal: { label: 'Minimal', description: 'Clean and airy: company on the left, invoice details listed on the right, no boxes.' },
  corporate: { label: 'Corporate', description: 'Two-tone header with a coloured company panel and a joined bank, QR and signature strip.' },
};

const ACCENTS = [
  ['#000000', 'Black'], ['#2563eb', 'Blue'], ['#0f766e', 'Teal'], ['#7c3aed', 'Violet'], ['#be123c', 'Crimson'], ['#c2410c', 'Orange'],
] as const;

const SHOWN = [
  ['showLogo', 'Company logo'], ['showBank', 'Bank details'], ['showQr', 'UPI QR code'], ['showSignature', 'Signature'],
  ['showTerms', 'Terms & conditions'],
] as const;

/** The invoice layout and style used for new invoices. */
@Component({
  selector: 'app-templates-page',
  imports: [InvoiceSheet, FitPreview],
  templateUrl: './templates-page.html',
  host: { style: 'display: contents', '(document:keydown.escape)': 'close()' },
})
export class TemplatesPage {
  private readonly store = inject(DraftStore);
  private readonly builder = inject(InvoiceSheets);
  private readonly language = inject(Language);
  private readonly toasts = inject(Toasts);

  protected readonly accents = ACCENTS;
  protected readonly shown = SHOWN;
  protected readonly papers = Object.entries(PAPERS).map(([key, paper]) => [key, paper.label] as const);
  protected readonly settings = this.store.templates;

  private readonly resources = signal<SheetResources | null>(null);

  protected readonly tiles = computed(() => {
    const settings = this.settings();
    return TEMPLATES.map((key) => {
      const style = templateStyle(settings, key);
      return { key, ...INFO[key], style, isDefault: settings.defaultTemplate === key, model: this.preview(style) };
    });
  });

  /* ----- the drawer of one template ----- */

  private readonly openKey = signal<Template | null>(null);
  protected readonly open = computed(() => this.tiles().find((tile) => tile.key === this.openKey()) ?? null);
  private trigger: HTMLElement | null = null;

  constructor() {
    let asked = 0;
    effect(() => {
      const lang = this.language.code();
      const mine = ++asked;
      untracked(() => {
        const sample = sampleInvoice(templateStyle(this.settings(), 'classic'), lang);
        void this.builder.resources(lang, sample.seller.logo, sample.sign.sig).then((found) => {
          if (mine === asked) this.resources.set(found);
        });
      });
    });
  }

  private preview(style: ReturnType<typeof templateStyle>): SheetModel | null {
    const resources = this.resources();
    if (!resources) return null;
    const doc = sampleInvoice(style, this.language.code()) as Record<string, any>;
    return sheetModel(doc, {
      copy: copyLabels(doc)[0], status: null, books: { invoices: [], payments: [] }, catalog: [],
      word: resources.word, picture: (value) => (value ? (resources.pictures.get(value) ?? '') : ''),
    });
  }

  protected show(key: Template, event: Event): void {
    event.preventDefault();
    this.trigger = event.currentTarget as HTMLElement;
    this.openKey.set(key);
  }

  protected close(): void {
    if (!this.openKey()) return;
    if (this.trigger?.isConnected) this.trigger.focus();
    this.trigger = null;
    this.openKey.set(null);
  }

  /* ----- what is chosen (kept at once) ----- */

  protected makeDefault(key: Template): void {
    this.store.saveTemplates({ ...this.settings(), defaultTemplate: key });
  }

  protected setOption(key: Template, name: string, value: string | boolean): void {
    const settings = this.settings();
    this.store.saveTemplates({ ...settings, options: { ...settings.options, [key]: { ...settings.options[key], [name]: value } } });
  }

  protected reset(key: Template): void {
    const { [key]: _, ...options } = this.settings().options;
    this.store.saveTemplates({ ...this.settings(), options });
  }

  protected setPaper(paper: string): void {
    this.store.saveTemplates({ ...this.settings(), paper });
    this.toasts.show(`Default paper size: ${PAPERS[paper].label}. You can still change it for a single invoice on the Generate Invoice page.`, 'info');
  }
}
