import { Draft, blankDraft } from './draft';
import { InvoiceStyle } from './invoice-style';

/**
 * The invoice shown in the template previews: always sample data, never what is being typed
 * and never your own customers or items.
 */
export function sampleInvoice(style: InvoiceStyle, lang: string, today?: string): Draft {
  const blank = blankDraft(today);
  return {
    ...blank,
    seller: {
      name: 'ABC Traders (Demo)', gstin: '27AAAAA0000A1Z2', addr: '123 Market Road new delhi, Delhi, 110092',
      mobile: '9876543210', email: 'seller@example.com', state: '27', logo: 'img/company%20logo.png',
    },
    meta: { ...blank.meta, no: 'INV-001', pos: '07' },
    customer: {
      ...blank.customer, name: 'Sample Customer', phone: '9876543210', email: 'customer@example.com',
      billing: '456 Example Street new delhi, Delhi, 110092',
    },
    items: [
      { name: 'Basmati Rice', hsn: '1006', rate: 95, qty: 10, unit: 'Kg', unitExplicit: true, gst: 5, disc: 0 },
      { name: 'Refined Sunflower Oil', hsn: '1512', rate: 140, qty: 5, unit: 'Litre', unitExplicit: true, gst: 5, disc: 0 },
      { name: 'LED Bulb 9W', hsn: '8539', rate: 120, qty: 4, unit: 'Nos', unitExplicit: true, gst: 18, disc: 0 },
    ],
    bank: { bank: 'Demo Bank', acc: '0000000000', ifsc: 'DEMO0000001', branch: 'Pune', upi: 'demo@example', qrAmt: false },
    sign: { sig: 'img/signature.png', companyName: 'ABC Traders (Demo)' },
    terms: { list: ['This is a demo invoice. Replace these terms with your own.', 'Goods once sold cannot be taken back or exchanged.'] },
    lang,
    style: { ...style },
  } as Draft;
}
