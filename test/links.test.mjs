import test from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { readFileSync } from 'node:fs';
import { sample, exampleJob, demoPolicy } from '../src/simulation/fixtures.mjs';
import { evaluate } from '../src/campaign/evaluate.mjs';
import { candidate } from '../src/profile/schema.mjs';
import { intake } from '../src/profile/intake.mjs';
import { renderResume, verifyDocument } from '../src/resume/pdf.mjs';
import { planResume } from '../src/resume/pdf.mjs';
import { editableResume } from '../src/resume/packet.mjs';
import { temp, write, setup } from './support.mjs';

function linked(style = 'technical') {
  const p = sample();
  p.preferences.includeOptionalLinks = true;
  p.preferences.style = style;
  p.links = {
    portfolio: 'https://profile.example.org/' + 'portfolio-section/'.repeat(18) + 'projects',
    github: 'https://github.com/example-resume',
    linkedin: 'https://www.linkedin.com/in/example-person',
  };
  p.entries.find((e) => e.id === 'switchyard').url =
    'https://code.example.org/showcase/(switchyard)/r%C3%A9sum%C3%A9';
  return candidate(p);
}
const fit = (p) => evaluate(exampleJob(), p, demoPolicy());
for (const style of ['technical', 'classic', 'editorial']) {
  test(
    'embedded links: ' + style + ' labels round-trip through the PDF and editable resume, not visible URLs',
    async (t) => {
      const profile = linked(style);
      const { dir, w, jobs } = setup(t, { profile });
      const { path, report } = await w.resume(jobs[0].id);
      assert.equal(report.pages, 1);
      assert.equal(report.verifiedLinks, 4);
      assert.equal(report.noVisibleUrls, true);
      const md = join(dirname(path), 'Resume.md');
      const packet = readFileSync(md, 'utf8');
      const targets = {
        Portfolio: profile.links.portfolio,
        GitHub: profile.links.github,
        LinkedIn: profile.links.linkedin,
        Switchyard: profile.entries.find((e) => e.id === 'switchyard').url,
      };
      for (const [label, href] of Object.entries(targets))
        assert.ok(packet.includes('[' + label + '](<' + href + '>)'));
      for (const file of [path, md]) {
        const privateRead = await intake(file, { includeText: true });
        assert.deepEqual(privateRead.links, { count: 4, withheld: 0 });
        assert.deepEqual(Object.fromEntries(privateRead.linkHints.map((l) => [l.label, l.href])), targets);
        if (file === path)
          assert.doesNotMatch(
            privateRead.lines.join(' '),
            /https:|portfolio-section|github\.com|linkedin\.com|code\.example/
          );
        const summary = await intake(file);
        assert.doesNotMatch(JSON.stringify(summary), /portfolio-section|https:/);
      }
      assert.ok(dir);
    }
  );
}
test('link positions and exact targets are verified, not merely counted', async () => {
  const p = linked();
  const { pdf, text } = await renderResume(p, fit(p));
  const { layout, doc } = planResume(p, fit(p));
  doc.end();
  await assert.rejects(verifyDocument(pdf, text), /resume link/);
  for (const patch of [{ href: 'https://different.example.org/' }, { x: layout.links[0].x + 2 }]) {
    const links = structuredClone(layout.links);
    Object.assign(links[0], patch);
    await assert.rejects(verifyDocument(pdf, text, links), /label area/);
  }
});
test('no inline URLs in copy, no short label concealing private or disallowed targets, and no opt-in by default', async () => {
  const p = linked();
  const profile = structuredClone(p);
  profile.preferences.includeOptionalLinks = false;
  const plain = await renderResume(profile, fit(profile));
  assert.equal(plain.report.verifiedLinks, 0);
  assert.doesNotMatch(editableResume(plain.content), /https:/);
  p.preferences.avoid = ['portfolio-section', 'code.example.org'];
  const limited = await renderResume(p, fit(p));
  assert.equal(limited.report.verifiedLinks, 2);
  assert.doesNotMatch(editableResume(limited.content), /portfolio-section|code\.example/);
  for (const value of [
    'https://example.org/reports',
    'www.example.org',
    'example.org/docs/this-long-path',
    'long-portfolio-name.vercel.app',
    'my-career-portfolio.example',
    'example.org?cv=1',
    '[example.org/]',
  ]) {
    p.summary = 'Find my work at ' + value;
    await assert.rejects(renderResume(p, fit(p)), /pasted URLs/);
  }
  for (const bad of [
    'javascript:alert()',
    'https://example.org/?id=abc',
    'https://example.org/path#token',
    'file:///hidden',
    'http://example.org',
  ]) {
    const person = linked();
    person.links.portfolio = bad;
    assert.throws(() => candidate(person), /profile/);
  }
});
test('an email domain and technologies are not treated as web links', async () => {
  const p = linked();
  p.email = 'name@a-very-long-university-domain.example';
  p.summary = 'Built the scheduling service with Node.js and the client with Next.js.';
  const out = await renderResume(candidate(p), fit(p));
  assert.ok(out.report.noVisibleUrls && out.text.includes(p.email));
});
test('private intake withholds unsafe Markdown links instead of opening or promoting them', async (t) => {
  const file = write(
    join(temp(t), 'profile.md'),
    'Career profile. Here is a portfolio. [Portfolio](<https://example.org/?campaign=xyz>)'
  );
  const hints = await intake(file, { includeText: true });
  assert.deepEqual(hints.links, { count: 0, withheld: 1 });
  assert.equal(hints.status, 'unreviewed');
});
