import { key } from '../common/safety.mjs';

// Do not confuse a job ID, a referral, "for reference", consent to check
// already supplied information, or a later background check with a request
// for a person's details. No path in this module discloses a third party.
const normalize = (s) => key(s).normalize('NFD').replace(/\p{M}/gu, '').replace(/[’']/g, ' ');
const terms =
  /\b(?:references?|referees?|recommenders?|letters? of (?:recommendation|reference)|recommendation letters?|lettres? de recommandation|personnes? (?:de )?reference|referents?)\b/;
const unrelated =
  /\b(?:for (?:your )?reference|job reference|reference (?:id|code|architecture|implementation|design|manual|data)|reference number for (?:the |this )?(?:job|posting)|references? to (?:the )?(?:job|position|posting|documentation)|reference check[s]?|references? (?:are )?(?:not required|optional|upon request)|no references? (?:are )?(?:needed|required)|references? (?:non obligatoires?|facultatives?))\b/;
const consent =
  /\b(?:authori[sz]e|consent|verify|acknowledge|attest|certify|permission|agree|contact any (?:provided )?references?|autorise|consens|verifier)\b/;
const request =
  /\b(?:provide|supply|list|include|furnish|upload|attach|enter|submit|send|give|share|joindre|indiquer|fournir|renseigner|ajouter|televerser)\b/;
const contacts =
  /\b(?:contact (?:information|details)|name|email|e-mail|phone|relationship|nom|courriel|telephone|coordonnees)\b/;
const later =
  /\b(?:after (?:an? |the )?(?:offer|interview)|later (?:in|stage)|if (?:selected|shortlisted|requested)|finalists?|prior to (?:hire|hiring)|offer (?:stage|is contingent)|at (?:the )?offer|upon request|may (?:be (?:asked|required) to )?provide|on request|sur demande|apres (?:un |l )?entretien)\b/;

export function referenceControl(field) {
  const s = normalize(field.label);
  if (!terms.test(s)) return null;
  const ask = request.test(s) && !/\b(?:provided|information i provide)\b/.test(s);
  const details = contacts.test(s) && !consent.test(s);
  const letter = /\b(?:letters?|lettres?|recommendation|recommandation)\b/.test(s);
  if (unrelated.test(s) && !(ask && (details || letter))) return null;
  if (consent.test(s) && !ask) return 'consent';
  if (later.test(s) || /^(?:are|do|can|could|would|will|have|is)\b/.test(s)) return 'review';
  const direct =
    ask ||
    details ||
    letter ||
    field.type === 'file' ||
    /^(?:\d+ )?(?:(?:academic|work|professional|personal|employment|business|character|your) )*(?:references?|referees?|recommenders?|referents?)(?:\s*[#:()-]*\s*\d+)?[\s*.:]*$/.test(
      s
    );
  return direct && !field.when ? 'supply' : 'review';
}

function inDescription(description) {
  let ambiguous = false;
  for (const line of normalize(description).split(/[.!?;•\n]/)) {
    if (
      !terms.test(line) ||
      unrelated.test(line) ||
      later.test(line) ||
      /\b(?:optional|not (?:needed|required)|do not|no need|may include|facultativ\w*|ne pas)\b/.test(line)
    )
      continue;
    if (
      /\b(?:must|required to|please|to apply|application (?:must|requires?)|devrez|obligatoire\w*|pour postuler)\b/.test(
        line
      ) &&
      request.test(line) &&
      !consent.test(line)
    )
      return 'required';
    if (
      /\b(?:references?|referees?|reference letters?|letters? of recommendation|recommendation letters?|lettres? de recommandation) (?:are |is |sont )?(?:required|mandatory|obligatoires?) (?:to apply|with (?:your |the )?application|at (?:the )?application|pour postuler)\b/.test(
        line
      )
    )
      return 'required';
    if (!consent.test(line) && /\b(?:required|mandatory|obligatoires?|must|requires?)\b/.test(line)) ambiguous=true;
  }
  return ambiguous?'review':null;
}

export function referenceRequirement(job) {
  let review = false;
  for (const f of job.fields) {
    if (f.required === false) continue;
    const kind = referenceControl(f);
    if (kind === 'supply' && f.required === true) return 'required';
    if (kind === 'supply' || kind === 'review') review = true;
  }
  return inDescription(job.description) || (review?'review':null);
}
