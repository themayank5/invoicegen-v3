/** The tabs of the GST Return page, and the card that says what each return is (gstr-more.js). */
export type Status = 'built' | 'partial' | 'soon' | 'later';
export interface ReturnInfo { name: string; status: Status; what: string; who: string; will: string; note?: string }

export const STATUS: Record<Status, readonly [string, string, string]> = {
  built: ['Built', '#dcfce7', '#166534'], partial: ['Partly built', '#dbeafe', '#1e40af'],
  soon: ['Coming soon', '#fef9c3', '#854d0e'], later: ['Later', '#e2e8f0', '#475569'],
};

export const INFO: Record<string, ReturnInfo> = {
  gstr1: {
    name: 'GSTR-1', status: 'built',
    what: 'The return of everything you sold in the month (or quarter): sales to businesses, large and small consumer sales, credit and debit notes, nil-rated and exempt sales, the HSN summary and the invoice numbers you used.',
    who: 'Every regular seller. Monthly filers file it by the 11th of the next month; quarterly (QRMP) filers by the 13th after the quarter.',
    will: 'Work out every section from your saved invoices and notes, find problems before you file (a missing HSN, a wrong GSTIN, a number gap), and make the file in the format of the government\'s offline tool. You upload it on the GST portal and file there. A filed month can be locked.',
  },
  gstr3b: {
    name: 'GSTR-3B', status: 'partial',
    what: 'The monthly summary return: your sales, your GST credit on purchases, and the tax you pay. On the portal the sales part is filled from the GSTR-1 you filed, and the credit part from GSTR-2B.',
    who: 'Every regular seller. Due on the 20th of the next month for monthly filers; quarterly filers file it for the quarter on the 22nd or 24th, depending on the state.',
    will: 'Give a check sheet of the sales side (tables 3.1 and 3.2) from your invoices, so you can compare it with what the portal filled in and see any difference.',
    note: 'Built: the sales side as a check sheet. Not built yet: the credit side (table 4), reverse charge, interest and late fee, and the tax payment. The "GST position" figures elsewhere in the app are only an estimate.',
  },
  gstr2b: {
    name: 'GSTR-2B check', status: 'soon',
    what: 'GSTR-2B is the list of your purchases that the government makes for you from your suppliers\' returns. Your GST credit depends on a bill being in it.',
    who: 'Every regular and quarterly filer who claims GST credit.',
    will: 'Make your purchase bills into the government\'s Matching Offline Tool format, so the tool can show which bills are matched, partly matched or missing.',
  },
  iff: {
    name: 'IFF', status: 'soon',
    what: 'The Invoice Furnishing Facility: an optional file of your B2B invoices and notes for the first and second month of a quarter, so your buyers can claim credit early.',
    who: 'Quarterly (QRMP) filers who want their buyers to get credit before the quarter ends. Due on the 13th, and it cannot be filed late.',
    will: 'Make the same B2B and credit note sections as GSTR-1 for one month of the quarter, ready to upload, with a check for problems. The limit is ₹50 lakh of invoices a month.',
  },
  cmp08: {
    name: 'CMP-08', status: 'soon',
    what: 'The quarterly payment form of a composition seller. It pays the small percentage of turnover (1% for most traders).',
    who: 'Composition scheme sellers. Due on the 18th of the month after each quarter.',
    will: 'Add up the quarter\'s turnover from your bills of supply, work out the tax at the composition rate, and show the figures to type into the form.',
  },
  gstr4: {
    name: 'GSTR-4', status: 'soon',
    what: 'The yearly return of a composition seller: the year\'s sales, purchases under reverse charge and tax paid.',
    who: 'Composition scheme sellers. Usually due by 30 June after the financial year.',
    will: 'Make the year\'s summary from your bills of supply and CMP-08 payments.',
  },
  gstr9: {
    name: 'GSTR-9', status: 'later',
    what: 'The yearly return of a regular seller: the whole year\'s sales and credit in one place, matched with the monthly returns.',
    who: 'Regular sellers above ₹2 crore turnover (optional below). GSTR-9C, the reconciliation, is for above ₹5 crore.',
    will: 'Make a year summary from your invoices and purchases. This needs the credit side of GSTR-3B first, so it comes later.',
  },
  registers: {
    name: 'GST registers', status: 'soon',
    what: 'The books a GST officer can ask to see: a sales register, a purchase register, a stock register, and credit and tax paid (Section 35 and Rule 56).',
    who: 'Every registered seller.',
    will: 'Print or save as PDF a register for any period, so you can show it on request.',
  },
};

export const TABS = ['gstr1', 'gstr3b', 'gstr2b', 'iff', 'cmp08', 'gstr4', 'gstr9', 'registers'].map((key) => {
  const { name, status } = INFO[key];
  return { key, name, tag: status === 'soon' ? 'soon' : status === 'later' ? 'later' : '' };
});
