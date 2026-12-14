import { Injectable, signal } from '@angular/core';
import { SheetModel } from '../domain/invoice-sheet';

export interface PrintJob {
  sheets: SheetModel[];
  paper: string;
  /** Set to do something other than printing with the finished pages (make a picture of them). */
  use?: (pages: HTMLElement) => Promise<void>;
}

/** Printing: the sheets are drawn in the print area of the app, printed, and taken away again. */
@Injectable({ providedIn: 'root' })
export class Printer {
  readonly job = signal<PrintJob | null>(null);

  print(job: PrintJob): void {
    document.body.classList.add('printing');
    this.job.set(job);
  }

  /** Lays the pages out exactly as for printing and hands them over, then puts the app back. */
  draw<T>(sheets: SheetModel[], paper: string, make: (pages: HTMLElement) => Promise<T>): Promise<T> {
    const scroll = window.scrollY;
    return new Promise<T>((resolve, reject) => {
      this.print({
        sheets,
        paper,
        use: (pages) => make(pages).then(resolve, reject).finally(() => requestAnimationFrame(() => window.scrollTo(0, scroll))),
      });
    });
  }
}
