/** The password window of the original backup-crypto.js (askBackupPassword), for making a locked backup. */
import { MIN_PASSWORD } from '../core/backup/backup-crypto';

const EYE = {
  show: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  hide: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.9 10.9 0 0 1 12 19c-6.4 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94"/><path d="M9.9 4.24A10.4 10.4 0 0 1 12 4c6.4 0 10 7 10 7a18.6 18.6 0 0 1-2.16 3.19"/><path d="M14.12 14.12A3 3 0 1 1 9.88 9.88"/><path d="M2 2l20 20"/></svg>',
};

// only fixed text goes into this markup; anything passed in is set with textContent
const field = (id: string, label: string, hint: boolean) => `<div class="backup-pw-field"><label for="${id}">${label}</label>
  <div class="backup-pw-wrap"><input type="password" class="form-control" id="${id}" autocomplete="off" data-pw-input>
    <button type="button" class="backup-pw-eye" data-pw-eye aria-pressed="false" aria-label="Show password" title="Show password">${EYE.show}</button></div>
  ${hint ? '<div class="backup-pw-hint" data-pw-hint hidden></div>' : ''}</div>`;

/**
 * Resolves with the password, or null when cancelled.
 * confirm: ask twice and warn that it cannot be recovered (making a backup).
 * check: says what is wrong with the password, or '' (opening a backup: the window stays open to try again).
 */
export function askBackupPassword({ title, text = '', button = 'OK', confirm = false, check }: {
  title: string; text?: string; button?: string; confirm?: boolean; check?: (password: string) => Promise<string>;
}): Promise<string | null> {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'backup-pw-dialog';
    dialog.innerHTML = `<form class="backup-pw-form" novalidate>
      <h3 class="backup-pw-title"></h3>
      <p class="backup-pw-text"></p>
      ${field('backupPwFirst', 'Password', confirm)}
      ${confirm ? field('backupPwSecond', 'Repeat the password', false) : ''}
      ${confirm ? '<p class="backup-pw-warning">If you forget this password, nobody can open the backup, not even us. Write it down and keep it safe.</p>' : ''}
      <div class="backup-pw-error" role="alert" hidden></div>
      <div class="backup-pw-actions"><button type="button" class="btn btn-outline-secondary" data-pw-cancel>Cancel</button><button type="submit" class="btn btn-primary" data-pw-ok></button></div>
    </form>`;
    const find = <T extends HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
    find('.backup-pw-title').textContent = title;
    find('.backup-pw-text').textContent = text;
    find('.backup-pw-text').hidden = !text;
    find('[data-pw-ok]').textContent = button;
    const first = find<HTMLInputElement>('#backupPwFirst');
    const second = dialog.querySelector<HTMLInputElement>('#backupPwSecond');
    const error = find('.backup-pw-error');
    const hint = dialog.querySelector<HTMLElement>('[data-pw-hint]');
    const showError = (message: string) => {
      error.textContent = message;
      error.hidden = !message;
    };
    // while a new password is typed: tell at once when it is still too short
    const showLength = () => {
      if (!hint) return false;
      const short = first.value.length > 0 && first.value.length < MIN_PASSWORD;
      hint.textContent = short ? `Use at least ${MIN_PASSWORD} characters.` : '';
      hint.hidden = !short;
      first.classList.toggle('is-invalid', short);
      return short;
    };
    let done = false;
    const finish = (value: string | null) => {
      if (done) return;
      done = true;
      dialog.close();
      dialog.remove();
      resolve(value);
    };
    if (confirm) first.addEventListener('input', showLength);
    dialog.querySelectorAll<HTMLButtonElement>('[data-pw-eye]').forEach((eye) => eye.addEventListener('click', () => {
      const input = eye.parentElement!.querySelector<HTMLInputElement>('[data-pw-input]')!;
      const reveal = input.type === 'password';
      input.type = reveal ? 'text' : 'password';
      eye.innerHTML = reveal ? EYE.hide : EYE.show;
      eye.setAttribute('aria-pressed', String(reveal));
      eye.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
      eye.title = reveal ? 'Hide password' : 'Show password';
      input.focus();
    }));
    find('[data-pw-cancel]').addEventListener('click', () => finish(null));
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault(); // the Esc key
      finish(null);
    });
    find('form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const password = first.value;
      if (!password) {
        showError('Enter the password.');
        first.focus();
        return;
      }
      if (confirm) {
        if (showLength()) return first.focus();
        if (password !== second!.value) {
          showError('The two passwords are not the same.');
          return second!.focus();
        }
      }
      showError('');
      if (check) {
        const ok = find<HTMLButtonElement>('[data-pw-ok]');
        ok.disabled = true;
        ok.textContent = 'Checking…';
        const problem = await check(password).catch((failure: Error) => failure.message || 'Could not check the password.');
        ok.disabled = false;
        ok.textContent = button;
        if (problem) {
          showError(problem);
          return first.select();
        }
      }
      finish(password);
    });
    document.body.appendChild(dialog);
    dialog.showModal();
    first.focus();
  });
}
