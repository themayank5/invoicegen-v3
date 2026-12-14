export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const downloadCsv = (text: string, filename: string): void =>
  downloadBlob(new Blob([text], { type: 'text/csv;charset=utf-8' }), filename);

/** A WhatsApp number with the country code, or '' when the phone cannot be one. */
export function whatsappNumber(phone: string): string {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = '91' + digits;
  return digits.length >= 11 ? digits : '';
}
