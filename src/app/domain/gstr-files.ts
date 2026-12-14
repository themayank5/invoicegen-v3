/**
 * The downloads of the GST Return page: one CSV per section with the columns of the GST Offline
 * Tool's own files (release 3.2.4), and Excel files for the accountant.
 */
import { csvSafeText } from './csv';
import { isoDate } from './format';
import { ReturnData, SECTIONS, HsnRow, Doc, RateLine, sectionFigures } from './gstr1';
import { Gstr3b, NOT_COVERED, RULES_CHECKED, portalNumber, taxOf } from './gstr3b';
import { money2 } from './values';

/** A string, or a number written with 2 decimals. */
export type Value = string | number;
export interface GstFile { file: string; sheet: string; head: string[]; rows: Value[][] }
export interface Sheet { name: string; rows: { cells: Value[]; bold?: boolean }[] }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Place of supply exactly as the tool writes it. */
const POS: Record<string, string> = { '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '25': 'Daman & Diu', '26': 'Dadra & Nagar Haveli & Daman & Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa', '31': 'Lakshdweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman & Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh', '97': 'Other Territory' };
const UQC_NAMES: Record<string, string> = { NOS: 'NUMBERS', KGS: 'KILOGRAMS', GMS: 'GRAMMES', LTR: 'LITRES', MTR: 'METERS', SQM: 'SQUARE METERS', BOX: 'BOX', PAC: 'PACKS', SET: 'SETS', PRS: 'PAIRS', DOZ: 'DOZENS', QTL: 'QUINTAL', TON: 'TONNES', BAG: 'BAGS', BUN: 'BUNCHES', OTH: 'OTHERS' };

export const placeOfSupply = (code: string) => (POS[code] ? `${code}-${POS[code]}` : '');
const fileDate = (iso: string) => {
  const [y, m, d] = String(iso || '').slice(0, 10).split('-');
  return y && m && d ? `${d}-${MONTHS[Number(m) - 1]}-${y}` : '';
};

export function gstr1Files(data: ReturnData): GstFile[] {
  const files: GstFile[] = [];
  const add = (file: string, sheet: string, head: string[], rows: Value[][]) => { if (rows.length) files.push({ file: `${file}.csv`, sheet, head, rows }); };
  const perRate = <T extends Doc>(list: T[], build: (d: T, r: RateLine) => Value[]) => list.flatMap((d) => d.rates.map((r) => build(d, r)));
  add('b2b,sez,de', 'b2b', ['GSTIN/UIN of Recipient', 'Receiver Name', 'Invoice Number', 'Invoice date', 'Invoice Value', 'Place Of Supply', 'Reverse Charge', 'Applicable % of Tax Rate', 'Invoice Type', 'E-Commerce GSTIN', 'Rate', 'Taxable Value', 'Cess Amount'],
    perRate(data.b2b, (d, r) => [d.gstin, d.name, d.no, fileDate(d.date), d.value, placeOfSupply(d.pos), 'N', '', 'Regular B2B', '', String(r.rate), r.taxable, '']));
  add('b2cl', 'b2cl', ['Invoice Number', 'Invoice date', 'Invoice Value', 'Place Of Supply', 'Applicable % of Tax Rate', 'Rate', 'Taxable Value', 'Cess Amount', 'E-Commerce GSTIN'],
    perRate(data.b2cl, (d, r) => [d.no, fileDate(d.date), d.value, placeOfSupply(d.pos), '', String(r.rate), r.taxable, '', '']));
  add('b2cs', 'b2cs', ['Type', 'Place Of Supply', 'Rate', 'Applicable % of Tax Rate', 'Taxable Value', 'Cess Amount', 'E-Commerce GSTIN'],
    data.b2cs.map((r) => ['OE', placeOfSupply(r.pos), String(r.rate), '', r.taxable, '', '']));
  add('cdnr', 'cdnr', ['GSTIN/UIN of Recipient', 'Receiver Name', 'Note Number', 'Note Date', 'Note Type', 'Place Of Supply', 'Reverse Charge', 'Note Supply Type', 'Note Value', 'Applicable % of Tax Rate', 'Rate', 'Taxable Value', 'Cess Amount'],
    perRate(data.cdnr, (d, r) => [d.gstin, d.name, d.no, fileDate(d.date), d.noteType, placeOfSupply(d.pos), 'N', 'Regular B2B', d.value, '', String(r.rate), r.taxable, '']));
  add('cdnur', 'cdnur', ['UR Type', 'Note Number', 'Note Date', 'Note Type', 'Place Of Supply', 'Note Value', 'Applicable % of Tax Rate', 'Rate', 'Taxable Value', 'Cess Amount'],
    perRate(data.cdnur, (d, r) => ['B2CL', d.no, fileDate(d.date), d.noteType, placeOfSupply(d.pos), d.value, '', String(r.rate), r.taxable, '']));
  // Table 8: always the four lines of the template, when anything was sold at 0%
  if (data.nil.some((r) => r.nil || r.exempt || r.nongst)) {
    const line = (supply: string, to: string, text: string): Value[] => {
      const r = data.nil.find((x) => x.supply === supply && x.to === to);
      return [text, r?.nil || 0, r?.exempt || 0, r?.nongst || 0];
    };
    add('exemp', 'exemp', ['Description', 'Nil Rated Supplies', 'Exempted(other than nil rated/non GST supply)', 'Non-GST Supplies'], [
      line('Inter-state', 'Registered', 'Inter-State supplies to registered persons'),
      line('Intra-state', 'Registered', 'Intra-State supplies to registered persons'),
      line('Inter-state', 'Unregistered', 'Inter-State supplies to unregistered persons'),
      line('Intra-state', 'Unregistered', 'Intra-State supplies to unregistered persons'),
    ]);
  }
  const hsnHead = ['HSN', 'Description', 'UQC', 'Total Quantity', 'Total Value', 'Taxable Value', 'Integrated Tax Amount', 'Central Tax Amount', 'State/UT Tax Amount', 'Cess Amount', 'Rate'];
  const hsnRow = (h: HsnRow): Value[] => {
    const service = h.uqc === 'NA'; // services: unit and quantity are left blank
    return [h.hsn, String(h.description || '').slice(0, 30), service ? '' : `${h.uqc}-${UQC_NAMES[h.uqc] || 'OTHERS'}`, service ? '' : h.qty, h.value, h.taxable, h.igst, h.cgst, h.sgst, '', String(h.rate)];
  };
  add('hsn(b2b)', 'hsn(b2b)', hsnHead, data.hsnb2b.map(hsnRow));
  add('hsn(b2c)', 'hsn(b2c)', hsnHead, data.hsnb2c.map(hsnRow));
  add('docs', 'docs', ['Nature of Document', 'Sr. No. From', 'Sr. No. To', 'Total Number', 'Cancelled'],
    data.docs.map((d) => [d.type, d.from, d.to, String(d.total), String(d.cancelled)]));
  return files;
}

const csvCell = (v: Value) => {
  const text = typeof v === 'number' ? money2(v).toFixed(2) : csvSafeText(v ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
export const csvText = (f: GstFile) => [f.head, ...f.rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';

export const gstr1FileStem = (data: ReturnData) =>
  `GSTR1_${(data.sellerGstin || 'no-GSTIN').replace(/[^A-Z0-9-]/gi, '')}_${data.period.label.replace(/\s*\(.*$/, '').replace(/[^A-Za-z0-9]+/g, '-')}`;
/** No GSTIN or amounts in the file name. */
export const gstr3bFileName = (data: ReturnData) => `GSTR3B-check_${data.period.label.replace(/[^A-Za-z0-9]+/g, '-')}.xlsx`;

export async function gstr1CsvZip(data: ReturnData): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const files = gstr1Files(data);
  for (const f of files) zip.file(f.file, csvText(f));
  zip.file('READ-ME.txt', [
    `GSTR-1 files for ${data.sellerGstin || '(GSTIN missing)'}, ${data.period.label}`,
    `Made by InvoiceGen on ${fileDate(isoDate())}.`,
    '',
    'How to use them in the GST Returns Offline Tool (from gst.gov.in):',
    '1. Extract this ZIP.',
    '2. In the tool, start a new GSTR-1 for your GSTIN, financial year and tax period.',
    '3. Import the files one section at a time (CSV import), choosing the matching section for each file.',
    '4. Check the tool\'s summary against the figures in the app, then create the file for upload.',
    '',
    'Files in this ZIP (a section with nothing to report has no file):',
    ...files.map((f) => `  ${f.file}  (${f.rows.length} row${f.rows.length === 1 ? '' : 's'})`),
    '',
    'Not covered: exports, SEZ, reverse charge, e-commerce sales, advances, changes to earlier returns.',
    'Check the figures, or ask your accountant, before you file.',
  ].join('\r\n'));
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

/** One workbook from a list of sheets. Text is written as text, never as a formula. */
export async function xlsxBook(sheets: Sheet[]): Promise<Blob> {
  const xml = (s: Value) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  const col = (n: number) => { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const cellXml = (v: Value, ref: string, bold?: boolean) => (v === '' || v === null || v === undefined ? ''
    : typeof v === 'number' ? `<c r="${ref}" s="${bold ? 3 : 2}"><v>${v}</v></c>`
      : `<c r="${ref}" t="inlineStr" s="${bold ? 1 : 0}"><is><t xml:space="preserve">${xml(v)}</t></is></c>`);
  const sheetXml = (rows: Sheet['rows']) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${Array.from({ length: Math.max(...rows.map((r) => r.cells.length)) }, (_, i) => `<col min="${i + 1}" max="${i + 1}" width="${i === 0 ? 34 : 18}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.map((r, ri) => `<row r="${ri + 1}">${r.cells.map((v, i) => cellXml(v, `${col(i)}${ri + 1}`, r.bold)).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`);
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  zip.file('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>');
  sheets.forEach((s, i) => zip.file(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.rows)));
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', compression: 'DEFLATE' });
}

const NUMERIC = new Set(['Invoice Value', 'Note Value', 'Taxable Value', 'Total Value', 'Total Quantity', 'Integrated Tax Amount', 'Central Tax Amount', 'State/UT Tax Amount', 'Nil Rated Supplies', 'Exempted(other than nil rated/non GST supply)', 'Non-GST Supplies', 'Rate', 'Total Number', 'Cancelled']);

/** A summary sheet, then one sheet per section with the same columns as the CSV files. */
export function gstr1Sheets(data: ReturnData): Sheet[] {
  const problems = data.problems.length ? data.problems.map((x) => ({ cells: [x.level === 'error' ? 'Fix' : 'Check', x.text] })) : [{ cells: ['None found'] }];
  const summary: Sheet['rows'] = [
    { cells: [`GSTR-1: ${data.period.label}`], bold: true }, { cells: ['Business GSTIN', data.sellerGstin || '(missing)'] }, { cells: ['Created', fileDate(isoDate())] }, { cells: [''] },
    { cells: ['Section', 'Count', 'Taxable value', 'GST'], bold: true },
    ...SECTIONS.map(([key, name, table]) => {
      const g = sectionFigures(data, key);
      return { cells: [`${name} (${table})`, g.count, key === 'docs' ? '' : g.taxable, key === 'docs' || key === 'nil' ? '' : g.gst] };
    }),
    { cells: [''] }, { cells: ['Total taxable value (sales less credit notes)', '', data.totals.taxable], bold: true },
    { cells: ['IGST', '', data.totals.igst] }, { cells: ['CGST', '', data.totals.cgst] }, { cells: ['SGST / UTGST', '', data.totals.sgst] },
    { cells: [''] }, { cells: ['Problems to look at'], bold: true }, ...problems,
  ];
  return [{ name: 'Summary', rows: summary }, ...gstr1Files(data).map((f): Sheet => ({
    name: f.sheet,
    rows: [{ cells: f.head, bold: true }, ...f.rows.map((r) => ({ cells: r.map((v, i) => (NUMERIC.has(f.head[i]) && v !== '' && Number.isFinite(Number(v)) ? Number(v) : v)) }))],
  }))];
}

/** `typed` gives what the user copied from the portal for a row of table 3.1. */
export function gstr3bSheets(data: ReturnData, g: Gstr3b, typed: (row: string, field: 'taxable' | 'tax') => string | undefined): Sheet[] {
  const number = (row: string, field: 'taxable' | 'tax'): Value => {
    const n = portalNumber(typed(row, field));
    return n === null || Number.isNaN(n) ? '' : n;
  };
  const diff = (given: Value, app: number): Value => (given === '' ? '' : money2(Number(given) - app));
  const line = (id: string, label: string, taxable: number, tax: Gstr3b['a'] | null) => ({
    cells: [label, taxable, tax ? tax.igst : '', tax ? tax.cgst : '', tax ? tax.sgst : '', number(id, 'taxable'), diff(number(id, 'taxable'), taxable), tax ? number(id, 'tax') : '', tax ? diff(number(id, 'tax'), taxOf(tax)) : ''],
  });
  return [
    { name: 'Read me', rows: [
      { cells: [`GSTR-3B check sheet: ${data.period.label}`], bold: true },
      { cells: ['Business GSTIN', data.sellerGstin || '(missing)'] }, { cells: ['Created', fileDate(isoDate())] }, { cells: [''] },
      { cells: ['This is an estimate worked out from the invoices, credit notes and debit notes saved in InvoiceGen. It is not your return.'] },
      { cells: ['On the GST portal, GSTR-3B is filled in from your filed GSTR-1 and from GSTR-2B. Compare these figures with the portal before filing.'] },
      { cells: ['Tables 3.1(b), 3.1(d), 3.1.1, 4, 5, 6.1 and 6.2 are not covered. Confirm everything with your chartered accountant.'] },
      { cells: [`The rules used were last checked on ${RULES_CHECKED} from published sources and have not been reviewed by a chartered accountant.`] },
      { cells: ['This file contains business and tax information. Keep it private.'] },
    ] },
    { name: '3.1', rows: [
      { cells: ['Nature of supply', 'Taxable value', 'IGST', 'CGST', 'SGST / UTGST', 'Portal: taxable value', 'Difference', 'Portal: total tax', 'Difference'], bold: true },
      line('a', '3.1(a) Outward taxable supplies (other than zero rated, nil rated and exempted)', g.a.taxable, g.a),
      line('c', '3.1(c) Other outward supplies (nil rated, exempted)', g.c, null),
      line('e', '3.1(e) Non-GST outward supplies', g.nongst, null),
      { cells: [''] },
      { cells: ['Of 3.1(c): nil-rated', g.nil] }, { cells: ['Of 3.1(c): exempted', g.exempt] },
      { cells: ['0% sales not marked as nil, exempt or non-GST (left out above)', g.unmarked] },
      { cells: [''] },
      { cells: [g.check.ok ? 'These totals agree with GSTR-1 (within ₹1 of rounding).' : 'WARNING: these totals do not agree with GSTR-1. Do not rely on them.'], bold: true },
    ] },
    { name: '3.2', rows: [
      { cells: ['Place of supply (buyers without a GSTIN)', 'Taxable value', 'IGST'], bold: true },
      ...g.states.map((r) => ({ cells: [placeOfSupply(r.pos) || String(r.pos), r.taxable, r.igst] })),
      { cells: ['Total', g.statesTaxable, g.statesIgst], bold: true },
      { cells: [''] },
      { cells: ['Supplies to composition taxpayers and UIN holders are not shown: InvoiceGen cannot tell them apart.'] },
    ] },
    { name: 'Not covered', rows: [{ cells: ['Table', 'What it is', 'Why it is not here'], bold: true }, ...NOT_COVERED.map((r) => ({ cells: [...r] }))] },
  ];
}
