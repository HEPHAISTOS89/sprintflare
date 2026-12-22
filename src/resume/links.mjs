import { assert, cleanPublicUrl, fold } from '../common/safety.mjs';

// Documents are portable: links are inert HTTPS references to an explicitly
// approved destination. No resolver, analytics, URL shortener or HTTP request.
export function destination(input) {
  assert(
    typeof input === 'string' && input.length <= 1024 && !/[\s<>"\\\u0000-\u001f\u007f]/u.test(input),
    'Check the resume link.'
  );
  const target = cleanPublicUrl(input);
  assert(
    new URL(input).href === target && !new URL(target).search && !/%(?:00|0a|0d)/i.test(target),
    'Use an approved, direct HTTPS link without query parameters or fragments.'
  );
  return target;
}
export const orderedLinks = (preferred = []) => [
  ...new Set([...preferred, 'portfolio', 'github', 'linkedin']),
];
export function contactLinks(links, avoid, preferred) {
  const seen = new Set(),
    out = [];
  for (const kind of orderedLinks(preferred)) {
    const input = links?.[kind];
    if (!input || avoid(input)) continue;
    const href = destination(input),
      host = new URL(href).hostname;
    const label =
      kind === 'github'
        ? /^(?:www\.)?github\.com$/.test(host)
          ? 'GitHub'
          : 'Code'
        : kind === 'linkedin'
          ? /^(?:[a-z]{2,3}\.)?linkedin\.com$/.test(host)
            ? 'LinkedIn'
            : 'Profile'
          : 'Portfolio';
    if (!seen.has(href) && !avoid(label)) out.push({ label, href });
    seen.add(href);
  }
  return out;
}
// Do not silently delete a fact or change a claim to fix a pasted URL.
export function checkVisibleText(text) {
  const s = fold(text);
  // Do not count an email domain, abbreviations or stack names such as
  // Node.js as visible web links. A naked long host still needs a label.
  const hosts = s.matchAll(
    /(?<![\p{L}\p{N}_.@-])((?:[\p{L}\p{N}-]+\.)+[\p{L}]{2,63})(?=$|[^\p{L}\p{N}-])/giu
  );
  const printed = [...hosts].some(
    (m) => m[1].length >= 18 || /^[/?#]/.test(s.slice(m.index + m[0].length))
  );
  assert(
    !printed && !/(?:\b[a-z][a-z0-9+.-]*:\/\/|(?<![\p{L}\p{N}_.@-])www\.)/iu.test(s),
    'Move pasted URLs into profile.links or the entry URL. Resume links need a short label.'
  );
}
export function checkAnnotations(annotations, expected, height) {
  assert(annotations.length === expected.length, 'Unexpected or missing resume link.');
  const remaining = expected.slice();
  for (const a of annotations) {
    assert(
      a.subtype === 'Link' &&
        a.url &&
        !a.dest &&
        !a.action &&
        !a.actions &&
        !a.attachment &&
        !a.resetForm &&
        !a.setOCGState,
      'Unexpected interactive content in PDF.'
    );
    const n = remaining.findIndex(({ href, x, y, width, height: h }) => {
      const bounds = [x, height - y - h, x + width, height - y];
      return (
        href === a.url &&
        destination(a.url) === href &&
        a.rect?.length === 4 &&
        a.rect.every((v, i) => Math.abs(v - bounds[i]) < 0.1)
      );
    });
    assert(n !== -1, 'A resume link differs from the approved destination or label area.');
    remaining.splice(n, 1);
  }
}
