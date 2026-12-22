import { checkTab, primaryProof } from './identity.js';
import { pageOperation } from './inspect.js';

const el = id => document.getElementById(id);
const labels = {
  inspect: 'Inspect fields', scan: 'Capture form structure', fill_form: 'Fill and check',
  validate_application: 'Check answers', submit_application: 'Submit once',
};
const next = el('next');
const show = (id, value) => { el(id).textContent = value; };
el('close').onclick = () => window.close();
let done = false, port;
function finish(title, note) {
  if (done) return;
  done = true;
  next.hidden = el('ack').hidden = el('details').hidden = true;
  el('details').replaceChildren();
  next.onclick = null;
  show('task', title);
  show('note', note);
  port?.disconnect();
}
function stop() {
  finish('Review stopped', 'Check the exact posting, request and local connection. If a send may have started, verify the portal receipt before doing anything else.');
}
function prompt(label, handle, send = false) {
  next.textContent = label;
  next.hidden = false;
  next.classList.toggle('send', send);
  el('ack').hidden = !send;
  el('agree').checked = false;
  next.disabled = send;
  el('agree').onchange = () => { next.disabled = send && !el('agree').checked; };
  next.onclick = async event => {
    if (!event.isTrusted || done || next.disabled || (send && !el('agree').checked)) return;
    next.disabled = true;
    next.onclick = null;
    next.hidden = el('ack').hidden = true;
    show('note', 'Checking the selected page…');
    try { await handle(); } catch { stop(); }
  };
}
function rows(entries) {
  el('details').replaceChildren();
  for (const { label, preview } of entries) {
    const key = document.createElement('dt'), value = document.createElement('dd');
    key.textContent = label;
    value.textContent = preview;
    el('details').append(key, value);
  }
  el('details').hidden = false;
}
function requireMatch(ok) { if (!ok) throw Error('Unexpected request'); }
async function currentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  requireMatch(tab?.id && !tab.incognito && tab.url?.startsWith('https://'));
  return tab;
}

async function start() {
  const tab = await currentTab();
  const origin = new URL(tab.url).origin;
  show('site', origin);
  const key = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(tab.url))))
    .map(n => n.toString(16).padStart(2, '0')).join('');
  const gmail = origin === 'https://mail.google.com';
  let documentId, action, expiry, phase = 'identity', steps = [];
  let proof, nonce, linked;
  const state = async () => {
    const primary = await primaryProof(nonce);
    const mailbox = linked && linked.until > Date.now() ? await checkTab(linked.tab, nonce).catch(() => null) : null;
    return { primary, mailbox, urlKey: gmail ? null : key };
  };
  async function checkIdentity(msg) {
    nonce = msg.nonce;
    requireMatch(/^[a-f0-9]{64}$/.test(nonce));
    const identify = async () => {
      linked = gmail ? { tab: tab.id, until: Date.now() + 1800000 } : (await chrome.storage.session.get('linked')).linked;
      proof = await state();
      if (linked && !proof.mailbox) await chrome.storage.session.remove('linked');
      phase = gmail ? 'route' : 'review';
      port.postMessage(proof);
    };
    phase = 'click';
    if (!gmail) return identify();
    show('task', 'Check this Gmail account');
    show('note', 'Compare the visible account header to your approved contact. Keep a matching tab number for 30 minutes in this profile. No messages or codes are read.');
    prompt('Link this tab', identify);
  }
  function displayRoute(route) {
    show('identity', 'Chrome: ' + route.primary + ' · Gmail: ' + route.mailbox);
    if (route.primary === 'matched' || route.mailbox === 'matched') {
      el('watch').hidden = false;
      el('watch').onclick = e => {
        if (e.isTrusted) chrome.tabs.create({ url: chrome.runtime.getURL('router.html') });
      };
    }
    if (gmail || route.mailbox === 'different') return;
    const exists = route.mailbox === 'matched';
    show('mail', exists ? 'Return to matched Gmail tab' : 'Open Gmail to check the account');
    el('mail').hidden = false;
    el('mail').onclick = async e => {
      if (!e.isTrusted) return;
      try {
        if (!exists) return await chrome.tabs.create({ url: 'https://mail.google.com/' });
        requireMatch((await state()).mailbox === proof.mailbox && !!proof.mailbox);
        const current = await chrome.tabs.update(linked.tab, { active: true });
        await chrome.windows.update(current.windowId, { focused: true });
      } catch { show('identity', 'Reopen the matching Gmail tab and link it again.'); }
    };
  }
  async function run(input) {
    const fresh = await state();
    requireMatch(fresh.primary === proof.primary && fresh.mailbox === proof.mailbox);
    const active = await currentTab();
    requireMatch(!done && active.id === tab.id && tab.url === active.url && Date.now() < expiry && input.urlKey === key);
    const target = { tabId: tab.id, ...(documentId && { documentIds: [documentId] }) };
    const result = await chrome.scripting.executeScript({ target, world: 'ISOLATED', func: pageOperation, args: [input] });
    const [top] = result;
    requireMatch(result.length === 1 && top.frameId === 0 && top.documentId &&
      (!documentId || documentId === top.documentId) && top.result);
    documentId = top.documentId;
    port.postMessage(top.result);
  }
  async function receive(msg) {
    if (!done && msg.kind === 'identity' && phase === 'identity') return checkIdentity(msg);
    if (!done && msg.kind === 'route' && ['route','review'].includes(phase)) {
      displayRoute(msg);
      if (!gmail && msg.matched)
        return finish('Profile matched', 'No request for this exact tab. Enable routing to see queued postings in this profile.');
      if (!gmail || msg.mailbox !== 'matched')
        return finish('No matching route', 'Use the correct Chrome profile or link its Gmail tab. No form was read.');
      finish('Gmail tab matched', 'This checks a visible account only, not mailbox permissions or employer sign-in.');
      await chrome.storage.session.set({ linked });
      return;
    }
    if (msg.kind === 'result') {
      const c = msg.coverage;
      const notes = {
        inspected: c && (c.route + ' · ' + c.controls + ' visible controls, ' + c.required + ' required, ' +
          c.invalidRequired + ' visibly incomplete or invalid, ' + c.files + ' file inputs. Counts only; dynamic sections may be missing.'),
        validated: 'All reviewed values and the PDF matched. Not sent.',
        filled: 'Values and PDF checked. Nothing was submitted. Review the page before requesting any further action.',
        reconcile: 'Look for an independent portal receipt. A recorded attempt is not a confirmation. Do not retry.',
      };
      return finish('Status: ' + msg.status, notes[msg.status] || 'Review the local campaign status before continuing.');
    }
    requireMatch(!done && msg.kind === phase);
    if (phase === 'review') {
      displayRoute(msg.route);
      action = msg.action;
      expiry = Date.parse(msg.expires);
      requireMatch(Object.hasOwn(labels, action) && msg.origin === origin && msg.urlKey === key &&
        msg.step === (action === 'inspect' ? 'inspect' : 'shape') && expiry > Date.now());
      show('task', labels[action]);
      show('posting', msg.company + ' · ' + msg.title);
      show('note', action === 'inspect' ? 'Count visible fields. No answers or account credentials are returned.' :
        'Review only this tab. Page headings, form text and field labels are checked locally. No answers will be written yet.');
      phase = 'click';
      prompt('Inspect fields', async () => {
        phase = ['inspect', 'scan'].includes(action) ? 'result' : 'confirm';
        await run({ step: msg.step, urlKey: key });
      });
    } else if (phase === 'confirm') {
      requireMatch(documentId && msg.action === action && new URL(msg.destination).origin === origin);
      const send = action === 'submit_application';
      rows([{ label: 'Destination', preview: msg.destination }, ...msg.rows]);
      show('note', send ? 'This is a real submission request. No automatic retry.' :
        action === 'fill_form' ? 'Filling can disclose information to this site, even before submission.' :
          'Compare each field and the attached PDF without changing this page.');
      phase = 'click';
      prompt(labels[action], async () => {
        requireMatch(Date.now() < expiry);
        steps = send ? ['check', 'send'] : action === 'fill_form' ? ['fill', 'check'] : ['check'];
        phase = 'control';
        port.postMessage(send ? 'submit-once' : 'approve');
      }, send);
    } else if (phase === 'control') {
      requireMatch(documentId && msg.until === expiry && steps.length && msg.step === steps.shift());
      phase = steps.length ? 'control' : 'result';
      await run(msg);
    } else stop();
  }
  port = chrome.runtime.connectNative('org.sprintflare.browser');
  port.onDisconnect.addListener(() => { void chrome.runtime.lastError; stop(); });
  port.onMessage.addListener(msg => { receive(msg).catch(stop); });
}
start().catch(stop);
