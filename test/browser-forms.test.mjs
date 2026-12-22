import test from 'node:test';
import assert from 'node:assert/strict';
import { launchLocalBrowser, isolated } from './browser.mjs';
import { exercise } from './practice.mjs';
import { PROVIDERS } from '../src/discovery/boards.mjs';
import { exampleJob, sample, demoPolicy } from '../src/simulation/fixtures.mjs';
import { decisionFor, resolveFields } from '../src/campaign/questions.mjs';
import { renderResume } from '../src/resume/pdf.mjs';
import { evaluate } from '../src/campaign/evaluate.mjs';

test('settled form rejects a different attachment with the same name and length after blur', async (t) => {
  const browser = await launchLocalBrowser();
  t.after(() => browser.close());
  const { context, page, refused, errors } = await isolated(browser);
  try {
    const job = exampleJob(0, { changes: { fields: [{ label: 'Resume', type: 'file', required: true }] } });
    const plan = resolveFields(job, sample(), demoPolicy());
    assert.equal(plan[0].state, 'attachment');
    const load = page.setContent.bind(page);
    t.mock.method(page, 'setContent', async (html) => {
      await load(html);
      await page.locator('input[type=file]').evaluate((input) => {
        input.addEventListener('change', () => input.focus(), { once: true });
        input.addEventListener('blur', () => {
          const file = input.files[0];
          const transfer = new DataTransfer();
          transfer.items.add(new File([new Uint8Array(file.size)], file.name, { type: file.type }));
          input.files = transfer.files;
          input.dataset.swapped = 'yes';
        }, { once: true });
      });
    });
    const approved = Buffer.from('Fictional packet for this listing');
    const failure = await exercise(page, job, 'custom', plan, approved).then(() => null, (e) => e);
    assert.equal(await page.locator('input[type=file]').getAttribute('data-swapped'), 'yes');
    assert.match(failure?.message || 'replacement went undetected', /settled form.*document/i);
    assert.deepEqual([refused, errors], [[], []]);
  } finally {
    await context.close();
  }
});

test('website controls: four URL inputs settle without duplicate links or disclosures to unrelated slots', async (t) => {
  const browser = await launchLocalBrowser();
  t.after(() => browser.close());
  const { context, page, refused, errors } = await isolated(browser);
  try {
    const profile = sample();
    profile.preferences.optionalFields = 'useful-links';
    const fields = ['Website', 'Relevant website', 'GitHub', 'Current employer website'].map((label, i) =>
      ({ label, type: 'url', required: i === 1 || i === 2 }));
    const job = exampleJob(0, { changes: { fields } });
    const plan = resolveFields(job, profile, demoPolicy());
    assert.deepEqual(plan.map((f) => f.value), [undefined, profile.links.portfolio, profile.links.github, undefined]);
    assert.deepEqual(plan.map((f) => f.state), ['skipped', 'filled', 'filled', 'skipped']);
    const done = await exercise(page, job, 'custom', plan);
    assert.equal(done.filled, 2);
    assert.equal(done.preserved, 2);
    const wrong = exampleJob(0, { changes: { fields: [{ label: 'Name', type: 'url', required: true }] } });
    assert.equal(resolveFields(wrong, profile, demoPolicy())[0].state, 'manual');
    assert.deepEqual([refused, errors], [[], []]);
  } finally {
    await context.close();
  }
});
test('isolated browser rehearsals: typed values survive reordering and hidden external effects are denied', async (t) => {
  const browser = await launchLocalBrowser();
  t.after(() => browser.close());
  const profile = sample(),
    rules = demoPolicy();
  const pdf = await renderResume(profile, evaluate(exampleJob(), profile, rules));
  for (const [i, provider] of [...PROVIDERS, 'custom'].entries()) {
    await t.test(provider + '-labelled synthetic layout (not a live portal)', async () => {
      const { context, page, refused, errors } = await isolated(browser);
      try {
        const job = exampleJob(i);
        const asks = resolveFields(job, profile, rules);
        const decisions = asks
          .filter((q) => q.question)
          .map((q) => decisionFor(q.question, q.question.kind === 'authorization'));
        const fields = resolveFields(job, profile, rules, { decisions });
        const done = await exercise(page, job, provider, fields, pdf.pdf);
        assert.equal(done.filled, 4);
        assert.equal(done.preserved, 3);
        assert.equal(done.attachments, 1);
        assert.ok(done.pages >= 1 && done.pages <= 3);
        assert.equal(page.url(), 'about:blank');
        assert.deepEqual(refused, []);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });
  }
  await t.test(
    'a custom portal reveals and withdraws two conditional controls after changed answers',
    async () => {
      const { context, page, refused, errors } = await isolated(browser);
      try {
        const fields = [
          {
            type: 'select',
            label: 'Would you consider relocation?',
            options: ['Yes', 'No'],
            required: true,
          },
          {
            type: 'number',
            label: 'Total years of professional experience',
            required: true,
            when: { field: 0, equals: 'Yes' },
          },
          {
            type: 'text',
            label: 'Employer name',
            group: { kind: 'employment', index: 0 },
            required: true,
            when: { field: 1, equals: String(profile.experienceYears) },
          },
          { type: 'checkbox', label: 'Send updates', required: false },
        ];
        const job = exampleJob(0, { changes: { fields } });
        const first = resolveFields(job, profile, rules);
        await exercise(page, job, 'custom', first, pdf.pdf);
        assert.equal(await page.locator('[data-question]').count(), 2);
        for (const value of [true, false, true]) {
          const decision = decisionFor(first[0].question, value);
          const next = resolveFields(job, profile, rules, { decisions: [decision] });
          const stats = await exercise(page, job, 'custom', next, pdf.pdf);
          assert.equal(stats.filled, value ? 3 : 1);
          assert.equal(stats.preserved, 1);
          assert.equal(await page.locator('[data-question]').count(), value ? 4 : 2);
          if (value) assert.equal(await page.getByLabel('Employer name').inputValue(), 'Lumen Ferry');
          assert.equal(await page.locator('input:checked').count(), 0);
        }
        assert.deepEqual(refused, []);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    }
  );
  await t.test('mandatory notices, unknown answers and optional boxes are left alone', async () => {
    const { context, page, refused, errors } = await isolated(browser);
    try {
      const extra = [
        { label: 'Are you willing to relocate to Austin?', type: 'checkbox', required: true },
        { label: 'I agree to the terms', type: 'checkbox', required: true },
        { label: 'Reason for applying', type: 'long', required: true },
        { label: 'Graduation date', type: 'date', required: true },
        { label: 'Total years of work experience', type: 'number', required: true },
      ];
      const job = exampleJob(0, { changes: { fields: exampleJob().fields.concat(extra) } });
      const relocate = resolveFields(job, profile, rules).find((f) => f.question?.kind === 'relocation');
      const staged = resolveFields(job, profile, rules, {
        decisions: [decisionFor(relocate.question, true)],
      });
      const done = await exercise(page, job, 'workday', staged, pdf.pdf);
      assert.equal(done.filled, 5);
      assert.equal(done.preserved, 7);
      assert.equal(done.attachments, 1);
      assert.deepEqual(refused, []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
});
