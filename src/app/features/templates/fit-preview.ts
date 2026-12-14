import { Directive, DestroyRef, ElementRef, afterNextRender, inject } from '@angular/core';

/** The width the invoice is laid out at before it is scaled down for a preview. */
const PAGE_WIDTH = 780;

/** Scales the invoice inside a preview box so that it exactly fits the box's width. */
@Directive({ selector: '[appFitPreview]' })
export class FitPreview {
  constructor() {
    const box = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const inner = box.firstElementChild as HTMLElement | null;
      if (!inner || typeof ResizeObserver === 'undefined') return;
      const fit = () => {
        if (!box.clientWidth) return;
        const scale = box.clientWidth / PAGE_WIDTH;
        inner.style.setProperty('--tpl-scale', String(scale));
        box.style.setProperty('--tpl-height', `${inner.offsetHeight * scale}px`);
      };
      // the sheet grows as its words and pictures arrive, and the box changes with the window
      const watch = new ResizeObserver(fit);
      watch.observe(box);
      watch.observe(inner);
      destroy.onDestroy(() => watch.disconnect());
    });
  }
}
