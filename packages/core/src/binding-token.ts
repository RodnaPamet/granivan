// Whole-token binding matching (Step 0e, item 5). A name's tokens are its lower-cased runs
// of [a-z0-9]; "delivery" is one token and carries no binding, while "signing-key-live"
// ends in the token "live". Underscore separates too: db-validator_review-paper has the
// tokens db, validator, review, paper. Python twin: granivan_core/binding_token.py.

export type Binding = 'paper' | 'live';
export const BINDINGS: readonly Binding[] = ['paper', 'live'];

export function tokensOf(text: string): readonly string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t !== '');
}

/** The binding tokens a text carries, in order of first appearance, each once. */
export function bindingTokensIn(text: string): readonly Binding[] {
  const out: Binding[] = [];
  for (const t of tokensOf(text)) if ((t === 'paper' || t === 'live') && !out.includes(t)) out.push(t);
  return out;
}

/** True when the last token of `name` is `binding`. */
export function endsInBinding(name: string, binding: Binding): boolean {
  const t = tokensOf(name);
  return t.length > 0 && t[t.length - 1] === binding;
}

export function otherBinding(b: Binding): Binding {
  return b === 'paper' ? 'live' : 'paper';
}
