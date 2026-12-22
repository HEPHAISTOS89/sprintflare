import { assert } from '../common/safety.mjs';
import { browser } from '../simulation/environment.mjs';

// A host explicitly pairs only browser views the person allowed. There is no
// filesystem profile enumeration. Each view is restricted to one authenticated
// account header on a pinned page; never use a message, tab title or body.
export function browserDirectory({ profiles, preferred }) {
  assert(Array.isArray(profiles) && profiles.length > 0 && profiles.length <= 12,
    'Pair 1–12 authorized views.');
  const views = profiles.map(({ family, page, url, selector, authorized, primary }) => {
    const origin = new URL(url);
    assert(browser.safeParse(family).success && family !== 'sandbox' &&
      origin.protocol === 'https:' && !origin.username && !origin.password &&
      !origin.search && !origin.hash && origin.href === url &&
      typeof authorized === 'function' && typeof selector === 'string' && selector &&
      (!primary || typeof primary === 'function'), 'Use a pinned, authorized account view.');
    return { family, page, url, selector, authorized, primary };
  });
  assert(new Set(views.map(v => v.page)).size === views.length &&
    (preferred === undefined || (Number.isInteger(preferred) && preferred >= 1 && preferred <= views.length)),
    'Select one paired view or use automatic matching.');

  async function inspect(view, index, expected, signal) {
    const { page, url, family, selector, primary, authorized } = view;
    const entry = { slot: index + 1, browser: family, primary: 'unknown', mailbox: 'unknown' };
    if (preferred && preferred !== entry.slot) return { ...entry, mailbox: 'not-selected' };
    try {
      const allowed = () => !signal?.aborted && authorized() === true && page.url() === url;
      if (!allowed()) return entry;
      if (primary) {
        const verdict = await primary(expected, signal);
        if (['matched', 'different'].includes(verdict)) entry.primary = verdict;
      }
      if (!allowed()) return entry;
      const header = page.locator(selector);
      if (await header.count() !== 1 || !allowed() || !(await header.isVisible()) || !allowed()) return entry;
      const text = (await header.innerText({ timeout: 1500 })).trim().toLowerCase();
      if (!allowed() || !/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(text)) return entry;
      entry.mailbox = text === expected ? 'matched' : 'different';
    } catch { /* A closed, unavailable or unpaired view provides no evidence. */ }
    return entry;
  }

  return Object.freeze({
    async route(email, signal) {
      const expected = email.trim().toLowerCase();
      const read = () => Promise.all(views.map((v, i) => inspect(v, i, expected, signal)));
      const initial = await read();
      // A mailbox can change account without navigation. Never select an
      // unstable result, including a new tie while another view was slow.
      const profiles = initial.some((r) => r.mailbox === 'matched') ? await read() : initial;
      let changed = false;
      // A second view may have closed or been revoked while its siblings settled.
      for (const row of profiles) {
        const before = initial[row.slot - 1];
        if (
          (row.mailbox === 'matched' || before.mailbox === 'matched') &&
          (before.mailbox !== row.mailbox || before.primary !== row.primary)
        ) {
          changed = true;
          row.mailbox = 'unknown';
        }
        if (row.mailbox !== 'matched') continue;
        const view = views[row.slot - 1];
        try {
          if (view.authorized() !== true || view.page.url() !== view.url || signal?.aborted)
            row.mailbox = 'unknown';
        } catch { row.mailbox = 'unknown'; }
      }
      const matches = profiles.filter(v => v.mailbox === 'matched' && v.primary !== 'different');
      const chosen = matches.length === 1 && !changed && !signal?.aborted ? matches[0] : null;
      const status = chosen ? 'matched' : matches.length > 1 ? 'choose-profile' : 'no-match';
      return {
        summary: { status, selection: preferred ? 'explicit' : 'automatic',
          selected: chosen?.slot ?? null, profiles },
        // Never put this handle, its address or an account identifier in MCP.
        page: chosen ? views[chosen.slot - 1].page : null,
      };
    },
  });
}
