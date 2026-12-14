/**
 * Getting invoice sheets ready for paper: the page size, and the table rows tidied the same way
 * as the original app (applyPaperOutput() and preparePrintRows() in app.js).
 */
import { PAPERS } from '../../domain/invoice-style';

const bodyClasses = () => Object.keys(PAPERS).map((name) => `paper-${name}`);

export interface PaperOutput { key: string; width: number; height: number }

/** Page size for printing / PDF. A receipt page is as tall as the receipt, so it is measured after drawing. */
export function applyPaper(key: string, holder: HTMLElement): PaperOutput {
  const paper = PAPERS[key];
  document.body.classList.remove(...bodyClasses());
  document.body.classList.add(`paper-${key}`);
  let style = document.getElementById('paperPageStyle');
  if (!style) {
    style = document.createElement('style');
    style.id = 'paperPageStyle';
    document.head.appendChild(style);
  }
  let height = paper.h ?? 0;
  if (paper.receipt) {
    const tallest = Math.max(0, ...[...holder.querySelectorAll('.sheet')].map((sheet) => sheet.getBoundingClientRect().height));
    height = Math.max(60, Math.ceil((tallest * 25.4) / 96) + 4);
    style.textContent = `@page { size: ${paper.w}mm ${height}mm; margin: 0; }`;
  } else {
    style.textContent = key === 'a4' ? '' : `@page { size: ${paper.w}mm ${paper.h}mm; margin: ${paper.margin}; }`;
  }
  return { key, width: paper.w, height };
}

export function clearPaper(): void {
  document.body.classList.remove(...bodyClasses());
  const style = document.getElementById('paperPageStyle');
  if (style) style.textContent = '';
}

/** Long descriptions are split over rows so a page can break between them; a short invoice fills its page. */
export function preparePrintRows(holder: HTMLElement, key: string): void {
  if (PAPERS[key].receipt) return;
  holder.querySelectorAll<HTMLElement>('.sheet').forEach((sheet) => {
    const body = sheet.querySelector('.items tbody')!;
    const printRows: Element[] = [];
    const descriptionLines = (row: Element): string[] => {
      const text = row.querySelector('.item-name-cell .print-only-text b')?.firstChild;
      if (!text || text.nodeType !== Node.TEXT_NODE || !text.textContent) return [];
      const range = document.createRange();
      const lines: string[] = [];
      let line = '';
      let top: number | null = null;
      for (let offset = 0; offset < text.textContent.length; offset++) {
        range.setStart(text, offset);
        range.setEnd(text, offset + 1);
        const rect = range.getBoundingClientRect();
        if (top !== null && Math.abs(rect.top - top) > 1) {
          lines.push(line.trim());
          line = '';
        }
        top = rect.top;
        line += text.textContent[offset];
      }
      if (line.trim()) lines.push(line.trim());
      return lines.filter(Boolean);
    };

    body.querySelectorAll<HTMLTableRowElement>(':scope > tr').forEach((source) => {
      const lines = descriptionLines(source);
      if (lines.length < 2) {
        printRows.push(source);
        return;
      }
      lines.forEach((line, index) => {
        const row = source.cloneNode(true) as HTMLTableRowElement;
        const description = row.querySelector('.item-name-cell .print-only-text b');
        if (description) description.textContent = line;
        if (index > 0) {
          row.classList.add('item-description-continuation');
          [...row.cells].forEach((cell, cellIndex) => {
            if (cellIndex !== 1) cell.textContent = '';
          });
        }
        if (index < lines.length - 1) row.classList.add('item-description-fragment');
        printRows.push(row);
      });
    });
    body.replaceChildren(...printRows);
  });

  const printable = ((PAPERS[key].printable || 277) * 96) / 25.4;
  holder.querySelectorAll<HTMLElement>('.sheet').forEach((sheet) => {
    const fits = sheet.getBoundingClientRect().height <= printable * 0.9;
    sheet.classList.toggle('invoice-single-page', fits);
    if (!fits) return;
    const body = sheet.querySelector('.items tbody')!;
    const last = body.querySelector<HTMLTableRowElement>(':scope > tr:last-child');
    if (!last) return;
    const filler = last.cloneNode(true) as HTMLTableRowElement;
    filler.className = 'print-body-filler';
    [...filler.cells].forEach((cell) => cell.replaceChildren());
    filler.style.height = '100%';
    body.appendChild(filler);
  });
}
