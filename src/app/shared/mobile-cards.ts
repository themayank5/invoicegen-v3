import { DestroyRef, Directive, ElementRef, afterEveryRender, inject } from '@angular/core';

/** On narrow screens the table turns into stacked cards, each cell labelled with its column heading. */
@Directive({ selector: 'table[appMobileCards]', host: { class: 'mobile-cards' } })
export class MobileCards {
  constructor() {
    const table = inject<ElementRef<HTMLTableElement>>(ElementRef).nativeElement;
    const label = () => {
      const labels = [...table.querySelectorAll('thead tr:last-child > *')]
        .map((th) => (th.textContent ?? '').replace(/[⇅↕⇵▲▼↑↓]/g, '').replace(/\s+/g, ' ').trim());
      for (const row of table.querySelectorAll('tbody tr, tfoot tr')) {
        [...row.children].forEach((cell, index) => {
          if ((cell as HTMLTableCellElement).colSpan > 1) return;
          const text = labels[index] ?? '';
          if (cell.getAttribute('data-label') !== text) cell.setAttribute('data-label', text);
        });
      }
    };
    afterEveryRender(label);
    // the headings are also rewritten from outside Angular, when the screen is translated
    const observer = new MutationObserver(label);
    observer.observe(table, { childList: true, subtree: true, characterData: true });
    inject(DestroyRef).onDestroy(() => observer.disconnect());
  }
}
