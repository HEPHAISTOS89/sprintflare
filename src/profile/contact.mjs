// Address evidence, not authorization. No alias folding, dot stripping or
// provider guessing. Reject multiple distinct addresses, including references.
export function contactEvidence(text, approved) {
  const matches = String(text).match(/[a-z0-9.!#$%&'*+/=?^_{}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi) || [];
  const addresses = new Set(matches.map(x => x.toLowerCase()));
  const count = addresses.size;
  const status = !count ? 'missing' : count !== 1 ? 'ambiguous' : !approved ? 'unconfirmed' :
    addresses.has(approved.trim().toLowerCase()) ? 'matched' : 'different';
  return { count, status };
}

export async function checkResumeContact(bytes, approved) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: Uint8Array.from(bytes), isEvalSupported: false,
    disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  try {
    const pdf = await task.promise;
    if (pdf.numPages < 1 || pdf.numPages > 15) return { count: 0, status: 'unsupported' };
    const lines = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const content = await (await pdf.getPage(p)).getTextContent();
      lines.push(content.items.map(item => (item.str || '') + (item.hasEOL ? '\n' : '')).join(''));
    }
    return contactEvidence(lines.join('\n'), approved);
  } finally { await task.destroy(); }
}
