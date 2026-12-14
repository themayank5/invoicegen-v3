/** A statement-like page shown on screen, turned into a PDF to download or share. */
import { downloadBlob, whatsappNumber } from './download';
import { Toasts } from './toasts';

const PAGE_WIDTH = 640;

/** Small screens: shrink the page to fit, like a PDF preview (it is laid out for A4 width). */
export function fitPage(paper: HTMLElement): void {
  const doc = paper.querySelector<HTMLElement>('.statement-doc');
  if (!doc) return;
  doc.style.zoom = '';
  const style = getComputedStyle(paper);
  const room = paper.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  if (room > 0 && room < PAGE_WIDTH) doc.style.zoom = String(room / PAGE_WIDTH);
}

async function pdfBlob(html: string, fileName: string): Promise<Blob> {
  const { default: html2pdf } = await import('html2pdf.js');
  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:0;top:0;width:700px;z-index:-1;opacity:0;pointer-events:none;background:#fff';
  holder.setAttribute('translate', 'no');
  holder.innerHTML = html;
  const page = holder.firstElementChild as HTMLElement;
  page.style.width = '700px'; // a little narrower than the A4 printable width, so nothing is cut on the right
  document.body.appendChild(holder);
  // kept in a variable because the library's types leave out "pagebreak", which it does support
  const options = {
    margin: [10, 10, 10, 10] as [number, number, number, number],
    filename: fileName,
    image: { type: 'jpeg' as const, quality: 0.95 },
    html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', scrollX: 0, scrollY: 0 },
    jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' as const },
    pagebreak: { mode: ['css', 'legacy'], avoid: 'tr' },
  };
  try {
    return await html2pdf().set(options).from(page).outputPdf('blob');
  } finally {
    holder.remove();
  }
}

export interface PdfPage { html: string; fileName: string; shareText: string; phone: string }

export async function sendPdf({ html, fileName, shareText, phone }: PdfPage, kind: 'download' | 'share', toasts: Toasts): Promise<void> {
  toasts.show('Creating the PDF…');
  try {
    const blob = await pdfBlob(html, fileName);
    if (kind === 'download') {
      downloadBlob(blob, fileName);
      toasts.show(`${fileName} saved to your Downloads folder.`, 'success');
      return;
    }
    const file = new File([blob], fileName, { type: 'application/pdf' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: fileName, text: shareText });
        return;
      } catch (error) {
        if ((error as Error).name === 'AbortError') return;
      }
    }
    downloadBlob(blob, fileName);
    window.open(`https://wa.me/${whatsappNumber(phone)}?text=${encodeURIComponent(shareText)}`, '_blank', 'noopener');
    toasts.show(`${fileName} was downloaded. Attach it in the WhatsApp chat (use the + / paperclip button).`, 'success');
  } catch (error) {
    console.warn('Statement PDF failed.', error);
    toasts.show('Could not create the PDF. Please try again.', 'error');
  }
}
