import { assert } from '../common/safety.mjs';
import { PROVIDERS } from '../discovery/boards.mjs';

const escape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
function control(f, i, layout) {
  const id = 'f' + i,
    req = f.required === true ? ' required' : '',
    max = f.limit ? ' maxlength="' + f.limit + '"' : '';
  const label = escape(f.label);
  const attrs = ' id="' + id + '" name="' + id + '"' + req + max;
  let html;
  if (f.type === 'radio') {
    html =
      '<fieldset><legend>' +
      label +
      '</legend>' +
      f.options
        .map(
          (o) =>
            '<label><input name="' +
            id +
            '" type="radio" value="' +
            escape(o) +
            '"' +
            req +
            '>' +
            escape(o) +
            '</label>'
        )
        .join('') +
      '</fieldset>';
  } else {
    if (f.type === 'select')
      html =
        '<select' +
        attrs +
        '><option value="">Choose</option>' +
        f.options.map((o) => '<option>' + escape(o) + '</option>').join('') +
        '</select>';
    else if (f.type === 'long') html = '<textarea' + attrs + '></textarea>';
    else html = '<input type="' + escape(f.type) + '"' + attrs + '>';
    if (layout === 0) html = '<label for="' + id + '">' + label + '</label>' + html;
    if (layout === 1) html = '<label>' + label + html + '</label>';
    if (layout === 2)
      html =
        '<div id="label' +
        i +
        '">' +
        label +
        '</div>' +
        html.replace(' id="f', ' aria-labelledby="label' + i + '" id="f');
  }
  return '<div data-question="' + i + '">' + html + '</div>';
}
// These are controlled practice fixtures, not copied ATS screens or selectors.
// They contain no <form> action, JavaScript, images or navigable URL.
export function practicePages(job, variant = 'greenhouse', plan = null) {
  assert(
    job.synthetic === true && new URL(job.url).hostname.endsWith('.invalid') && !job.warnings.length,
    'Only trusted fictional job fixtures can be practiced.'
  );
  const n = [...PROVIDERS, 'custom'].indexOf(variant);
  if (plan)
    assert(
      plan.length === job.fields.length && plan.every((f, i) => f.index === i),
      'A practice plan must match the field snapshot.'
    );
  assert(n >= 0, 'Unknown exercise layout.');
  const steps = variant === 'custom' ? 1 : 1 + (n % 3),
    size = Math.ceil(job.fields.length / steps);
  assert(size > 0, 'An exercise needs fields.');
  const pages = [];
  for (let first = 0; first < job.fields.length; first += size) {
    const controls = job.fields.slice(first, first + size).flatMap((f, i) => {
      if (f.when && (!plan || plan[first + i].state === 'inactive')) return [];
      return [control(f, first + i, (n + i) % 3)];
    });
    if (!controls.length) continue;
    if (n % 2) controls.reverse();
    const html =
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; form-action \'none\'; base-uri \'none\'"><title>Offline rehearsal</title></head>' +
      '<body><main data-posting="' + escape(job.id) + '"><h1>Practice only</h1><p>' +
      escape(job.title) +
      '</p>' +
      controls.join('') +
      '<button type="button" disabled>Cannot submit</button></main></body></html>';
    pages.push({ first, count: controls.length, html });
  }
  return pages;
}
