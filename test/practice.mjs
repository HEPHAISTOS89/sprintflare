import assert from 'node:assert/strict';
import { practicePages } from '../src/simulation/forms.mjs';
import { bindFormPage } from '../src/campaign/readback.mjs';
import { planFormWave } from '../src/campaign/form-wave.mjs';

function category({ type, required }) {
  if (type === 'checkbox') return required ? 'consent' : 'opt-in';
  return { file: 'document', email: 'contact', url: 'links' }[type] || 'answer';
}

// Fresh reads of settled controls. Do not copy values, labels or attachment
// lengths from the expected packet into the observed side of a comparison.
async function readPage(page) {
  const snapshot = await page.locator('main').evaluate(async (main) => {
    const controls = await Promise.all([...main.querySelectorAll('[data-question]')].map(async (box) => {
      const c = box.querySelector('input,select,textarea');
      const type = c.tagName === 'TEXTAREA' ? 'long' : c.tagName === 'SELECT' ? 'select' : c.type;
      const label = type === 'radio' ? box.querySelector('legend').innerText :
        c.hasAttribute('aria-labelledby') ? document.getElementById(c.getAttribute('aria-labelledby')).innerText :
        c.labels[0].childNodes[0].textContent;
      let values;
      if (type === 'file') {
        values = await Promise.all([...c.files].map((file) => new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(',')[1]);
          reader.onerror = () => reject(new Error('Unreadable attachment.'));
          reader.readAsDataURL(file);
        })));
      } else if (type === 'radio') values = [...box.querySelectorAll(':checked')].map((i) => i.value);
      else if (type === 'checkbox') values = c.checked ? [true] : [];
      else values = c.value === '' ? [] : [c.value];
      return { key: box.dataset.question, type, label, required: c.required, values };
    }));
    return { posting: main.dataset.posting, controls };
  });
  for (const c of snapshot.controls) {
    c.field = category(c);
    if (c.type === 'file') c.values = c.values.map((data) => Buffer.from(data, 'base64'));
  }
  return snapshot;
}

// Test-only Playwright driver. It accepts no destination, real file path,
// credentials or applicant. Inputs are fictional, from the examples directory.
export async function exercise(page, job, variant, fields, resume) {
  assert.equal(page.url(), 'about:blank');
  let filled = 0,
    preserved = 0,
    attachments = 0;
  const pages = practicePages(job, variant, fields);
  for (const [step, piece] of pages.entries()) {
    const controls = fields.slice(piece.first, pages[step + 1]?.first)
      .filter((f) => f.state !== 'inactive')
      .map((f) => ({
        key: String(f.index), label: f.label, type: f.type, required: f.required === true, field: category(f),
        values: f.state === 'attachment' ? [resume] : f.state === 'filled' ? [f.value] : [],
      }));
    const compare = bindFormPage({ posting: job.id, controls });
    await page.setContent(piece.html);
    assert.equal(page.url(), 'about:blank');
    assert.equal(await page.locator('main').getAttribute('data-posting'), job.id);
    assert.equal(await page.locator('form, a, script, [formaction]').count(), 0);
    assert.ok(await page.getByRole('button', { name: 'Cannot submit' }).isDisabled());
    const questions = page.locator('[data-question]');
    assert.equal(await questions.count(), piece.count);
    for (const box of await questions.all()) {
      const index = Number(await box.getAttribute('data-question'));
      const f = fields[index];
      const expected = job.fields[index];
      const input = box.locator('input,select,textarea').first();
      assert.equal(await input.evaluate((i) => i.required), expected.required === true);
      const label =
        expected.type === 'radio'
          ? await box.locator('legend').innerText()
          : await input.evaluate((e) =>
              e.getAttribute('aria-labelledby')
                ? document.getElementById(e.getAttribute('aria-labelledby')).innerText
                : e.labels?.[0]?.childNodes[0].textContent
            );
      assert.equal(label, f.label);
      if (f.state === 'filled') {
        if (f.type === 'checkbox') {
          assert.equal(f.required, true);
          assert.equal(f.value, true);
          await input.check();
          assert.ok(await input.isChecked());
        } else if (f.type === 'radio') {
          const choice = box.getByRole('radio', { name: f.value, exact: true });
          await choice.check();
          assert.ok(await choice.isChecked());
        } else {
          if (f.type === 'select') await input.selectOption({ label: f.value });
          else await input.fill(f.value);
          assert.equal(await input.inputValue(), f.value);
        }
        filled++;
      } else if (f.state === 'attachment') {
        await input.setInputFiles({ name: 'Example.pdf', mimeType: 'application/pdf', buffer: resume });
        assert.equal(await input.evaluate((e) => e.files[0].size), resume.length);
        const stored = await input.evaluate(
          (e) =>
            new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result.split(',')[1]);
              reader.onerror = () => reject(reader.error);
              reader.readAsDataURL(e.files[0]);
            })
        );
        assert.ok(
          Buffer.from(stored, 'base64').equals(resume),
          'The selected attachment must match this packet, not just its size.'
        );
        attachments++;
      } else {
        if (f.type === 'checkbox' || f.type === 'radio')
          assert.equal(await box.locator(':checked').count(), 0);
        else assert.equal(await input.inputValue(), '');
        preserved++;
      }
    }
    // Compare the entire settled page after blur. Immediate reads do not
    // catch values silently reset by focus changes or a mismatched tab.
    await page.locator('main').click({ position: { x: 1, y: 1 } });
    assert.equal(await page.locator('main').getAttribute('data-posting'), job.id);
    const snapshot = compare(await readPage(page));
    const wave = planFormWave({
      transport: 'shared-focus',
      items: [{ id: job.id, tab: 1, access: 'public', phase: 'review', ...snapshot }],
    });
    const issue = wave.held[0]?.reason || wave.next[0]?.differences?.join(', ');
    assert.equal(wave.authorized, false);
    if (controls.some((c) => c.required && !c.values.length)) {
      assert.equal(wave.held[0]?.reason, 'required');
      for (const row of snapshot.readback) assert.deepEqual(row.observed, row.expected);
    } else assert.equal(wave.next[0]?.action, 'review-only', 'Settled form mismatch: ' + issue);
  }
  return { pages: pages.length, filled, preserved, attachments };
}
