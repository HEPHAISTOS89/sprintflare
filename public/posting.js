import { el, div, button, icon, confirm, title } from './dom.js';
import { reviewList } from './review.js';

// The empty state is also the handoff from first-use profile review. No
// terminal, JSON file or extension is required for a first opportunity.
export function firstPosting(add) {
  const prompt = el(
    'blockquote',
    '',
    '“Use my Sprintflare criteria to find three roles from sources you’re allowed to read. Tell me which details still need checking. Don’t apply.”'
  );
  return div(
    'scroll start-posting',
    div(
      'start-column',
      icon('jobs', 32),
      el('h2', '', 'Start your shortlist'),
      el(
        'p',
        'intro',
        'Save one public posting to compare it with your profile. Sprintflare will check the requirements and show what’s missing.'
      ),
      button('Add a posting', 'primary', add, 'add'),
      el('h3', '', 'Prefer to ask your agent?'),
      prompt,
      el(
        'p',
        'sub',
        'Your agent needs a permitted source and import access to add roles directly. This workspace stays local. No employer is contacted.'
      )
    )
  );
}

export function postingEditor({ request, saved }, item) {
  const modal = el('dialog', 'posting');
  const heading = el('h2', '', item ? 'Check this lead' : 'Add a posting');
  heading.id = 'posting-heading';
  heading.tabIndex = -1;
  modal.setAttribute('aria-labelledby', heading.id);
  const message = el('p', 'posting-error');
  message.setAttribute('role', 'alert');
  message.hidden = true;
  let changed = false,
    waiting = false;
  const close = () => {
    if (waiting) return;
    if (!changed) return modal.close();
    confirm('Discard this posting?', 'These local edits haven’t been saved.', 'Discard edits', () =>
      modal.close()
    );
  };
  modal.oncancel = (e) => {
    e.preventDefault();
    close();
  };
  modal.onclose = () => modal.remove();
  const form = el('form', 'posting-fields');
  form.autocomplete = 'off';
  form.oninput = () => {
    changed = true;
    message.hidden = true;
  };
  const field = (name, label, value = '', placeholder = '', max = 380) => {
    const input = el(name === 'description' ? 'textarea' : 'input', 'field');
    input.required = name !== 'location';
    input.name = name;
    input.maxLength = max;
    input.placeholder = placeholder;
    input.spellcheck = false;
    if (name === 'url') input.type = 'url';
    if (name === 'description') {
      input.rows = 5;
      input.minLength = 32;
    }
    input.value = value;
    input.readOnly = !!item && ['title', 'company', 'url'].includes(name);
    const line = el('label', '', label, input);
    return line;
  };
  const checked = el('input');
  checked.type = 'checkbox';
  checked.required = !!item;
  const preview = el('button', 'primary', 'Preview fit');
  preview.type = 'submit';
  const help = el(
    'p',
    'sub',
    item
      ? 'Compare the details with the employer’s posting. If it’s closed or belongs to another role, cancel and set the lead aside.'
      : 'Paste a public listing, not a private invitation or sign-in link. The link is saved for reference and is never opened here.'
  );
  const buttons = div('posting-actions', button('Cancel', 'secondary', close), preview);
  form.append(
    help,
    div(
      'posting-pair',
      field('title', 'Job title', item?.title),
      field('company', 'Employer', item?.company)
    ),
    field('url', 'Public posting link', item?.publicUrl, 'https://…', 3072),
    field('location', 'Location (optional)', item?.location),
    field(
      'description',
      'Posting text',
      item?.description,
      'Include responsibilities and requirements. At least 32 characters.',
      20000
    ),
    el(
      'label',
      'posting-check',
      checked,
      el(
        'span',
        '',
        'I checked the employer’s listing and this exact role is open.',
        item ? null : el('small', 'sub', 'If unsure, leave unchecked to keep it as a lead.')
      )
    ),
    buttons
  );
  const body = div('posting-body', form);
  const dismiss = button('', 'gallery-close', close, 'cross');
  dismiss.setAttribute('aria-label', 'Close posting');
  modal.append(div('between', heading, dismiss), message, body);
  document.body.append(modal);
  modal.showModal();
  function reset() {
    modal.scrollTop = 0;
    message.hidden = true;
    heading.focus();
  }
  function error(e) {
    message.textContent = e.message;
    message.hidden = false;
    message.scrollIntoView({ block: 'nearest' });
  }
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (waiting) return;
    const posting = {
      ...Object.fromEntries(new FormData(form)),
      ...(item ? { id: item.id } : {}),
      checkedOpen: checked.checked,
    };
    waiting = true;
    form.inert = true;
    try {
      const result = await (await request('preview-posting', { posting })).json();
      changed = true;
      showPreview(result, posting);
    } catch (e) {
      error(e);
    } finally {
      form.inert = false;
      waiting = false;
    }
  };
  function showPreview(result, posting) {
    const back = button('Edit', 'secondary', () => {
      if (waiting) return;
      heading.textContent = item ? 'Check this lead' : 'Add a posting';
      body.replaceChildren(form);
      reset();
    });
    const save = button(
      item ? 'Update lead' : result.checkedOpen ? 'Save posting' : 'Keep as lead',
      'primary',
      async () => {
        if (waiting) return;
        waiting = true;
        save.disabled = true;
        try {
          const reply = await (
            await request('save-posting', { posting, stamp: result.stamp, approved: true })
          ).json();
          modal.close();
          await saved(reply);
        } catch (e) {
          error(e);
        } finally {
          waiting = false;
          save.disabled = false;
        }
      }
    );
    heading.textContent = 'Review before saving';
    const state =
      {
        'verify-attempt': 'Verify previous attempt',
        'already-applied': 'Reported applied',
        handoff: 'Needs your attention',
        prepared: 'Eligible for a draft',
        researched: 'Research only',
        rehearsed: 'Eligible for a local rehearsal',
        review: 'To review',
        skip: 'Set aside',
      }[result.status] || title(result.status);
    const info = div(
      'posting-preview',
      el('h3', '', result.title),
      el('p', 'sub', [result.company, result.location].filter(Boolean).join(' · ')),
      el('p', 'sub', result.url),
      div(
        'step',
        el('b', '', state),
        result.reason ? el('p', '', result.reason) : null,
        result.supported.length ? el('p', '', 'Supported skills: ' + result.supported.join(', ')) : null,
        result.missing.length ? el('p', '', 'Evidence needed: ' + result.missing.join(', ')) : null
      ),
      el(
        'p',
        '',
        result.checkedOpen
          ? 'Open according to your check. This is a local record, not a submission.'
          : 'Unverified lead. No assumption that the employer is hiring.'
      ),
      el('h3', '', 'Posting text'),
      el('p', 'posting-copy', result.description)
    );
    if (result.retained && Object.keys(result.retained).length)
      info.append(el('h3', '', 'Also check these retained details'), reviewList(result.retained));
    info.append(div('posting-actions', back, save));
    body.replaceChildren(info);
    reset();
  }
}
