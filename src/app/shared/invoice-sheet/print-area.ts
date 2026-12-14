import { Component, ElementRef, Injector, afterNextRender, computed, effect, inject, untracked, viewChild } from '@angular/core';
import { PrintJob, Printer } from '../../core/printer';
import { InvoiceSheet } from './invoice-sheet';
import { applyPaper, clearPaper, preparePrintRows } from './print-pages';

/** The pages being printed. The rest of the app is hidden while body has the class "printing". */
@Component({
  selector: 'app-print-area',
  imports: [InvoiceSheet],
  template: `@if (printer.job(); as job) {
    <main id="sheets" #holder>@for (sheet of job.sheets; track sheet) { <section [appSheet]="sheet" [receipt]="receipt()"></section> }</main>
  }`,
  host: { style: 'display: contents', '(window:afterprint)': 'done()' },
})
export class PrintArea {
  protected readonly printer = inject(Printer);
  private readonly injector = inject(Injector);
  private readonly holder = viewChild<ElementRef<HTMLElement>>('holder');

  protected readonly receipt = computed(() => {
    const paper = this.printer.job()?.paper;
    return paper === 'thermal58' ? '58' : paper === 'thermal80' ? '80' : '';
  });

  constructor() {
    effect(() => {
      const job = this.printer.job();
      if (!job) return;
      untracked(() => afterNextRender(() => void this.send(job), { injector: this.injector }));
    });
  }

  private async send({ paper, use }: PrintJob): Promise<void> {
    const holder = this.holder()?.nativeElement;
    if (!holder) return;
    // logos, signatures and the QR code must be drawn before the pages are measured
    await Promise.all([...holder.querySelectorAll('img')].map((image) => image.decode().catch(() => {})));
    requestAnimationFrame(() => {
      applyPaper(paper, holder);
      preparePrintRows(holder, paper);
      if (use) void use(holder).finally(() => this.done());
      else window.print();
    });
  }

  protected done(): void {
    if (!this.printer.job()) return;
    document.body.classList.remove('printing');
    clearPaper();
    this.printer.job.set(null);
  }
}
