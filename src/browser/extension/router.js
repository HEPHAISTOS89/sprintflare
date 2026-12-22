// One visible, user-opened tab per willing profile. No hidden worker,
// persistent identity, browser directory scan or inbox access.
import { primaryProof, checkTab } from './identity.js';

const el = id => document.getElementById(id);
const show = (id, s) => { el(id).textContent = s; };
const until = Date.now() + 1800000;
let timer, online = true, port, tag;
function stop(reason) {
  if (!online) return;
  online = false;
  clearTimeout(timer);
  port?.disconnect();
  el('stop').disabled = el('next').hidden = true;
  show('task', 'Routing stopped');
  show('posting', '');
  show('site', '');
  show('note', reason);
}
el('stop').onclick = () => stop('Close this tab. No further checks will run.');
window.addEventListener('pagehide', () => stop('Tab closed.'));
const fail = () => stop('Check the approved profile, local host and selected Gmail tab.');
async function route(nonce) {
  const { linked } = await chrome.storage.session.get('linked');
  const primary = await primaryProof(nonce);
  const mailbox = linked && Date.now() < linked.until ? await checkTab(linked.tab, nonce).catch(() => null) : null;
  return { primary, mailbox, urlKey: null, tag };
}
function refresh(open) {
  if (!online || Date.now() >= until) return stop('The 30 minute routing session ended.');
  let nonce, proof, finished = false;
  const connection = port = chrome.runtime.connectNative('org.sprintflare.browser');
  connection.onDisconnect.addListener(() => {
    void chrome.runtime.lastError;
    if (!finished && online) fail();
  });
  connection.onMessage.addListener(async msg => {
    try {
      if (!online || connection !== port) return;
      if (msg.kind === 'identity' && !nonce) {
        nonce = msg.nonce;
        proof = await route(nonce);
        if (online && Date.now() < until) connection.postMessage(proof);
        else stop('Session ended.');
        return;
      }
      if (!proof || msg.kind !== 'route') return fail();
      finished = true;
      connection.disconnect();
      show('identity', 'Primary account: ' + msg.primary + ' · Gmail tab: ' + msg.mailbox);
      if (!msg.matched) return stop('This profile does not match. No posting or form data was requested.');
      document.title = 'Sprintflare · ' + tag + (msg.next ? ' · Ready' : '');
      show('task', msg.next ? 'Posting ready for review' : 'Waiting for a request');
      show('posting', msg.next ? msg.next.company + ' · ' + msg.next.title : '');
      show('note', 'Leave this tab open to check local requests until ' + new Date(until).toLocaleTimeString() +
        '. Close it to stop. Each action needs separate review in the extension.');
      el('next').hidden = !msg.next;
      show('site', msg.next ? new URL(msg.next.url).href : '');
      el('next').disabled = false;
      el('next').onclick = event => {
        if (!event.isTrusted || !online || !msg.next) return;
        el('next').disabled = true;
        clearTimeout(timer);
        refresh(msg.next);
      };
      if (open && msg.next && open.url === msg.next.url && open.expires === msg.next.expires &&
          Date.now() < Math.min(until, Date.parse(msg.next.expires))) {
        const url = new URL(msg.next.url);
        if (url.protocol !== 'https:' || url.username || url.password) return fail();
        await chrome.tabs.create({ url: url.href });
      }
      timer = setTimeout(refresh, Math.min(30000, Math.max(0, until - Date.now())));
    } catch { fail(); }
  });
}
async function start() {
  const cached = (await chrome.storage.session.get('tag')).tag;
  tag = cached || crypto.randomUUID().slice(0, 8);
  if (!cached) await chrome.storage.session.set({ tag });
  show('tag', 'Chrome · ' + tag);
  refresh();
}
start().catch(fail);
