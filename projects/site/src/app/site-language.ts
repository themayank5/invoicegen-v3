import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';

export type Lang = 'en' | 'hi';
const LANG_KEY = 'gst_invoice_lang_v1'; // the same key the app uses

/** The language of the home page, chosen with the switch in the header. */
@Injectable({ providedIn: 'root' })
export class SiteLanguage {
  private readonly document = inject(DOCUMENT);
  readonly code = signal<Lang>('en');

  /** The visitor's earlier choice. Only in the browser: the pages are built in advance in English. */
  restore(): void {
    try {
      this.code.set(localStorage.getItem(LANG_KEY) === 'hi' ? 'hi' : 'en');
    } catch {
      /* storage blocked */
    }
    this.apply();
  }

  choose(code: Lang): void {
    this.code.set(code);
    this.apply();
    try {
      localStorage.setItem(LANG_KEY, code);
    } catch {
      /* storage blocked */
    }
  }

  /** The other pages are in English only. */
  leave(): void {
    this.document.documentElement.lang = 'en-IN';
  }

  private apply(): void {
    this.document.documentElement.lang = this.code() === 'hi' ? 'hi' : 'en-IN';
  }
}
