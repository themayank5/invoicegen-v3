/**
 * One look for every dropdown: each <select> opens the same white list as the discount suggestions.
 * The real <select> stays in the page (it keeps the value, the keyboard focus and the change events);
 * only its pop-up is replaced. Phones and tablets keep their own native picker.
 * Put data-native-select on a <select> to keep the browser's list for it.
 */
export function installSelectMenu(document: Document): void {
  const window = document.defaultView!;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  let menu: HTMLDivElement | null = null;
  let owner: HTMLSelectElement | null = null;
  let highlighted = -1;

  const close = () => {
    menu?.remove();
    menu = null;
    owner = null;
    highlighted = -1;
  };
  const closestSelect = (target: EventTarget | null) => (target as Element | null)?.closest?.('select') ?? null;
  const usesMenu = (select: HTMLSelectElement | null): select is HTMLSelectElement =>
    !!select && finePointer.matches && !select.disabled && !select.multiple && !(select.size > 1) && !select.hasAttribute('data-native-select');
  const buttons = () => (menu ? [...menu.querySelectorAll<HTMLButtonElement>('.disc-menu-item:not(:disabled)')] : []);

  const highlight = (index: number) => {
    const all = buttons();
    if (!all.length) return;
    highlighted = (index + all.length) % all.length;
    all.forEach((button, position) => button.classList.toggle('is-highlight', position === highlighted));
    all[highlighted].scrollIntoView({ block: 'nearest' });
  };

  const place = () => {
    if (!menu || !owner) return;
    if (!owner.isConnected) return close();
    const rect = owner.getBoundingClientRect();
    const height = menu.offsetHeight;
    const roomBelow = window.innerHeight - rect.bottom - 8;
    const above = height > roomBelow && rect.top > roomBelow;
    menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${above ? Math.max(8, rect.top - height - 4) : rect.bottom + 4}px`;
  };

  const choose = (index: number) => {
    const select = owner;
    close();
    if (!select?.isConnected || select.selectedIndex === index) return;
    select.selectedIndex = index;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };

  const open = (select: HTMLSelectElement) => {
    close();
    // empty placeholders are left out
    const choices = [...select.options].map((option, index) => ({ option, index }))
      .filter(({ option }) => !option.hidden && !(option.disabled && option.value === ''));
    if (!choices.length) return;
    menu = document.createElement('div');
    menu.className = 'disc-menu select-menu no-print';
    menu.setAttribute('role', 'listbox');
    for (const { option, index } of choices) {
      const button = document.createElement('button');
      button.type = 'button';
      button.tabIndex = -1;
      button.setAttribute('role', 'option');
      button.className = `disc-menu-item${option.selected ? ' is-active' : ''}`;
      button.disabled = option.disabled;
      button.textContent = option.textContent!.trim();
      button.addEventListener('click', () => choose(index));
      menu.append(button);
    }
    owner = select;
    menu.style.minWidth = `${Math.max(select.getBoundingClientRect().width, 96)}px`;
    menu.style.visibility = 'hidden';
    document.body.append(menu);
    place();
    menu.style.visibility = '';
    highlight(Math.max(0, buttons().findIndex((button) => button.classList.contains('is-active'))));
  };

  document.addEventListener('mousedown', (e) => {
    // a press on the list must not take the focus from the dropdown, which would close the list before the click
    if ((e.target as Element).closest?.('.select-menu')) return e.preventDefault();
    if (e.button !== 0) return;
    const select = closestSelect(e.target);
    if (!usesMenu(select)) return close();
    e.preventDefault(); // stops the browser's own list from opening
    select.focus();
    if (menu && owner === select) close();
    else open(select);
  }, true);

  document.addEventListener('click', (e) => {
    if (menu && !(e.target as Element).closest?.('.select-menu') && !usesMenu(closestSelect(e.target))) close();
  });

  // on the window and first, so Escape closes only the list and not the drawer behind it
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu) {
      e.stopPropagation();
      close();
      return;
    }
    const select = closestSelect(e.target);
    if (menu && owner === select) {
      if (e.key === 'Tab') return close();
      const moves: Record<string, number> = { ArrowDown: highlighted + 1, ArrowUp: highlighted - 1, Home: 0, End: buttons().length - 1 };
      if (e.key in moves) highlight(moves[e.key]);
      else if (e.key === 'Enter' || e.key === ' ') buttons()[highlighted]?.click();
      else return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (usesMenu(select) && (e.key === ' ' || e.key === 'Enter' || e.key === 'F4' || (e.altKey && e.key === 'ArrowDown'))) {
      e.preventDefault();
      open(select);
    }
  }, true);

  document.addEventListener('focusout', (e) => {
    if (menu && e.target === owner) close();
  });
  window.addEventListener('resize', place);
  window.addEventListener('scroll', (e) => {
    if (menu && !(e.target as Element).closest?.('.select-menu')) place();
  }, true);
}
