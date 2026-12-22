// A public endpoint is not a visibility decision. An explicit negative on
// either the index or a detail page is stronger than the other page.
export function disclosed(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
  for (const key of ['active', 'isActive', 'isListed', 'isPublished', 'isVisible', 'isPublic', 'is_visible'])
    if (key in row && row[key] !== true) return false;
  for (const key of [
    'internal',
    'isInternal',
    'private',
    'isPrivate',
    'isHidden',
    'archived',
    'isClosed',
    'isArchived',
  ])
    if (key in row && row[key] !== false) return false;
  return ![row.visibility, row.status, row.state, row.postingStatus].some(
    (value) =>
      typeof value === 'string' &&
      /^(?:closed|hidden|draft|deleted|internal(?:[_ -]only)?|private|confidential|unpublished|archived|expired|inactive|unlisted|removed|withdrawn|filled|cancelled|canceled|disabled)$/i.test(
        value.trim()
      )
  );
}
export function publicRows(provider, doc, failures) {
  const slot = provider === 'lever' ? null : provider === 'smartrecruiters' ? 'content' : 'jobs';
  const input = slot ? doc?.[slot] : doc;
  if (!Array.isArray(input)) return { doc, hidden: 0 };
  const title = { lever: 'text', smartrecruiters: 'name' }[provider] || 'title';
  const link = { greenhouse: 'absolute_url', ashby: 'jobUrl', lever: 'hostedUrl' }[provider];
  let hidden = 0;
  const rows = input.filter((row, index) => {
    try {
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error();
      if (!disclosed(row)) {
        hidden++;
        return false;
      }
      if (typeof row[title] !== 'string' || !row[title].trim()) throw Error();
      if (link) {
        if (typeof row[link] !== 'string') throw Error();
        const url = new URL(row[link]);
        if (url.protocol !== 'https:' || url.password || url.username || url.port) throw Error();
        const official =
          provider === 'greenhouse' && /^(?:job-boards|boards)\.greenhouse\.io$/.test(url.hostname);
        const ref = official
          ? url.pathname.match(/^\/[^/]+\/jobs\/(\d+)\/?$/)?.[1]
          : (provider === 'lever' && url.hostname === 'jobs.lever.co') ||
              (provider === 'ashby' && url.hostname === 'jobs.ashbyhq.com')
            ? url.pathname.match(/^\/[^/]+\/([^/]+)\/?$/)?.[1]
            : null;
        if (ref && row.id != null && String(row.id) !== ref) throw Error();
      }
      if (provider === 'greenhouse' && row.content != null && typeof row.content !== 'string') throw Error();
      return true;
    } catch {
      failures.push({ index, reason: 'Rejected malformed or mismatched public row' });
      return false;
    }
  });
  return { doc: slot ? { ...doc, [slot]: rows } : rows, hidden };
}
