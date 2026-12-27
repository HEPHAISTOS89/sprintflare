// Runs in Chrome's isolated world. Inspection returns counts only. The
// direct form path returns labels and digests, not field values.
export async function pageOperation(input) {
  const reject = () => { throw Error('Page changed or unsupported'); };
  const sha = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
    typeof value === 'string' ? new TextEncoder().encode(value) : value)))
    .map(n => n.toString(16).padStart(2, '0')).join('');
  if (window !== window.top || location.protocol !== 'https:')
    reject();
  const href = location.href;
  if (await sha(href) !== input.urlKey || href !== location.href) reject();
  const visible = el => !!el?.getClientRects().length && getComputedStyle(el).visibility === 'visible' &&
    Number(getComputedStyle(el).opacity) > 0 && !el.closest('[inert],[hidden],[aria-hidden=true]');
  const optionLabel = o => (o.label || o.textContent || '').trim();
  if (input.step === 'inspect') {
    const controls = [...document.querySelectorAll('input,select,textarea,[role=combobox],[role=radio],[role=checkbox]')]
      .filter(visible);
    const password = controls.some(e => e.type === 'password');
    const challenge = !!document.querySelector('input[autocomplete="one-time-code"],iframe[src*="captcha" i],iframe[src*="turnstile" i],iframe[src*="hcaptcha" i],[data-sitekey]');
    const required = controls.filter(e => e.required || e.getAttribute('aria-required') === 'true');
    return { controls: controls.length, required: required.length,
      files: controls.filter(e => e.type === 'file').length,
      invalidRequired: required.filter(e => e.getAttribute('aria-invalid') === 'true' ||
        e.validity?.valueMissing === true).length,
      route: challenge ? 'challenge' : password ? 'login' : controls.length ? 'form' : 'unknown' };
  }
  const legalClause =
    /\b(?:waivers?|arbitration|electronic signature|signature électronique|elektronische unterschrift|terms of (?:use|service)|conditions générales|allgemeine geschäftsbedingungen|binding agreement|background check authorization|clause d.arbitrage|i\s+(?:hereby\s+)?(?:accept|agree|authorize|certify|consent|acknowledge|attest)|j.accepte|ich stimme zu|certify that)\b/i;
  function inspect() {
    if (location.href !== href || document.forms.length !== 1 || document.querySelectorAll('h1').length !== 1 ||
        document.querySelector('base,object,embed,meta[http-equiv="refresh" i],iframe[src*="captcha" i],iframe[src*="turnstile" i],iframe[src*="hcaptcha" i],[data-sitekey],[contenteditable],input[type=password],input[autocomplete=one-time-code]'))
      reject();
    const form = document.forms[0], title = document.querySelector('h1');
    if (form.querySelector('iframe')) reject();
    const submits = [...form.elements].filter(e =>
      visible(e) && (
        (e.tagName === 'BUTTON' && (e.getAttribute('type') === 'submit' || !e.hasAttribute('type'))) ||
        (e.tagName === 'INPUT' && e.type === 'submit')
      )
    );
    if (submits.length !== 1) reject();
    const send = submits[0];
    const sendLabel = (send.tagName === 'INPUT' ? send.value : send.innerText || '').trim();
    const el = [...form.elements].filter(e =>
      e !== send &&
      e.tagName !== 'FIELDSET' &&
      e.tagName !== 'BUTTON' &&
      !(e.tagName === 'INPUT' && ['hidden', 'submit', 'button', 'reset', 'image'].includes(e.type))
    );
    const path = new URL(form.action);
    const hasFile = el.some(e => e.type === 'file');
    if (!visible(title) || !visible(form) || form.method !== 'post' ||
        (hasFile && form.enctype !== 'multipart/form-data') || path.origin !== location.origin ||
        path.search || path.hash || path.username || path.password || form.target || form.noValidate ||
        !form.hasAttribute('action') || !visible(send) || send.disabled || send.name ||
        !form.contains(send) || [...send.attributes].some(a => a.name.startsWith('form')) ||
        !/^(?:submit application|apply|apply for this job|apply now|submit|postuler|envoyer ma candidature|soumettre|jetzt bewerben|bewerbung absenden|absenden|solicitar|enviar solicitud|postular|solliciteren|candidati|invia candidatura)$/i.test(sendLabel) ||
        !el.length || el.length > 30 ||
        [...document.querySelectorAll('input,select,textarea')].filter(visible).length !== el.length)
      reject();
    for (const n of [form, ...form.querySelectorAll('*')])
      if ([...n.attributes].some(a => a.name.startsWith('on'))) reject();
    const seen = new Set();
    const fields = el.map(e => {
      if (!form.contains(e) || !visible(e) || e.matches(':disabled') || e.readOnly || e.multiple ||
          !/^[a-z][a-z0-9_-]{0,63}$/i.test(e.name) || seen.has(e.name) ||
          e.labels?.length !== 1 || !visible(e.labels[0]) || !e.labels[0].innerText.trim()) reject();
      seen.add(e.name);
      const rawType = e.type === 'select-one' ? 'select' : e.type === 'textarea' ? 'long' : e.type === 'tel' ? 'text' : e.type;
      const type = rawType;
      const label = e.labels[0].innerText.trim();
      if (!['text', 'email', 'url', 'file', 'select', 'long', 'date', 'number', 'checkbox'].includes(type) ||
          /password|passcode|one.time|otp|verification.code|credential|secret|api.key|security.code|social.security|\bssn\b|passport|credit.card|\biban\b|sozialversicherung|steuer-?id|codice.fiscale|burgerservicenummer|\bbsn\b|national.insurance|sécurité.sociale|pin\b/i.test(label + ' ' + e.name) ||
          e.hasAttribute('dirname') || (type === 'checkbox' && e.required)) reject();
      const options = type === 'select' ? [...e.options].filter(o => o.value && !o.disabled).map(o => {
        const text = optionLabel(o);
        if (!text) reject();
        return text;
      }) : [];
      if (new Set(options).size !== options.length || (type === 'select' && !options.length)) reject();
      return { type, label, required: e.required, options, ...(e.maxLength > 0 ? { limit: e.maxLength } : {}) };
    });
    const text = [...document.body.children]
      .filter(n => !/^(?:HEADER|NAV|FOOTER|SCRIPT|STYLE|NOSCRIPT)$/.test(n.tagName))
      .map(n => n.innerText || '')
      .join('\n')
      .normalize('NFKC');
    if (text.length > 64000 || legalClause.test(text)) reject();
    const shape = { title: title.innerText.trim(), path: path.pathname, fields,
      names: el.map(e => e.name) };
    if (JSON.stringify(shape).length > 64000) reject();
    return { el, shape, form, send, text };
  }
  const first = inspect();
  const canonical = value => JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
  const shape = { ...first.shape, copyDigest: await sha(first.text) };
  if (input.step === 'shape') return shape;
  if (!['fill', 'check', 'send'].includes(input.step) || !Number.isSafeInteger(input.until) ||
      Date.now() >= input.until || canonical(shape) !== canonical(input.shape)) reject();
  const snapshot = () => first.el.map(e => e.type === 'file' ? e.files[0] : e.type === 'checkbox' ? e.checked : e.value);
  let last;
  function current() {
    const next = inspect();
    if (next.form !== first.form || next.send !== first.send ||
        next.text !== first.text || canonical(next.shape) !== canonical(first.shape) ||
        next.el.some((e,i) => e !== first.el[i]) || Date.now() >= input.until) reject();
  }
  function unchanged() {
    current();
    if (snapshot().some((v,i) => v !== last[i])) reject();
  }
  async function read() {
    last = snapshot();
    const values = await Promise.all(first.el.map(async e => {
      if (e.type === 'file') {
        const file = e.files[0];
        if (!file) return null;
        if (e.files.length !== 1 || file.size > 600000 || file.name !== 'Resume.pdf' ||
            file.type !== 'application/pdf') reject();
        return sha(await file.arrayBuffer());
      }
      if (e.type === 'checkbox') return e.checked ? sha('[true]') : null;
      if (e.type === 'select-one') {
        const selected = e.selectedOptions?.[0];
        const label = selected && selected.value ? optionLabel(selected) : '';
        return label ? sha(JSON.stringify([label])) : null;
      }
      return e.value ? sha(JSON.stringify([e.value])) : null;
    }));
    unchanged();
    return values;
  }
  function match(actual, blanks) {
    if (input.expected.length !== actual.length ||
        actual.some((v, i) => !(blanks && v === null) && v !== input.expected[i])) reject();
  }
  if (input.step === 'fill') {
    for (const [i,e] of first.el.entries()) {
      const prior = await read();
      match(prior, true);
      unchanged();
      if (prior[i] || input.expected[i] === null) continue;
      const val = input.values[i];
      if (e.type === 'file') {
        const dt = new DataTransfer();
        dt.items.add(new File([Uint8Array.from(atob(val), c => c.charCodeAt(0))],
          'Resume.pdf', { type: 'application/pdf' }));
        e.files = dt.files;
      } else if (e.type === 'checkbox') reject();
      else if (e.type === 'select-one') {
        const opt = [...e.options].find(o => o.value && !o.disabled && optionLabel(o) === val);
        if (!opt) reject();
        e.value = opt.value;
      } else e.value = val;
      e.dispatchEvent(new Event('input', { bubbles: true }));
      e.dispatchEvent(new Event('change', { bubbles: true }));
      e.blur();
      current();
    }
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }
  const hashes = await read();
  unchanged();
  const valid = first.form.matches(':valid');
  if (input.step === 'send') {
    match(hashes, false);
    current();
    if (!valid) reject();
    first.form.requestSubmit(first.send);
  }
  return { valid, hashes };
}
