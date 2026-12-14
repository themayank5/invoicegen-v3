/**
 * The documents sent to a supplier: challan summary, statement of account and debit note. Inline styles, so the same
 * HTML is shown on screen and turned into the PDF. Every value from the data is escaped with escapeHtml.
 */
import { amount, escapeHtml as esc, isoDate, rupees, shortDate as dt } from './format';
import { payModeLabel } from './payments';
import { Books, billSupplies, laterRefunds, lineValue, mergeLines, qtyText, sumPaid, supplyBill } from './purchase-figures';
import { Line, Supplier } from './purchases';
import { Seller } from './profiles';
import { money2 } from './values';

export interface SupplierDoc {
  title: string;
  intro: string;
  /** The period can be chosen (statement of account). */
  period: boolean;
  html: string;
  fileName: string;
  shareText: string;
  phone: string;
}

export interface From { seller: Seller | null; logo: string; today?: string }

const cell = 'padding:6px 8px;border-bottom:1px solid #e2e8f0;font-size:11.5px;vertical-align:top';
const num = `${cell};text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums`;
const head = 'padding:7px 8px;background:#1e293b;color:#fff;font-size:11px;font-weight:700;text-align:left;text-transform:uppercase;letter-spacing:.03em';
const headR = `${head};text-align:right`;
const sub = (text: string) => `<div style="font-size:10.5px;color:#64748b">${text}</div>`;
const small = 'font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.03em';

const box = (label: string, value: number, color = '#0f172a', bg = '#f8fafc', border = '#e2e8f0') =>
  `<td style="padding:0 4px"><div style="border:1px solid ${border};background:${bg};border-radius:6px;padding:8px 10px"><div style="${small}">${label}</div><div style="font-size:15px;font-weight:700;color:${color};white-space:nowrap">₹${amount(value)}</div></div></td>`;

const fileFor = (kind: string, supplier: Supplier, today: string) =>
  `${kind}-${String(supplier.name || 'supplier').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '')}-${today}.pdf`;

/** No blank line at the start, and never two together. */
const shareLines = (lines: string[]) => lines.filter((l, i, all) => l || (i && all[i - 1] !== '')).join('\n');

/** Your business on the left, the title on the right, then who it is for. */
function page(title: string, subtitle: string, supplier: Supplier, body: string, { seller, logo, today = isoDate() }: From): string {
  const gstinShown = seller?.gstin && seller.taxMode !== 'own';
  const sellerLines = [
    seller?.addr ? esc(seller.addr).replace(/\n/g, '<br>') : '',
    gstinShown ? `GSTIN: ${esc(seller.gstin)}` : '',
    [seller?.mobile ? `Phone: ${esc(seller.mobile)}` : '', seller?.email ? esc(seller.email) : ''].filter(Boolean).join(' · '),
  ].filter(Boolean).join('<br>');
  const supplierLines = [
    supplier.address ? esc(supplier.address).replace(/\n/g, '<br>') : '',
    supplier.gstin ? `GSTIN: ${esc(supplier.gstin)}` : '',
    supplier.phone ? `Phone: ${esc(supplier.phone)}` : '',
  ].filter(Boolean).join('<br>');
  return `<div class="statement-doc" style="font-family:Inter,Arial,Helvetica,sans-serif;color:#0f172a;background:#fff;width:100%;box-sizing:border-box;padding:4px 6px">
    <table style="width:100%;border-collapse:collapse"><tr>
      <td style="vertical-align:top">${logo ? `<img src="${esc(logo)}" alt="" style="max-height:48px;max-width:140px;margin-bottom:6px;display:block">` : ''}<div style="font-size:17px;font-weight:800">${esc(seller?.name || 'Your business')}</div><div style="font-size:11px;color:#475569;line-height:1.5">${sellerLines}</div></td>
      <td style="vertical-align:top;text-align:right;padding-right:4px;width:45%"><div style="font-size:18px;font-weight:800;color:#1e293b;white-space:nowrap">${title}</div><div style="font-size:11.5px;color:#475569;margin-top:2px">${esc(subtitle)}</div><div style="font-size:11px;color:#64748b">Created on ${esc(dt(today))}</div></td>
    </tr></table>
    <div style="margin:12px 0;padding:9px 12px;border:1px solid #e2e8f0;border-radius:6px"><div style="${small}">To (supplier)</div><div style="font-size:14px;font-weight:700">${esc(supplier.name)}</div><div style="font-size:11px;color:#475569;line-height:1.5">${supplierLines}</div></div>
    ${body}
    <div style="margin-top:4px;font-size:10px;color:#94a3b8">This is a computer-generated document.</div>
  </div>`;
}

const itemRows = (lines: readonly Line[]) => lines.map((l) =>
  `<tr><td style="${cell}">${esc(l.name)}${l.hsn ? sub(`HSN ${esc(l.hsn)}`) : ''}</td><td style="${num}">${qtyText(Number(l.qty))} ${esc(l.unit || 'Nos')}</td><td style="${num}">${amount(l.rate)}</td><td style="${num}">${Number(l.gst) || 0}%</td><td style="${num}">${amount(lineValue(l))}</td></tr>`).join('');

const itemHead = (first: string) =>
  `<thead><tr><th style="${head}">${first}</th><th style="${headR};width:15%">Qty</th><th style="${headR};width:16%">Rate (₹)</th><th style="${headR};width:9%">GST</th><th style="${headR};width:17%">Amount (₹)</th></tr></thead>`;

const taxRows = (t: { cgst: number; sgst: number; igst: number }) =>
  t.igst
    ? `<tr><td style="${cell}">IGST</td><td style="${num}">${amount(t.igst)}</td></tr>`
    : `<tr><td style="${cell}">CGST</td><td style="${num}">${amount(t.cgst)}</td></tr><tr><td style="${cell}">SGST</td><td style="${num}">${amount(t.sgst)}</td></tr>`;

/* ---------- 1. challan summary: the chosen challans with their items, then the items added up ---------- */

export function challanSummaryDoc(books: Books, supplierId: string, ids: readonly string[], from: From): SupplierDoc | null {
  const today = from.today ?? isoDate();
  const supplier = books.suppliers.find((s) => s.id === supplierId);
  const list = ids.map((id) => books.supplies.find((s) => s.id === id)).filter((s) => !!s)
    .filter((s) => !supplyBill(s, books.purchases))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!supplier || !list.length) return null;
  const sum = (key: 'taxable' | 'cgst' | 'sgst' | 'igst' | 'total') => money2(list.reduce((a, s) => a + (Number(s[key]) || 0), 0));
  const taxable = sum('taxable'), cgst = sum('cgst'), sgst = sum('sgst'), igst = sum('igst'), total = sum('total');
  const advance = money2(list.reduce((a, s) => a + sumPaid(s.payments), 0));
  const period = list.length === 1 ? dt(list[0].date) : `${dt(list[0].date)} to ${dt(list[list.length - 1].date)}`;
  const challans = list.map((s) => `<div style="margin:0 0 12px;break-inside:avoid;page-break-inside:avoid">
      <div style="display:flex;justify-content:space-between;align-items:baseline;padding:6px 2px;border-bottom:2px solid #1e293b"><b style="font-size:12.5px">Challan ${esc(s.challanNo)}</b><span style="font-size:11.5px;color:#475569">${esc(dt(s.date))} · ${s.lines.length} item${s.lines.length === 1 ? '' : 's'}</span></div>
      <table style="width:100%;border-collapse:collapse">${itemHead('Item')}<tbody>${itemRows(s.lines)}</tbody>
        <tfoot><tr><td colspan="4" style="${num};background:#f8fafc">Taxable ₹${amount(s.taxable)} + GST ₹${amount(s.cgst + s.sgst + s.igst)}${sumPaid(s.payments) ? ` · advance paid ₹${amount(sumPaid(s.payments))}` : ''}</td><td style="${num};background:#f8fafc;font-weight:700">${amount(s.total)}</td></tr></tfoot></table>
    </div>`).join('');
  const body = `
    <div style="font-size:12px;color:#334155;margin:0 0 12px">We received these ${list.length} deliver${list.length === 1 ? 'y' : 'ies'} from you. Please check them and make the bill for these challans.</div>
    ${challans}
    <div style="margin:16px 0 6px;font-size:12.5px;font-weight:700">All challans together</div>
    <table style="width:100%;border-collapse:collapse;break-inside:avoid;page-break-inside:avoid">${itemHead('Item')}<tbody>${itemRows(mergeLines(list.flatMap((s) => s.lines)))}</tbody></table>
    <table style="width:55%;margin:10px 0 0 auto;border-collapse:collapse;break-inside:avoid;page-break-inside:avoid">
      <tr><td style="${cell}">Taxable value</td><td style="${num}">${amount(taxable)}</td></tr>${taxRows({ cgst, sgst, igst })}
      <tr><td style="${cell};font-weight:800;background:#f1f5f9">Total of ${list.length} challan${list.length === 1 ? '' : 's'}</td><td style="${num};font-weight:800;background:#f1f5f9">₹${amount(total)}</td></tr>
      ${advance ? `<tr><td style="${cell};color:#15803d">Paid in advance</td><td style="${num};color:#15803d">− ${amount(advance)}</td></tr><tr><td style="${cell};font-weight:700">Still to pay</td><td style="${num};font-weight:700">₹${amount(money2(total - advance))}</td></tr>` : ''}
    </table>`;
  return {
    title: `Challan summary: ${supplier.name}`,
    intro: `${list.length} challan${list.length === 1 ? '' : 's'} · ${period} · ${rupees(total)}. Send it to the supplier to check before they make the bill.`,
    period: false,
    html: page('CHALLAN SUMMARY', period, supplier, body, from),
    fileName: fileFor('Challan-summary', supplier, today),
    shareText: shareLines([
      `*Challan summary: ${from.seller?.name || ''}*`.replace(': *', '*'), period,
      ...list.map((s) => `Challan ${s.challanNo} (${dt(s.date)}): Rs. ${amount(s.total)}`),
      `*Total: Rs. ${amount(total)}*`, advance ? `Paid in advance: Rs. ${amount(advance)}` : '', '', 'Please check and send the bill for these challans.',
    ]),
    phone: supplier.phone,
  };
}

/* ---------- 2. statement of account: bills, challans not billed yet and payments, with the balance you owe ---------- */

export interface SupplierEntry {
  kind: 'bill' | 'challan' | 'payment' | 'return' | 'refund';
  date: string;
  no: string;
  billed: number;
  paid: number;
  sub: string;
  mode?: string;
  reference?: string;
  adjusted?: boolean;
}

export function supplierLedger(books: Books, supplierId: string): SupplierEntry[] {
  const entries: SupplierEntry[] = [];
  for (const b of books.purchases.filter((x) => x.supplierId === supplierId)) {
    const covered = billSupplies(b, books.supplies);
    entries.push({
      kind: 'bill', date: b.billDate, no: b.billNo, billed: money2(b.total), paid: 0,
      sub: covered.length ? `For challan${covered.length === 1 ? '' : 's'} ${covered.map((s) => s.challanNo).join(', ')}` : b.dueDate ? `Due date ${dt(b.dueDate)}` : '',
    });
    for (const x of b.payments) {
      entries.push({ kind: 'payment', date: x.date, no: b.billNo, billed: 0, paid: money2(x.amount), mode: x.mode, reference: x.reference, sub: x.debitNote ? `Adjusted from debit note ${x.reference} on bill ${b.billNo}` : `Against bill ${b.billNo}` });
    }
    for (const r of b.returns) {
      entries.push({ kind: 'return', date: r.date, no: r.no, billed: 0, paid: money2(r.total), sub: `Goods returned against bill ${b.billNo}${r.reason ? ` · ${r.reason}` : ''}` });
      if (r.refund?.amount) entries.push({ kind: 'refund', date: r.refund.date, no: r.no, billed: money2(r.refund.amount), paid: 0, mode: r.refund.mode, reference: r.refund.reference, sub: `For debit note ${r.no}` });
      for (const x of laterRefunds(r)) entries.push({ kind: 'refund', date: x.date, no: r.no, billed: money2(x.amount), paid: 0, mode: x.mode, reference: x.reference, sub: `For debit note ${r.no}` });
      if (r.adjust?.amount) {
        const target = books.purchases.find((x) => x.id === r.adjust!.billId)?.billNo || '';
        entries.push({ kind: 'refund', date: r.date, no: r.no, billed: money2(r.adjust.amount), paid: 0, sub: `Debit note ${r.no}: moved to bill ${target}`, adjusted: true });
      }
    }
  }
  for (const s of books.supplies.filter((x) => x.supplierId === supplierId)) {
    const bill = supplyBill(s, books.purchases);
    if (!bill) entries.push({ kind: 'challan', date: s.date, no: s.challanNo, billed: money2(s.total), paid: 0, sub: 'Not billed yet' });
    for (const x of s.payments) {
      entries.push({ kind: 'payment', date: x.date, no: s.challanNo, billed: 0, paid: money2(x.amount), mode: x.mode, reference: x.reference, sub: `Advance on challan ${s.challanNo}${bill ? ` (now in bill ${bill.billNo})` : ''}` });
    }
  }
  const order = { bill: 0, challan: 1, payment: 2, return: 3, refund: 4 };
  return entries.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind]);
}

export function supplierStatementDoc(books: Books, supplierId: string, bounds: readonly [string, string], from: From): SupplierDoc | null {
  const supplier = books.suppliers.find((s) => s.id === supplierId);
  if (!supplier) return null;
  const today = from.today ?? isoDate();
  const [start, end] = bounds;
  const all = supplierLedger(books, supplierId);
  const net = (list: readonly SupplierEntry[]) => money2(list.reduce((a, e) => a + e.billed - e.paid, 0));
  const inPeriod = all.filter((e) => (!start || e.date >= start) && (!end || e.date <= end));
  const opening = net(all.filter((e) => start && e.date < start));
  let balance = opening;
  const rows = inPeriod.map((e) => ({ ...e, balance: (balance = money2(balance + e.billed - e.paid)) }));
  const billed = money2(inPeriod.reduce((a, e) => a + e.billed, 0));
  const paid = money2(inPeriod.reduce((a, e) => a + e.paid, 0));
  const shownTo = !end || end > today ? today : end;
  const period = start ? `${dt(start)} to ${dt(shownTo)}` : all[0] ? `${dt(all[0].date)} to ${dt(shownTo)}` : `Up to ${dt(shownTo)}`;
  const owedNow = net(all);
  const how = (e: SupplierEntry) => [e.mode ? payModeLabel(e.mode) : '', e.reference ? `Ref. ${esc(e.reference)}` : ''].filter(Boolean);
  const particulars = (e: SupplierEntry): string => {
    if (e.kind === 'bill') return `<b>Bill ${esc(e.no)}</b>${e.sub ? sub(esc(e.sub)) : ''}`;
    if (e.kind === 'return') return `<b>Debit note ${esc(e.no)}</b>${sub(esc(e.sub))}`;
    if (e.kind === 'refund') return `${e.adjusted ? 'Credit moved to another bill' : `Refund received from the supplier${how(e).map((x) => ` · ${x}`).join('')}`}${sub(esc(e.sub))}`;
    if (e.kind === 'challan') return `<b>Challan ${esc(e.no)}</b> <span style="display:inline-block;padding:0 6px;border-radius:9px;background:#fef3c7;color:#92400e;font-size:10px;font-weight:700">Not billed yet</span>`;
    const way = how(e).join(' · ');
    return `Payment made${way ? ` · ${way}` : ''}${sub(esc(e.sub))}`;
  };
  const dueColor = balance > 0 ? '#b91c1c' : '#15803d';
  const body = `
    <table style="width:100%;margin:0 0 12px;border-collapse:collapse;table-layout:fixed"><tr>
      ${box('Opening balance', opening)}${box('Billed', billed)}${box('Paid', paid, '#15803d')}${box('Balance you owe', balance, dueColor, balance > 0 ? '#fef2f2' : '#f0fdf4', balance > 0 ? '#fca5a5' : '#bbf7d0')}
    </tr></table>
    <table style="width:100%;border-collapse:collapse">
      <thead><tr><th style="${head};width:13%">Date</th><th style="${head}">Particulars</th><th style="${headR};width:15%">Billed (₹)</th><th style="${headR};width:15%">Paid / returned (₹)</th><th style="${headR};width:16%">Balance (₹)</th></tr></thead>
      <tbody>
        ${start ? `<tr><td style="${cell}">${esc(dt(start))}</td><td style="${cell}"><b>Opening balance</b></td><td style="${num}"></td><td style="${num}"></td><td style="${num};font-weight:700">${amount(opening)}</td></tr>` : ''}
        ${rows.map((e) => `<tr><td style="${cell};white-space:nowrap">${esc(dt(e.date))}</td><td style="${cell}">${particulars(e)}</td><td style="${num}">${e.billed ? amount(e.billed) : ''}</td><td style="${num};color:#15803d">${e.paid ? amount(e.paid) : ''}</td><td style="${num};font-weight:600">${amount(e.balance)}</td></tr>`).join('')}
        ${rows.length ? '' : `<tr><td colspan="5" style="${cell};text-align:center;color:#64748b;padding:16px">No bills, challans or payments in this period.</td></tr>`}
      </tbody>
      <tfoot><tr><td style="${cell};background:#f1f5f9"></td><td style="${cell};background:#f1f5f9;font-weight:700">Closing balance</td><td style="${num};background:#f1f5f9;font-weight:700">${amount(billed)}</td><td style="${num};background:#f1f5f9;font-weight:700;color:#15803d">${amount(paid)}</td><td style="${num};background:#f1f5f9;font-weight:800;color:${dueColor}">${amount(balance)}</td></tr></tfoot>
    </table>
    <div style="margin-top:10px;font-size:10.5px;color:#64748b">Billed: your bills, and challans not billed yet. Paid / returned: payments made (including advances) and goods returned on debit notes. A positive balance is the amount still to be paid to ${esc(supplier.name)}.</div>`;
  return {
    title: `Statement: ${supplier.name}`,
    intro: owedNow > 0 ? `You owe ${rupees(owedNow)} today.` : all.length ? 'Nothing owed today. Everything is paid.' : 'No bills or challans from this supplier yet.',
    period: true,
    html: page('STATEMENT OF ACCOUNT', period, supplier, body, from),
    fileName: fileFor('Statement', supplier, today),
    shareText: shareLines([
      `*Statement of account: ${supplier.name}*`, period, `Billed: Rs. ${amount(billed)}`, `Paid: Rs. ${amount(paid)}`, `*Balance: Rs. ${amount(balance)}*`, '',
      from.seller?.name ? `From: ${from.seller.name}${from.seller.mobile ? ` (${from.seller.mobile})` : ''}` : '',
    ]),
    phone: supplier.phone,
  };
}

/* ---------- 3. debit note ---------- */

export function debitNoteDoc(books: Books, billId: string, noteId: string, from: From): SupplierDoc | null {
  const bill = books.purchases.find((b) => b.id === billId);
  const note = bill?.returns.find((r) => r.id === noteId);
  const supplier = bill && books.suppliers.find((s) => s.id === bill.supplierId);
  if (!bill || !note || !supplier) return null;
  const refunds = [...(note.refund ? [note.refund] : []), ...laterRefunds(note)];
  const settle = refunds.length
    ? refunds.map((x) => `Refund of ₹${amount(x.amount)} received on ${dt(x.date)}.`).join(' ')
    : note.adjust ? `₹${amount(note.adjust.amount)} adjusted against your bill ${esc(books.purchases.find((b) => b.id === note.adjust!.billId)?.billNo || '')}.` : '';
  const body = `
    <table style="width:100%;border-collapse:collapse;margin:0 0 12px"><tr>
      <td style="font-size:12px;color:#334155">Against your bill <b>${esc(bill.billNo)}</b> dated ${esc(dt(bill.billDate))}<br>Reason: <b>${esc(note.reason || '—')}</b>${note.note ? `<br>Note: ${esc(note.note)}` : ''}</td>
    </tr></table>
    <div style="font-size:12px;color:#334155;margin:0 0 8px">We have returned the following goods to you. Please reduce our account by this amount.</div>
    <table style="width:100%;border-collapse:collapse">${itemHead('Item returned')}<tbody>${itemRows(note.lines)}</tbody></table>
    <table style="width:55%;margin:10px 0 0 auto;border-collapse:collapse">
      <tr><td style="${cell}">Taxable value</td><td style="${num}">${amount(note.taxable)}</td></tr>${taxRows(note)}
      <tr><td style="${cell};font-weight:800;background:#f1f5f9">Debit note total</td><td style="${num};font-weight:800;background:#f1f5f9">₹${amount(note.total)}</td></tr>
    </table>
    ${settle ? `<div style="margin-top:10px;font-size:11.5px;color:#334155">${settle}</div>` : ''}
    <table style="width:100%;margin-top:36px;border-collapse:collapse"><tr><td></td><td style="width:40%;text-align:center;border-top:1px solid #94a3b8;padding-top:6px;font-size:11px;color:#475569">For ${esc(from.seller?.name || 'Your business')}<br>Authorised signatory</td></tr></table>`;
  return {
    title: `Debit note ${note.no}`,
    intro: `${supplier.name} · against bill ${bill.billNo} · ${rupees(note.total)}`,
    period: false,
    html: page('DEBIT NOTE', `${note.no} · ${dt(note.date)}`, supplier, body, from),
    fileName: `Debit-note-${note.no.replace(/[^\w-]+/g, '-')}.pdf`,
    shareText: shareLines([
      `*Debit note ${note.no}*`, `Against your bill ${bill.billNo} (${dt(bill.billDate)})`,
      `Goods returned: ${note.lines.map((l) => `${l.name} ${qtyText(Number(l.qty))} ${l.unit || ''}`.trim()).join(', ')}`,
      `Reason: ${note.reason || '-'}`, `*Total: Rs. ${amount(note.total)}*`, '', from.seller?.name ? `From: ${from.seller.name}` : '',
    ]),
    phone: supplier.phone,
  };
}
