// Sprintflare only imports the non-classic SuccessFactors format.
export function isClassicCareerUrl(raw) {
  try { return /^\/career\/*$/i.test(new URL(raw).pathname); }
  catch { return false; }
}
