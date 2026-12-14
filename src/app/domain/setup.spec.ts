import { adoptSignature, applySeller, blankDraft, isActiveSeller, parseDraft } from './draft';
import { nextNumber, readNumbering } from './numbering';
import { normalizeSeller, profileProblem, profileTemplateCsv, readProfileImport } from './profile-rules';
import { profilesSaveRisk } from './profiles';

const seller = normalizeSeller({ name: 'Sunrise', addr: 'Delhi', gstin: '07AAAAA0000A1Z5', state: 'Delhi' });
const same = (value: string | null) => value ?? '';

describe('the invoice draft', () => {
  it('puts a business on the invoice and knows it is the active one', () => {
    const draft = applySeller(blankDraft(), { ...seller, sig: 'data:sig' }, same);
    expect(draft.meta.pos).toBe('07');
    expect(draft.sign).toEqual({ sig: 'data:sig', companyName: 'Sunrise' });
    expect(isActiveSeller(draft, seller, same)).toBe(true);
    expect(isActiveSeller(draft, { ...seller, mobile: '9000000000' }, same)).toBe(false);
  });

  it('completes a damaged or missing draft', () => {
    expect(parseDraft('not json').seller.name).toBe('');
    expect(parseDraft('{"seller":{"name":"A"}}').terms.list).toEqual(['']);
  });

  it('gives an old app-wide signature to the business on the invoice', () => {
    const draft = { ...applySeller(blankDraft(), seller, same), sign: { sig: 'data:old', companyName: 'Ravi' } };
    expect(adoptSignature([seller], draft)[0]).toMatchObject({ sig: 'data:old', signName: 'Ravi' });
    expect(adoptSignature([{ ...seller, sig: 'data:own' }], draft)[0].sig).toBe('data:own');
  });
});

describe('invoice numbers', () => {
  const invoices = [{ invoiceNo: 'INV/26-27/009', status: 'saved' as const }];

  it('follows the highest number of the financial year', () => {
    expect(nextNumber('2026-12-14', readNumbering(null), invoices)).toBe('INV/26-27/010');
    expect(nextNumber('2027-04-01', readNumbering(null), invoices)).toBe('INV/27-28/001');
  });

  it('skips numbers ignored after a reset', () => {
    expect(nextNumber('2026-12-14', readNumbering({ ignored: ['inv/26-27/009'] }), invoices)).toBe('INV/26-27/001');
  });
});

describe('profile files', () => {
  it('refuses what the forms refuse', () => {
    expect(profileProblem('seller', { ...seller, state: '27' })).toContain('starts with 07');
    expect(profileProblem('bank', { bank: 'HDFC', acc: '12ab', ifsc: '', branch: '', upi: '', qrAmt: false })).toContain('9 to 18 digits');
  });

  it('never imports the example row of a template', () => {
    expect(() => readProfileImport('seller', profileTemplateCsv('seller'))).toThrow('only has the example row');
  });

  it('will not rewrite a file with columns it would drop', () => {
    expect(profilesSaveRisk('terms', 'set_name,term,colour\na,b,c\n')).toContain('does not know');
    expect(profilesSaveRisk('terms', 'set_name,term\na,b\n')).toBe('');
  });
});
