import assert from 'node:assert/strict';
import { practicePages } from '../src/simulation/forms.mjs';

// Test-only Playwright driver. It accepts no destination, real file path,
// credentials or applicant. Inputs are fictional, from the examples directory.
export async function exercise(page, job, variant, fields, resume) {
  assert.equal(page.url(), 'about:blank');
  let filled = 0,
    preserved = 0,
    attachments = 0;
  const pages = practicePages(job, variant, fields);
  for (const piece of pages) {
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
    const settled = await questions.evaluateAll((boxes) => boxes.map((box) => {
      const c = box.querySelector('input,select,textarea');
      const value = c.type === 'file' ? c.files[0]?.size :
        c.type === 'radio' ? box.querySelector(':checked')?.value :
        c.type === 'checkbox' ? c.checked : c.value;
      return { index: Number(box.dataset.question), value };
    }));
    assert.equal(settled.length, piece.count);
    for (const { index, value } of settled) {
      const f = fields[index];
      if (f.state === 'filled') assert.equal(value, f.value);
      else if (f.state === 'attachment') assert.equal(value, resume.length);
      else assert.ok(value === undefined || value === false || value === '');
    }
  }
  return { pages: pages.length, filled, preserved, attachments };
}
