// Sprintflare adapter, NOT the upstream transport. There is no ambient network
// fallback: only callbacks supplied by the board broker can access a URL.
// Do not forward provider headers, credentials or retry on restricted responses.
export const BROWSER_LIKE_USER_AGENT = 'Sprintflare/0.1 (public listing reader)';
export const isRetryableError = () => false;
export const isCloudflareChallenge = () => false;
export const parseRetryAfterMs = () => null;
export const fetchJsonWithRetry = (ctx, url, opts) => ctx.fetchJson(url, opts);
export const fetchTextWithRetry = (ctx, url, opts) => ctx.fetchText(url, opts);
export const fetchTextStream = async () => { throw new Error('Streaming unavailable in the board broker.'); };
export const providerInfo = (ctx, msg) => ctx?.info?.(msg);
export const sleep = async (ms, ctx) => { if (!ctx?.offline) await new Promise(r => setTimeout(r, Math.min(2000,ms))); };
export function createKeyedLimiter() {
  let queue = Promise.resolve();
  return {run(_key, fn) {
    const work = queue.then(fn);
    queue = work.catch(() => {});
    return work;
  }};
}
