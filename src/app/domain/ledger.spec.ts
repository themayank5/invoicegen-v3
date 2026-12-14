/**
 * testing/original-results.json holds what the ORIGINAL app shows for invented books.
 * The Angular code must give the same.
 */
import original from '../../testing/original-results.json';
import { Books, rangeBounds, statement, StatementRange } from './ledger';
import { statementHtml, statementShareText } from './statement-doc';
import { checkGstin, emailProblem, phoneProblem } from './validation';

const books = original.books as unknown as Books;
const customer = original.customer as never;
const seller = original.seller as never;

describe('statements match the original app', () => {
  it.each(original.statements)('$range', ({ range, html, share, owedNow, overdue }) => {
    const bounds = rangeBounds(range as StatementRange, ['', ''], new Date(original.now));
    const st = statement(books, original.customer.name, bounds, original.today);
    expect(statementHtml(st, customer, seller, '', original.today)).toBe(html);
    expect(statementShareText(st, customer, seller)).toBe(share);
    expect([st.owedNow, st.overdue]).toEqual([owedNow, overdue]);
  });
});

describe('form checks match the original app', () => {
  it.each(original.gstins)('GSTIN "$value"', ({ value, result }) => {
    const mine = checkGstin(value);
    expect(mine.status).toBe(result.status);
    expect(mine.message).toBe((result as { message?: string }).message ?? '');
  });

  it.each(original.contacts)('phone and email "$value"', ({ value, phone, email }) => {
    expect(phoneProblem(value)).toBe(phone);
    expect(emailProblem(value)).toBe(email);
  });
});
