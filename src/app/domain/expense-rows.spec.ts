import { describe, expect, it } from 'vitest';
import expensesText from '../../testing/sample-data/expenses.csv' with { loader: 'text' };
import { categoryTiles, expenseFigures, expenseList, expenseSplit, expensesSaveRisk, inExpenseRange } from './expense-rows';
import { expensesCsv, parseExpenses } from './expenses';

const expenses = parseExpenses(expensesText);
const today = new Date(2026, 11, 14);
const year = expenses.filter((x) => inExpenseRange(x, 'this-fy', today));

describe('expense figures', () => {
  // the numbers the original app shows for the sample data on 14 December 2026
  it('matches the cards of the original', () => {
    const f = expenseFigures(expenses, today);
    expect([f.month, f.monthCount, f.difference, f.year, f.yearCount, f.credit, f.top]).toEqual([0, 0, -1989, 5999, 20, 321, null]);
  });

  it('puts the smallest categories behind "more", unless one of them is chosen', () => {
    const closed = categoryTiles(year, '', false);
    expect([closed.tiles.length, closed.columns, closed.more]).toEqual([7, 8, { open: false, hidden: 2, amount: 298 }]);
    expect(closed.tiles[1]).toMatchObject({ name: 'Electricity', amount: 1610, share: '27%' });
    const all = categoryTiles(year, '', true);
    expect(all.tiles.length).toBe(all.count + 1);
    expect(categoryTiles(year, all.tiles.at(-1)!.value, false).more?.open).toBe(true);
  });

  it('lists newest first, and searches category, payee, bill number, note and reference', () => {
    const newest = expenseList(year, '', '', { key: null, dir: 'asc' });
    expect([newest[0].date, newest.at(-1)!.date]).toEqual(['2026-11-25', '2026-06-08']);
    expect(expenseList(year, 'Electricity', '', { key: 'total', dir: 'desc' })[0].total).toBe(610);
    expect(expenseList(year, '', 'june', { key: null, dir: 'asc' }).length).toBe(2);
  });

  it('takes the GST out of the amount paid, as IGST when the supplier is in another state', () => {
    expect(expenseSplit('1180', 18, '07AAACB2894G1ZP', '07')).toEqual({ taxable: 1000, tax: 180, cgst: 90, sgst: 90, igst: 0, total: 1180 });
    expect(expenseSplit('1180', 5, '27AAAAA0000A1Z5', '07')).toMatchObject({ taxable: 1123.81, cgst: 0, igst: 56.19 });
    expect(expenseSplit('100', 0, '', '07')).toMatchObject({ taxable: 100, tax: 0 });
  });
});

describe('rewriting expenses.csv', () => {
  it('is allowed for the file the app writes', () => {
    expect(expensesSaveRisk(expensesText)).toBe('');
    expect(expensesSaveRisk(expensesCsv([]))).toBe('');
  });

  it('is refused when a column or a row would be lost', () => {
    expect(expensesSaveRisk('id,date,total,colour\n1,2026-01-01,5,red\n')).toContain('columns');
    expect(expensesSaveRisk('id,date,total\n1,2026-01-01,"1,500"\n')).toContain('1 row(s)');
  });
});
