/** The changes the item page makes. Each works on the list as it is in the file right now. */
import { Item, itemKey, nameKey } from '../../domain/items';
import { ItemChange } from './save-items';

const CHANGED = 'This item was changed or deleted elsewhere. Reload the page and try again.';

/** Where each of these items is now; refuses if one is gone or was edited. */
function positions(list: Item[], items: readonly Item[]): number[] {
  const taken = new Set<number>();
  return items.map((item) => {
    const wanted = JSON.stringify(item);
    const index = list.findIndex((other, i) => !taken.has(i) && JSON.stringify(other) === wanted);
    if (index < 0) throw new Error(CHANGED);
    taken.add(index);
    return index;
  });
}

export const addItem = (item: Item): ItemChange => (list) => {
  if (list.some((i) => itemKey(i) === itemKey(item))) throw new Error('This item is already in the item list.');
  return [item, ...list];
};

export const replaceItem = (original: Item, next: Item): ItemChange => (list) => {
  const [index] = positions(list, [original]);
  if (list.some((i, at) => at !== index && itemKey(i) === itemKey(next))) throw new Error('An item with the same name and HSN/SAC already exists.');
  return list.map((i, at) => (at === index ? next : i));
};

export const removeItems = (items: readonly Item[]): ItemChange => (list) => {
  const gone = new Set(positions(list, items));
  return list.filter((_, i) => !gone.has(i));
};

export const patchItems = (items: readonly Item[], patch: (item: Item) => Partial<Item>): ItemChange => (list) => {
  const chosen = new Set(positions(list, items));
  return list.map((item, i) => (chosen.has(i) ? { ...item, ...patch(item) } : item));
};

/** Puts back the values a bulk change replaced. */
export const undoPatches = (previous: ReadonlyMap<string, Partial<Item>>): ItemChange => (list) =>
  list.map((item) => ({ ...item, ...previous.get(itemKey(item)) }));

export const importItems = (incoming: readonly Item[], added: (count: number) => void): ItemChange => (list) => {
  const seen = new Set(list.map(itemKey));
  const fresh = incoming.filter((item) => !seen.has(itemKey(item)) && seen.add(itemKey(item)));
  added(fresh.length);
  return fresh.length ? [...fresh, ...list] : list;
};

export const restoreItems = <E extends { item: Item; index: number }>(entries: readonly E[], skipped: (left: E[]) => void): ItemChange => (list) => {
  const next = [...list];
  const left: E[] = [];
  for (const entry of entries) {
    const { item, index } = entry;
    if (next.some((i) => nameKey(i.name) === nameKey(item.name))) left.push(entry);
    else next.splice(Math.min(Math.max(index, 0), next.length), 0, item);
  }
  skipped(left);
  return next;
};
