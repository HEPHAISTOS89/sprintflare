import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

export async function launchLocalBrowser() {
  const explicit = process.env.SPRINTFLARE_CHROMIUM;
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ];
  const executablePath = explicit || candidates.find((f) => existsSync(f)) || undefined;
  return chromium.launch({
    headless: true,
    executablePath,
    args: [
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--no-first-run',
      '--disable-default-apps',
      '--disable-extensions',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    ],
  });
}
export async function isolated(browser, { origin, viewport = { width: 1376, height: 900 } } = {}) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block', locale: 'en-US' });
  const refused = [],
    errors = [];
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (origin && url.origin === origin && url.protocol === 'http:') return route.continue();
    refused.push(url.origin);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (entry) => {
    if (entry.type() === 'error') errors.push(entry.text().slice(0, 75));
  });
  return { page, context, refused, errors };
}
