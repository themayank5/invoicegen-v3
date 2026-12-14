/**
 * The statement page. Inline styles, so the same HTML is shown on screen and turned into the PDF.
 * Every value from the data is escaped with escapeHtml.
 */
import { amount, escapeHtml as esc, isoDate, rupees, shortDate as dt } from './format';
import { Entry, Statement } from './ledger';
import { Customer } from './customers';
import { Seller } from './profiles';

const MODE_LABELS: Record<string, string> = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer', cheque: 'Cheque', card: 'Card', other: 'Other', credit: 'Customer credit' };
const modeLabel = (mode: string) => MODE_LABELS[mode] ?? 'Other';

export const periodText = (st: Statement): string =>
  st.from ? `${dt(st.from)} to ${dt(st.shownTo)}` : st.firstDate ? `${dt(st.firstDate)} to ${dt(st.shownTo)}` : `Up to ${dt(st.shownTo)}`;

export function statementHtml(st: Statement, customer: Customer, seller: Seller | null, logo: string, today = isoDate()): string {
  const cell = 'padding:6px 8px;border-bottom:1px solid #e2e8f0;font-size:11.5px;vertical-align:top';
  const num = `${cell};text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums`;
  const head = 'padding:7px 8px;background:#1e293b;color:#fff;font-size:11px;font-weight:700;text-align:left;text-transform:uppercase;letter-spacing:.03em';
  const headR = `${head};text-align:right`;
  const box = (label: string, value: number, color = '#0f172a', bg = '#f8fafc', border = '#e2e8f0', pad = '0 4px') =>
    `<td style="width:25%;padding:${pad}"><div style="border:1px solid ${border};background:${bg};border-radius:6px;padding:8px 10px"><div style="font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.03em">${label}</div><div style="font-size:15px;font-weight:700;color:${color};white-space:nowrap">₹${amount(value)}</div></div></td>`;
  const sub = (text: string) => `<div style="font-size:10.5px;color:#64748b">${text}</div>`;

  const particulars = (e: Entry): string => {
    const against = `Against invoice ${esc(e.against || '')}${e.reason ? ` · ${esc(e.reason)}` : ''}`;
    if (e.kind === 'invoice') {
      const tag = e.overdue?.overdue ? ` <span style="display:inline-block;padding:0 6px;border-radius:9px;background:#fee2e2;color:#b91c1c;font-size:10px;font-weight:700">Overdue · ${e.overdue.days} day${e.overdue.days === 1 ? '' : 's'}</span>` : '';
      return `<b>Invoice ${esc(e.invoiceNo)}</b>${tag}${e.due ? sub(`Due date ${esc(dt(e.due))}`) : ''}`;
    }
    if (e.kind === 'debitnote') return `<b>Debit note ${esc(e.invoiceNo)}</b>${sub(against)}`;
    if (e.kind === 'creditnote') return `<b>Credit note ${esc(e.invoiceNo)}</b>${sub(against)}`;
    if (e.kind === 'info') return `<span style="color:#64748b">Customer credit of ₹${amount(e.amount!)} used</span>${sub(`Against invoice ${esc(e.invoiceNo)} (no new money)`)}`;
    const how = [e.mode ? modeLabel(e.mode) : '', e.reference ? `Ref. ${esc(e.reference)}` : ''].filter(Boolean).join(' · ');
    if (e.kind === 'refund') return `Refund paid${how ? ` · ${how}` : ''}${sub(`For credit note ${esc(e.invoiceNo)}`)}`;
    return `Payment received${how ? ` · ${how}` : ''}${sub(`Against invoice ${esc(e.invoiceNo)}${e.note && !how ? ` · ${esc(e.note)}` : ''}`)}`;
  };

  const rows = [
    st.from ? `<tr><td style="${cell}">${esc(dt(st.from))}</td><td style="${cell}"><b>Opening balance</b></td><td style="${num}"></td><td style="${num}"></td><td style="${num};font-weight:700">${amount(st.opening)}</td></tr>` : '',
    ...st.rows.map((e) => `<tr><td style="${cell};white-space:nowrap">${esc(dt(e.date))}</td><td style="${cell}">${particulars(e)}</td><td style="${num}">${e.debit ? amount(e.debit) : ''}</td><td style="${num};color:#15803d">${e.credit ? amount(e.credit) : ''}</td><td style="${num};font-weight:600">${amount(e.balance)}</td></tr>`),
  ].join('');
  const empty = !st.rows.length ? `<tr><td colspan="5" style="${cell};text-align:center;color:#64748b;padding:16px">No invoices or payments in this period.</td></tr>` : '';

  const gstinShown = seller?.gstin && (seller.taxMode === 'none' || seller.taxMode === 'composition' || seller.taxMode === 'gst');
  const sellerLines = [
    seller?.addr ? esc(seller.addr).replace(/\n/g, '<br>') : '',
    gstinShown ? `GSTIN: ${esc(seller!.gstin)}` : '',
    [seller?.mobile ? `Phone: ${esc(seller.mobile)}` : '', seller?.email ? esc(seller.email) : ''].filter(Boolean).join(' · '),
  ].filter(Boolean).join('<br>');
  const customerLines = [
    customer.billing ? esc(customer.billing).replace(/\n/g, '<br>') : '',
    customer.gstin ? `GSTIN: ${esc(customer.gstin)}` : '',
    customer.phone ? `Phone: ${esc(customer.phone)}` : '',
  ].filter(Boolean).join('<br>');
  const dueColor = st.closing > 0 ? '#b91c1c' : '#15803d';

  return `<div class="statement-doc" style="font-family:Inter,Arial,Helvetica,sans-serif;color:#0f172a;background:#fff;width:100%;box-sizing:border-box;padding:4px 6px">
    <table style="width:100%;border-collapse:collapse"><tr>
      <td style="vertical-align:top">${logo ? `<img src="${esc(logo)}" alt="" style="max-height:48px;max-width:140px;margin-bottom:6px;display:block">` : ''}<div style="font-size:17px;font-weight:800">${esc(seller?.name || 'Your business')}</div><div style="font-size:11px;color:#475569;line-height:1.5">${sellerLines}</div></td>
      <td style="vertical-align:top;text-align:right;padding-right:4px;width:45%"><div style="font-size:18px;font-weight:800;color:#1e293b;white-space:nowrap">STATEMENT OF ACCOUNT</div><div style="font-size:11.5px;color:#475569;margin-top:2px">${esc(periodText(st))}</div><div style="font-size:11px;color:#64748b">Created on ${esc(dt(today))}</div></td>
    </tr></table>
    <div style="margin:12px 0;padding:9px 12px;border:1px solid #e2e8f0;border-radius:6px"><div style="font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.03em">Statement for</div><div style="font-size:14px;font-weight:700">${esc(customer.name)}</div><div style="font-size:11px;color:#475569;line-height:1.5">${customerLines}</div></div>
    <table style="width:100%;margin:0 0 12px;border-collapse:collapse;table-layout:fixed"><tr>
      ${box('Opening balance', st.opening, undefined, undefined, undefined, '0 6px 0 0')}${box('Invoiced', st.invoiced)}${box('Received', st.received, '#15803d')}${st.hasCredits ? box('Credit notes', st.credits, '#7c3aed') : ''}${box('Balance due', st.closing, dueColor, st.closing > 0 ? '#fef2f2' : '#f0fdf4', st.closing > 0 ? '#fca5a5' : '#bbf7d0', '0 0 0 6px')}
    </tr></table>
    <table style="width:100%;border-collapse:collapse">
      <thead><tr><th style="${head};width:13%">Date</th><th style="${head}">Particulars</th><th style="${headR};width:15%">Debit (₹)</th><th style="${headR};width:15%">Credit (₹)</th><th style="${headR};width:16%">Balance (₹)</th></tr></thead>
      <tbody>${rows}${empty}</tbody>
      <tfoot><tr><td style="${cell};background:#f1f5f9"></td><td style="${cell};background:#f1f5f9;font-weight:700">Closing balance</td><td style="${num};background:#f1f5f9;font-weight:700">${amount(st.totalDebit)}</td><td style="${num};background:#f1f5f9;font-weight:700;color:#15803d">${amount(st.totalCredit)}</td><td style="${num};background:#f1f5f9;font-weight:800;color:${dueColor}">${amount(st.closing)}</td></tr></tfoot>
    </table>
    <div style="margin-top:10px;font-size:10.5px;color:#64748b">Debit: invoices billed${st.hasCredits ? ' and refunds paid' : ''}. Credit: payments received${st.hasCredits ? ' and credit notes' : ''}. A positive balance is the amount still to be paid.${st.overdue ? ` ${st.overdue} invoice${st.overdue === 1 ? ' is' : 's are'} past the due date.` : ''}</div>
    <div style="margin-top:4px;font-size:10px;color:#94a3b8">This is a computer-generated statement.</div>
  </div>`;
}

export const statementFileName = (customerName: string, today = isoDate()): string =>
  `Statement-${String(customerName || 'customer').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '')}-${today}.pdf`;

export function statementShareText(st: Statement, customer: Customer, seller: Seller | null): string {
  return [
    `*Statement of account: ${customer.name}*`,
    periodText(st),
    `Invoiced: Rs. ${amount(st.invoiced)}`,
    `Received: Rs. ${amount(st.received)}`,
    st.hasCredits ? `Credit notes: Rs. ${amount(st.credits)}` : '',
    `*Balance due: Rs. ${amount(st.closing)}*`,
    '',
    seller?.name ? `From: ${seller.name}${seller.mobile ? ` (${seller.mobile})` : ''}` : '',
  ].filter((line, i, all) => line || (i && all[i - 1] !== '')).join('\n');
}

export const statementSummary = (st: Statement): string =>
  st.owedNow > 0 ? `Owes ${rupees(st.owedNow)} today${st.overdue ? ` · ${st.overdue} overdue` : ''}`
    : st.hasAny ? 'Nothing owed today. All invoices are paid.' : 'No saved invoices for this customer yet.';
