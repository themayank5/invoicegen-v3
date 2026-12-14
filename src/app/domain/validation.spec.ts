import { checkGstin, emailProblem, gstinCheckChar, phoneProblem } from './validation';

describe('form checks', () => {
  it('accepts Indian and international phone numbers', () => {
    for (const ok of ['', '9876543210', '+91 98765 43210', '098765-43210', '+44 20 7946 0958']) expect(phoneProblem(ok)).toBe('');
    for (const bad of ['12345', '9999999999', 'abc']) expect(phoneProblem(bad)).not.toBe('');
  });

  it('checks email addresses', () => {
    expect(emailProblem('a@b.in')).toBe('');
    expect(emailProblem('a..b@c.com')).not.toBe('');
  });

  it('blocks an impossible GSTIN and warns about a mistyped one', () => {
    const first14 = '27AAAPL1234C1Z';
    const good = first14 + gstinCheckChar(first14);
    expect(checkGstin(good).status).toBe('ok');
    expect(checkGstin(first14 + (good[14] === 'A' ? 'B' : 'A')).status).toBe('warn');
    expect(checkGstin('123').status).toBe('error');
    expect(checkGstin('50' + good.slice(2)).status).toBe('error');
  });
});
