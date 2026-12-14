/** The invoice as one PNG picture (the whole invoice, even when it is long). */
export async function sheetPicture(pages: HTMLElement): Promise<Blob> {
  const { default: html2pdf } = await import('html2pdf.js');
  const draw = async (skipFiles: boolean): Promise<Blob> => {
    const canvas: HTMLCanvasElement = await html2pdf().set({
      margin: 0,
      html2canvas: {
        scale: 2, useCORS: true, backgroundColor: '#ffffff',
        // a picture read from another place locks the canvas; stored pictures (data:) never do
        ignoreElements: skipFiles ? (element: Element) => element.tagName === 'IMG' && !/^(data|blob):/i.test(element.getAttribute('src') || '') : undefined,
      },
    }).from(pages).toCanvas().get('canvas');
    return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not make the picture.'))), 'image/png'));
  };
  try {
    return await draw(false);
  } catch (error) {
    if ((error as Error)?.name !== 'SecurityError' && !/tainted/i.test((error as Error)?.message || '')) throw error;
    return draw(true);
  }
}
