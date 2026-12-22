// Optional embedding API. The host owns the page and the access grant.
// This module does not launch, connect to or navigate a user's browser.
import { assert, hash, guardText } from '../common/safety.mjs';

async function inspect(page, job, readValues = false) {
  assert(page.url() === job.url && (await page.locator('form').count()) === 1,
    'Select the exact reviewed listing with one native application form.');
  const data = await page.locator('form').evaluate(async (form, read) => {
    const fail = () => { throw Error('Unsupported form.'); };
    const shown = (el) => el.getClientRects().length && getComputedStyle(el).visibility === 'visible' &&
      Number(getComputedStyle(el).opacity) > 0 && !el.closest('[inert],[hidden],[aria-hidden=true]');
    const title = document.querySelector('h1');
    const elements = [...form.elements];
    const submit = elements.pop();
    if (document.querySelectorAll('h1').length !== 1 || !title || !shown(title) ||
        form.method !== 'post' || form.enctype !== 'multipart/form-data' ||
        new URL(form.action).origin !== location.origin || form.noValidate || form.target ||
        submit?.tagName !== 'BUTTON' || submit.getAttribute('type') !== 'submit' || submit.disabled ||
        submit.name || !shown(submit) || !form.contains(submit) ||
        [...submit.attributes].some((a) => a.name.startsWith('form')) ||
        !/^(submit application|apply)$/i.test(submit.innerText.trim()) ||
        !elements.length || elements.length > 30) fail();
    const fields = [], names = [], values = [];
    for (const el of elements) {
      const kind = el.type;
      if (!form.contains(el) || !shown(el) || el.disabled || el.readOnly || el.multiple ||
          !['text', 'email', 'url', 'checkbox', 'date', 'number', 'file', 'textarea', 'select-one'].includes(kind) ||
          !/^[a-z][a-z0-9_-]{0,63}$/i.test(el.name) || names.includes(el.name) ||
          !el.labels || el.labels.length !== 1 || !shown(el.labels[0]) || !el.labels[0].innerText.trim()) fail();
      const label = el.labels[0].innerText.trim();
      if (/pass(word|code)|one.time|verification.code|security.code|credential|api.key|secret/i.test(el.name + ' ' + label)) fail();
      names.push(el.name);
      const type = kind === 'select-one' ? 'select' : kind === 'textarea' ? 'long' : kind;
      const options = type === 'select' ? [...el.options].filter((o) => o.value).map((o) => {
        if (o.disabled || o.value !== o.label) fail();
        return o.label;
      }) : [];
      if (new Set(options).size !== options.length || (type === 'select' && !options.length)) fail();
      fields.push({ label, type, required: el.required, options,
        ...(el.maxLength > 0 ? { limit: el.maxLength } : {}) });
      if (!read) continue;
      if (type === 'file') {
        if (el.files.length > 1 || el.files[0]?.size > 4000000) fail();
        values.push(el.files.length ? [Array.from(new Uint8Array(await el.files[0].arrayBuffer()))] : []);
      } else if (type === 'checkbox') values.push(el.checked ? [true] : []);
      else values.push(el.value ? [el.value] : []);
    }
    return { url: location.href, title: title.innerText.trim(), action: form.action, fields, names,
      text: form.innerText, values, valid: form.matches(':valid') };
  }, readValues);
  const { values, valid, ...shape } = data;
  assert(page.url() === job.url && shape.url === job.url && shape.title === job.title &&
    !guardText(shape.text).length, 'Unexpected posting or unsafe content.');
  return { shape, values, valid, seal: hash(shape) };
}

// Local private preview only. The host must independently review the endpoint,
// notices and control mapping before pinning this seal; never send it to MCP.
export async function inspectNativeForm(page, job) {
  const { shape, seal } = await inspect(page, job);
  return { seal, ...shape };
}

export function nativeFormPortal({ lookup, grant, verifySubmission }) {
  assert(typeof lookup === 'function' && typeof grant === 'function', 'Provide host-owned bindings.');
  const validated = new Map();
  const pins = new WeakMap();
  function pinned(target) {
    const b = lookup(target.id);
    if (pins.has(target)) {
      const pin = pins.get(target);
      assert(pin.page === b?.page && pin.seal === b.seal, 'The host changed pages during this action.');
    } else if (b) pins.set(target, { page: b.page, seal: b.seal });
    return b;
  }
  async function bound(target, read = false) {
    const binding = pinned(target);
    assert(binding && binding.job.id === target.id && binding.job.version === target.version &&
      binding.job.url === target.url, 'Review the current version and page.');
    const { page, job, seal } = binding;
    const data = await inspect(page, job, read);
    assert(data.seal === seal && pinned(target)?.page === page, 'Review the changed page before continuing.');
    return { ...data, page };
  }
  function snapshot(id, data) {
    const controls = data.shape.fields.map(({ label, type, required }, i) => ({
      label, type, required, key: String(i),
      field: type === 'file' ? 'document' : type === 'checkbox' ? 'opt-in' : 'answer',
      values: type === 'file' ? data.values[i].map((bytes) => Buffer.from(bytes)) : data.values[i],
    }));
    return { posting: id, controls };
  }
  return {
    grant,
    isolationKey(target) {
      const binding = pinned(target);
      if (binding?.job.id !== target.id || binding.job.url !== target.url ||
          binding.job.version !== target.version) return null;
      return binding.page.context();
    },
    async scan(target) {
      const { shape } = await bound(target);
      return { posting: target.id, fields: shape.fields };
    },
    async fill_form(target, approved, signal, current) {
      validated.delete(target.id);
      const initial = await bound(target, true);
      assert(initial.values.every((values, i) => !values.length ||
        (approved.controls[i].type === 'file' ?
          approved.controls[i].values.length && hash(Buffer.from(values[0])) === hash(approved.controls[i].values[0]) :
          hash(values) === hash(approved.controls[i].values))),
        'Review conflicting information before the first write.');
      for (const [i, control] of approved.controls.entries()) {
        const { shape, page, values: prior } = await bound(target, true);
        const { type, label, values } = control;
        assert(!signal?.aborted && shape.fields[i]?.type === type && shape.fields[i].label === label,
          'Stop on cancellation or form changes.');
        if (prior[i].length) {
          const same = type === 'file' ? values.length && hash(Buffer.from(prior[i][0])) === hash(values[0]) :
            hash(prior[i]) === hash(values);
          assert(same, 'Review conflicting prefilled data before writing.');
          continue;
        }
        if (!values.length) continue;
        assert(
          (await current()) && page.url() === target.url && pinned(target)?.page === page && !signal?.aborted,
          'Review the current host grant before writing.'
        );
        const input = page.locator('form [name="' + shape.names[i] + '"]');
        const [value] = values;
        if (type === 'file')
          await input.setInputFiles({ name: 'Resume.pdf', mimeType: 'application/pdf', buffer: value });
        else if (type === 'checkbox') await input.setChecked(value);
        else if (type === 'select') await input.selectOption({ label: value });
        else await input.fill(value);
        assert(await current() && page.url() === target.url && !signal?.aborted, 'Stop after a context change.');
        await input.blur();
      }
    },
    async validate_application(target) {
      validated.delete(target.id);
      const data = await bound(target, true);
      if (!data.valid) return null;
      const page = snapshot(target.id, data);
      validated.set(target.id, { page: data.page, digest: hash(page) });
      return page;
    },
    async submit_application(target, signal, current) {
      const last = validated.get(target.id);
      validated.delete(target.id);
      const data = await bound(target, true);
      assert(
        !signal?.aborted &&
          data.valid &&
          last?.page === data.page &&
          last.digest === hash(snapshot(target.id, data)) &&
          (await current()) &&
          pinned(target)?.page === data.page &&
          data.page.url() === target.url &&
          !signal?.aborted,
        'Page or grant changed after review.'
      );
      await data.page.locator('form button[type="submit"]').click({ timeout: 4000 });
    },
    ...(verifySubmission ? { verify_submission: verifySubmission } : {}),
  };
}

// Host-provided isolated, script-free message views. The host owns sender
// authentication, mailbox access and network isolation (including redirects).
// Only the bound bridge may dispatch. No mailbox or URL parameters on MCP.
export function nativeApplicationMail({ read, confirm }) {
  assert(typeof read === 'function' && typeof confirm === 'function', 'Bind the mailbox and receipt reader.');
  const pins = new Map();
  async function inspect(page) {
    const link = page.locator('a[href]');
    if (await link.count() !== 1) return null;
    return link.evaluate((a) => {
      if (a.target || a.hasAttribute('download') || a.hasAttribute('ping') ||
          a.hasAttribute('onclick') || document.querySelector('base,form,iframe,script,button') ||
          !/^(?:verify|confirm)(?: my| your)? application$/i.test(a.innerText.trim())) return null;
      return a.getAttribute('href');
    });
  }
  return {
    async inspectApplicationMail(target, signal) {
      pins.delete(target.id);
      const entries = await read(target, signal);
      if (!Array.isArray(entries) || entries.length !== 1) return entries?.length === 0 ? [] : [null];
      const [{ page, proof }] = entries;
      const href = await inspect(page);
      if (!href) return [null];
      pins.set(target.id, { page, digest: hash(href) });
      return [{ ...proof, href, actionCount: 1 }];
    },
    async openApplicationLink(target, href, signal, current) {
      const saved = pins.get(target.id);
      pins.delete(target.id);
      if (
        !saved ||
        saved.digest !== hash(href) ||
        (await inspect(saved.page)) !== href ||
        signal?.aborted ||
        !current()
      )
        return null;
      const { page } = saved;
      const [response] = await Promise.all([
        page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 8000 }),
        page.locator('a[href]').click({ timeout: 4000 }),
      ]);
      if (!response?.ok() || response.request().redirectedFrom() || signal?.aborted ||
          response.url() !== href || page.url() !== href) return null;
      const result = await confirm(page, target, signal);
      if (page.url() !== href) return null;
      return { ...result, origin: new URL(href).origin, redirected: false };
    },
  };
}

// Only an independently reviewed, email-only account page is supported.
// The host pins the complete notice, account identity, allowed endpoint and
// transport (including redirects). No credentials or legal controls here.
export function nativeRegistration({ lookup, accountStatus }) {
  assert(typeof lookup === 'function' && typeof accountStatus === 'function',
    'Bind the registration and independent account reader.');
  return {
    account_status: accountStatus,
    async create_account(target, signal, current) {
      const b = lookup(target.id);
      const origin = new URL(target.url).origin;
      const page = b?.page;
      const valid = () => !signal?.aborted && b?.job?.id === target.id &&
        b.job.tenant === target.tenant && b.job.version === target.version &&
        b.job.company === target.company && b.job.url === target.url &&
        target.matchesContact(b.email) && b.mailbox === target.mailbox && !!b.mailbox && page.url() === b.url &&
        [b.url, b.action].every(url => new URL(url).origin === origin && url.startsWith(origin + '/')) &&
        b.authorized() === true;
      assert(valid() && await current(), 'Review the destination before registering.');
      const eligible = await page.evaluate(({ notice, action, email, url }) => {
        const form = document.forms[0];
        if (location.href !== url || document.forms.length !== 1 || form.elements.length !== 2 ||
            document.querySelector('iframe,script,base,[onclick],a,textarea,select') ||
            form.method !== 'post' || form.action !== action || form.target || form.noValidate ||
            document.body.innerText.trim() !== notice) return false;
        const [contact, button] = form.elements;
        return contact.type === 'email' && contact.required && !contact.disabled &&
          contact.name === 'email' && contact.value === email && contact.getClientRects().length > 0 &&
          form.matches(':valid') && button.tagName === 'BUTTON' && button.type === 'submit' &&
          !button.disabled && !button.name && button.innerText.trim() === 'Create account' &&
          ![...button.attributes].some(a => a.name.startsWith('form')) &&
          button.getClientRects().length > 0 && form.contains(contact) && form.contains(button);
      }, { notice: b.notice, action: b.action, email: b.email, url: b.url });
      assert(eligible && await current() && valid(), 'The account form needs review.');
      await page.locator('form button').click({ timeout: 4000 });
      // A click is not success. Inspect the account through a separate read.
      return accountStatus(target, signal);
    },
  };
}
