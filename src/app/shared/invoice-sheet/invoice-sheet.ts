import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import qrcode from 'qrcode-generator';
import { SheetModel } from '../../domain/invoice-sheet';
import { SheetEditor } from './sheet-editor';

/** One invoice sheet. It sits on the <section> itself so that the styles of the original app apply unchanged. */
@Component({
  selector: 'section[appSheet]',
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './invoice-sheet.html',
  host: {
    '[class]': 'classes()',
    '[attr.style]': 'receipt() ? null : model().style',
    '(document:click)': 'editor()?.outside($any($event.target))',
    '(document:keydown.escape)': 'editor()?.escape()',
  },
})
export class InvoiceSheet {
  readonly model = input.required<SheetModel>({ alias: 'appSheet' });
  /** Set for thermal paper: a compact receipt instead of the full sheet. */
  readonly receipt = input<'' | '58' | '80'>('');
  /** Given while the invoice is being made or a draft edited: the sheet then has its controls. */
  readonly editor = input<SheetEditor | null>(null);

  protected readonly classes = computed(() => {
    if (this.receipt()) return `sheet receipt receipt-${this.receipt()}`;
    const open = this.editor()?.mobileOpen();
    return [this.model().classes, ...['meta', 'ship', 'tax', 'bottom', 'wm'].filter((k) => open?.has(k)).map((k) => 'mo-' + k)].join(' ');
  });

  /** How many of the bank, UPI and signature cards the template shows. */
  protected readonly cards = computed(() => {
    const { bank, qr, signature } = this.model().show;
    return [bank, qr, signature].filter(Boolean).length;
  });

  protected readonly qr = computed(() => {
    const link = this.model().upi;
    if (!link) return null;
    const code = qrcode(0, 'M');
    code.addData(link);
    code.make();
    return { src: code.createDataURL(3, 0), size: code.getModuleCount() * 3 };
  });
}
