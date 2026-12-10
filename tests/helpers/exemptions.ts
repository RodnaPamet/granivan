// Exemption lists for the schema and query guards of Step 0c2. Each list starts empty;
// an entry names what it exempts and why. An entry that names nothing known, that no
// longer matches an offender ("no stale entries"), or whose reason is a placeholder,
// fails the guard.
export type Exemptions = Readonly<Record<string, string>>;

const PLACEHOLDER = /^(todo|tbd|n\/?a|none|temp|legacy|fixme|later)\b/i;
export const MIN_REASON_LENGTH = 25;

export function exemptionProblems(guard: string, list: Exemptions, offenders: readonly string[], known: readonly string[]): string[] {
  const out: string[] = [];
  for (const [key, reason] of Object.entries(list)) {
    if (!known.includes(key)) out.push(`${guard}: EXEMPTION_UNKNOWN ${key} names nothing the guard reads`);
    else if (!offenders.includes(key)) out.push(`${guard}: EXEMPTION_STALE ${key} no longer matches an offender; remove it`);
    if (reason.trim().length < MIN_REASON_LENGTH || PLACEHOLDER.test(reason.trim())) {
      out.push(`${guard}: EXEMPTION_REASON_INVALID ${key} needs a written reason of at least ${MIN_REASON_LENGTH} characters`);
    }
  }
  return out;
}

/** The offenders an exemption list does not cover. */
export function unexempted(offenders: readonly string[], list: Exemptions): string[] {
  return offenders.filter((o) => !(o in list));
}
