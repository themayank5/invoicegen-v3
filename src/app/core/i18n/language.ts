import { DOCUMENT } from '@angular/common';
import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { dateLanguage } from '../../domain/format';
import { DatabaseService } from '../database/database.service';
import { Lookup, Translator } from './translator';

export const LANGUAGES = [['en', 'English'], ['hi', 'हिन्दी']] as const;
export type LanguageCode = (typeof LANGUAGES)[number][0];
/** The same key as the original app. */
const KEY = 'gst_invoice_lang_v1';

const known = (value: unknown): value is LanguageCode => LANGUAGES.some(([code]) => code === value);

function saved(): LanguageCode {
  try {
    const value = localStorage.getItem(KEY);
    return known(value) ? value : 'en';
  } catch {
    return 'en';
  }
}

type Dictionary = { HI: Record<string, string>; HI_PATTERNS: [RegExp, (match: RegExpMatchArray) => string | null | undefined][] };
type DictionaryWindow = Window & { invoicegenHindi?: Dictionary };

let loading: Promise<Dictionary> | null = null;

/** The dictionary (public/i18n/hindi.js) is only downloaded when Hindi is chosen. */
function dictionary(): Promise<Dictionary> {
  return (loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'i18n/hindi.js';
    script.onload = () => resolve((window as DictionaryWindow).invoicegenHindi!);
    script.onerror = () => {
      loading = null; // try again next time
      script.remove();
      reject(new Error('The Hindi words could not be loaded.'));
    };
    document.head.appendChild(script);
  }));
}

async function hindiLookup(): Promise<Lookup> {
  const { HI, HI_PATTERNS } = await dictionary();
  return (text) => {
    if (Object.prototype.hasOwnProperty.call(HI, text)) return HI[text];
    for (const [pattern, build] of HI_PATTERNS) {
      const match = text.match(pattern);
      if (match) {
        const result = build(match);
        if (result) return result;
      }
    }
    return null;
  };
}

/** A word as printed on a document, in that document's own language (not the language of the screens). */
export async function documentWords(language: unknown): Promise<(english: string) => string> {
  if (language !== 'hi') return (english) => english;
  try {
    const lookup = await hindiLookup();
    return (english) => lookup(english) ?? english;
  } catch (error) {
    console.warn((error as Error).message);
    return (english) => english;
  }
}

@Injectable({ providedIn: 'root' })
export class Language {
  private readonly document = inject(DOCUMENT);
  private readonly database = inject(DatabaseService);
  private readonly translator = new Translator(this.document.body);
  private readonly current = signal<LanguageCode>(saved());
  readonly code = this.current.asReadonly();

  constructor() {
    void this.apply(this.current());
    // the data folder keeps the language too, so it travels with the data
    effect(() => {
      const settings = this.database.data()?.settings;
      if (!settings) return;
      untracked(() => {
        const language = settings['language'];
        if (known(language) && language !== this.current() && this.database.folderIsNewer(settings)) this.use(language);
      });
    });
  }

  choose(code: string): void {
    if (!known(code) || code === this.current()) return;
    this.use(code);
    void this.database.updateSettings({ language: code });
  }

  private use(code: LanguageCode): void {
    this.current.set(code);
    try {
      localStorage.setItem(KEY, code);
    } catch {
      /* storage blocked */
    }
    void this.apply(code);
  }

  private async apply(code: LanguageCode): Promise<void> {
    this.document.documentElement.lang = code;
    dateLanguage.set(code);
    this.translator.stop();
    if (code !== 'hi') return;
    try {
      const lookup = await hindiLookup();
      if (this.current() === 'hi') this.translator.start(lookup);
    } catch (error) {
      console.warn((error as Error).message); // the screens stay in English
    }
  }
}
