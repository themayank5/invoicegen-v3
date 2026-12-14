/** The changes the Expenses page makes. Each works on the list as it is in the file right now. */
import { expensesSaveRisk } from '../../domain/expense-rows';
import { Expense, expensesCsv, parseExpenses } from '../../domain/expenses';
import { shortDate } from '../../domain/format';
import { saveRecords } from './save-records';
import { WritableFolder } from './writable-folder';

export type ExpenseChange = (current: Expense[]) => Expense[];

const CHANGED = 'This expense was changed or deleted elsewhere. Reload the page and try again.';

// a row without an id gets a new one on every read, so the content decides
const content = (x: Expense) => JSON.stringify({ ...x, id: '' });

function position(list: Expense[], expense: Expense): number {
  const wanted = content(expense);
  const byId = list.findIndex((x) => x.id === expense.id && content(x) === wanted);
  const index = byId >= 0 ? byId : list.findIndex((x) => content(x) === wanted);
  if (index < 0) throw new Error(CHANGED);
  return index;
}

export const addExpense = (expense: Expense): ExpenseChange => (list) => [...list, expense];

export const replaceExpense = (original: Expense, next: Expense): ExpenseChange => (list) => {
  const index = position(list, original);
  return list.map((x, i) => (i === index ? next : x));
};

export const removeExpense = (expense: Expense): ExpenseChange => (list) => {
  const index = position(list, expense);
  return list.filter((_, i) => i !== index);
};

export const saveExpenses = (folder: WritableFolder, change: ExpenseChange): Promise<Expense[]> =>
  saveRecords(folder, {
    file: 'expenses.csv',
    kind: 'Expense',
    optional: true,
    parse: parseExpenses,
    write: expensesCsv,
    risk: expensesSaveRisk,
    key: (x) => x.id,
    label: (x) => `${x.category} ${shortDate(x.date)}`,
  }, change);
