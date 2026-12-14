import { Component, DestroyRef, OnInit, inject, input, output, signal } from '@angular/core';
import { InvoiceSheets, paperOf } from '../../core/invoice-sheets';
import { Printer } from '../../core/printer';
import { InvoiceRecord } from '../../domain/invoices';
import { sheetPicture } from '../../shared/invoice-sheet/sheet-picture';
import { Toasts } from '../../shared/toasts';

/** A picture of the invoice to copy and paste into WhatsApp or any app. */
@Component({
  selector: 'app-share-dialog',
  templateUrl: './share-dialog.html',
  host: { style: 'display: contents', '(window:keydown.escape)': 'closed.emit()' },
})
export class ShareDialog implements OnInit {
  readonly record = input.required<InvoiceRecord>();
  readonly closed = output<void>();

  private readonly sheets = inject(InvoiceSheets);
  private readonly printer = inject(Printer);
  private readonly toasts = inject(Toasts);

  protected readonly url = signal('');
  protected readonly loading = signal(true);
  protected readonly copied = signal(false);
  protected readonly status = signal<{ text: string; type: string }>({ text: '', type: '' });
  private blob: Blob | null = null;
  private gone = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.gone = true;
      if (this.url()) URL.revokeObjectURL(this.url());
    });
  }

  protected word(): string {
    const record = this.record();
    return record.status === 'quotation' || record.snapshot['docType'] === 'quotation' ? 'quotation' : 'invoice';
  }

  async ngOnInit(): Promise<void> {
    const record = this.record();
    const paper = paperOf(record.snapshot);
    try {
      const sheets = await this.sheets.build(record.snapshot, { status: record.status, smallPaper: paper === 'a5' || paper === 'a4half' });
      const blob = await this.printer.draw(sheets, paper, sheetPicture);
      if (this.gone) return;
      this.blob = blob;
      this.url.set(URL.createObjectURL(blob));
    } catch (error) {
      console.error('Could not make the invoice picture.', error);
      this.status.set({ text: (error as Error).message || 'Could not make the picture of this invoice.', type: 'is-error' });
    } finally {
      this.loading.set(false);
    }
  }

  protected async copy(): Promise<void> {
    if (!this.blob) return;
    try {
      if (!navigator.clipboard || typeof ClipboardItem === 'undefined') throw new Error('This browser cannot copy pictures.');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': this.blob })]);
      this.copied.set(true);
      this.status.set({ text: 'Picture copied. Open the WhatsApp chat (or any app) and press Ctrl+V to paste it.', type: 'is-success' });
      this.toasts.show('Invoice picture copied. Paste it into the chat with Ctrl+V.', 'success');
    } catch (error) {
      console.warn('Could not copy the picture.', error);
      this.copied.set(false);
      this.status.set({ text: 'The browser did not allow copying. Right-click the picture above and choose "Copy image", or save it and attach it.', type: 'is-error' });
    }
  }
}
