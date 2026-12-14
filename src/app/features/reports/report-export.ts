/** A report as a CSV, a real .xlsx or a PDF file: the same files as the original app makes. */
import { csvSafeText } from '../../domain/csv';
import { isoDate, shortDate } from '../../domain/format';
import { Cell, Kind, Table, cellText } from '../../domain/report-tables';

export const exportFileName = (table: Table, extension: string): string => `${table.file}-${isoDate()}.${extension}`;

export function csvFile(table: Table): Blob {
  const cell = (value: Cell) => `"${csvSafeText(value ?? '').replace(/"/g, '""')}"`;
  const lines = [table.cols.map((c) => cell(c.h)).join(','), ...table.rows.map((r) => r.map(cell).join(','))];
  if (table.foot) lines.push(table.foot.map(cell).join(','));
  return new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
}

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const xml = (value: unknown) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function columnName(index: number): string {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

export async function xlsxFile(table: Table): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  // styles: 0 plain, 1 bold, 2 two decimals
  const cell = (value: Cell, ref: string, kind: Kind, style: number) => {
    if (value === null || value === '') return '';
    if (typeof value === 'number' && kind !== 'text') return `<c r="${ref}" s="${kind === 'money' || kind === 'pct' ? 2 : style}"><v>${value}</v></c>`;
    return `<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
  };
  const row = (n: number, cells: string) => `<row r="${n}">${cells}</row>`;
  const rows = [row(1, table.cols.map((c, i) => cell(c.h, `${columnName(i)}1`, 'text', 1)).join(''))];
  table.rows.forEach((r, ri) => rows.push(row(ri + 2, r.map((v, i) => cell(v, `${columnName(i)}${ri + 2}`, table.cols[i].kind, 0)).join(''))));
  if (table.foot) {
    const n = table.rows.length + 2;
    rows.push(row(n, table.foot.map((v, i) => cell(v, `${columnName(i)}${n}`, table.cols[i].kind, 1)).join('')));
  }
  const widths = table.cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${i === 0 || c.kind === 'text' ? 26 : 16}" customWidth="1"/>`).join('');
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rels = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const packageRels = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const zip = new JSZip();
  zip.file('[Content_Types].xml', `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/></Types>`);
  zip.file('_rels/.rels', `${XML_HEAD}<Relationships xmlns="${packageRels}"><Relationship Id="rId1" Type="${rels}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file('xl/workbook.xml', `${XML_HEAD}<workbook xmlns="${main}" xmlns:r="${rels}"><sheets><sheet name="${xml(table.title.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '))}" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', `${XML_HEAD}<Relationships xmlns="${packageRels}"><Relationship Id="rId1" Type="${rels}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rels}/styles" Target="styles.xml"/></Relationships>`);
  zip.file('xl/styles.xml', `${XML_HEAD}<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`);
  zip.file('xl/worksheets/sheet1.xml', `${XML_HEAD}<worksheet xmlns="${main}"><cols>${widths}</cols><sheetData>${rows.join('')}</sheetData></worksheet>`);
  return zip.generateAsync({ type: 'blob', mimeType: `${type}.sheet`, compression: 'DEFLATE' });
}

/** The page that becomes the PDF. */
export function pdfHtml(table: Table, seller: string, period: string): string {
  const align = (kind: Kind) => (kind === 'text' ? 'left' : 'right');
  const th = (c: Table['cols'][number]) => `<th style="border:1px solid #94a3b8;padding:5px 7px;background:#e2e8f0;text-align:${align(c.kind)};font-size:11px">${xml(c.h)}</th>`;
  const td = (value: Cell, kind: Kind, bold: boolean | undefined) => `<td style="border:1px solid #cbd5e1;padding:4px 7px;text-align:${align(kind)};font-size:11px;${bold ? 'font-weight:700;background:#f1f5f9' : ''}">${xml(cellText(value, kind))}</td>`;
  const today = shortDate(isoDate());
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;padding:4px;width:100%;box-sizing:border-box;background:#fff">
    <div style="font-size:12px;color:#475569">${xml(seller || 'InvoiceGen')}</div>
    <h2 style="margin:2px 0 2px;font-size:20px">${xml(table.title)}</h2>
    <div style="font-size:11px;color:#475569;margin-bottom:10px">${table.asOf ? `Money owed as of ${xml(today)}` : `Period: ${xml(period)} · Created ${xml(today)}`}</div>
    <table style="border-collapse:collapse;width:100%;table-layout:auto"><thead><tr><th style="border:1px solid #94a3b8;padding:5px 7px;background:#e2e8f0;font-size:11px;text-align:left">#</th>${table.cols.map(th).join('')}</tr></thead>
    <tbody>${table.rows.map((r, i) => `<tr><td style="border:1px solid #cbd5e1;padding:4px 7px;font-size:11px">${i + 1}</td>${r.map((v, ci) => td(v, table.cols[ci].kind, table.strong?.includes(i))).join('')}</tr>`).join('')}
    ${table.foot ? `<tr><td style="border:1px solid #cbd5e1;background:#f1f5f9"></td>${table.foot.map((v, ci) => td(v, table.cols[ci].kind, true)).join('')}</tr>` : ''}</tbody></table>
    ${table.note ? `<div style="font-size:10px;color:#64748b;margin-top:8px">${xml(table.note)}</div>` : ''}</div>`;
}

export async function savePdf(table: Table, seller: string, period: string): Promise<void> {
  const { default: html2pdf } = await import('html2pdf.js');
  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:0;top:0;z-index:-1;opacity:0;pointer-events:none;background:#fff';
  holder.setAttribute('translate', 'no');
  holder.innerHTML = pdfHtml(table, seller, period);
  document.body.appendChild(holder);
  // kept in a variable because the library's types leave out "pagebreak", which it does support
  const options = {
    margin: [8, 8, 8, 8] as [number, number, number, number],
    filename: exportFileName(table, 'pdf'),
    image: { type: 'jpeg' as const, quality: 0.95 },
    html2canvas: { scale: 2, backgroundColor: '#ffffff', scrollX: 0, scrollY: 0 },
    jsPDF: { unit: 'mm', format: 'a4', orientation: table.cols.length > 5 ? ('landscape' as const) : ('portrait' as const) },
    pagebreak: { mode: ['css', 'legacy'] },
  };
  try {
    await html2pdf().set(options).from(holder.firstElementChild as HTMLElement).save();
  } finally {
    holder.remove();
  }
}
