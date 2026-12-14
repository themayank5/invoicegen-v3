import { Injectable, inject } from '@angular/core';
import { SheetModel, copyLabels, sheetModel } from '../domain/invoice-sheet';
import { InvoiceStyle, PAPERS, TEMPLATE_KEY, readTemplates, templateStyle } from '../domain/invoice-style';
import { DatabaseService } from './database/database.service';
import { documentWords } from './i18n/language';

type Loose = Record<string, any>;

/** The paper a document is printed on: the one saved with it, else A4 (or, for a new invoice, the chosen default). */
export function paperOf(doc: Loose, fallback: 'a4' | 'chosen' = 'a4'): string {
  if (PAPERS[doc['paper']]) return doc['paper'];
  if (fallback === 'chosen') {
    try {
      const paper = JSON.parse(localStorage.getItem(TEMPLATE_KEY) || '{}')?.paper;
      if (PAPERS[paper]) return paper;
    } catch {
      /* use A4 */
    }
  }
  return 'a4';
}

/** The look a new invoice gets: the default template with the options saved for it. */
export function defaultStyle(): InvoiceStyle {
  let saved: unknown = null;
  try {
    saved = JSON.parse(localStorage.getItem(TEMPLATE_KEY) || 'null');
  } catch {
    /* use Classic */
  }
  const settings = readTemplates(saved);
  return templateStyle(settings, settings.defaultTemplate);
}

/** What a sheet needs that takes a moment to read: the words of its language and its pictures. */
export interface SheetResources {
  word: (english: string) => string;
  pictures: ReadonlyMap<string, string>;
}

/** Turns a saved (or current) invoice into what its sheets show: words, pictures, money and labels. */
@Injectable({ providedIn: 'root' })
export class InvoiceSheets {
  private readonly database = inject(DatabaseService);

  async resources(language: unknown, ...values: (string | null | undefined)[]): Promise<SheetResources> {
    const word = await documentWords(language);
    const pictures = new Map<string, string>();
    for (const value of values) {
      if (value) pictures.set(value, await this.database.picture(value));
    }
    return { word, pictures };
  }

  /** One sheet, made at once from what has already been read: used while the invoice is typed. */
  sheet(doc: Loose, resources: SheetResources, options: { copy: string; status: string | null; liveCredit?: number; smallPaper?: boolean }): SheetModel {
    const data = this.database.data();
    return sheetModel(doc, {
      ...options,
      books: { invoices: data?.invoices ?? [], payments: data?.payments ?? [] },
      catalog: (data?.items ?? []).map((item) => item.name),
      word: resources.word,
      picture: (value) => (value ? (resources.pictures.get(value) ?? '') : ''),
    });
  }

  /** One model for each copy asked for; a quotation is a single copy. */
  async build(doc: Loose, options: { status: string | null; copies?: number; smallPaper?: boolean; liveCredit?: number }): Promise<SheetModel[]> {
    const resources = await this.resources(doc['lang'], doc['seller']?.logo, doc['sign']?.sig);
    const labels = copyLabels(doc).slice(0, doc['docType'] === 'quotation' ? 1 : (options.copies ?? 1));
    return labels.map((copy) => this.sheet(doc, resources, { copy, status: options.status, smallPaper: options.smallPaper, liveCredit: options.liveCredit }));
  }
}
