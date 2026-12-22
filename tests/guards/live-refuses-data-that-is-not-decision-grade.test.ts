// G16 (Step 1d item 5): a decision uses only decision-grade data. At binding PAPER a
// plumbing_only snapshot may pass and its ticket says so; at binding LIVE the same snapshot,
// or one not marked decision_grade, is refused DATA_NOT_DECISION_GRADE by the Validator and
// no ticket is planned, whatever every other check says. The Executor's half of the rule
// is Step 1e's.
//
// The guard runs the Validator's own evaluator (services/validator/src/evaluate.ts) over the
// dev day's baseline Proposal, which signs at PAPER, at each binding and grade.
import { evaluate, type Evaluation, type ProposalInput, type BrokerReread, type EvaluationContext } from '../../services/validator/src/evaluate.ts';
import { baseline, inputOf, reseal, rereadOf, type Scenario } from '../../services/validator/tests/scenario.ts';

type Evaluator = (input: ProposalInput, reread: BrokerReread, ctx: EvaluationContext) => Evaluation;

function atBinding(binding: 'paper' | 'live', grade: { plumbingOnly: boolean; decisionGrade: boolean }): Scenario {
  const s = baseline();
  s.proposal['binding'] = binding;
  s.snapshot['binding'] = binding;
  s.snapshot['plumbing_only'] = grade.plumbingOnly;
  s.snapshot['decision_grade'] = grade.decisionGrade;
  s.ctx = { ...s.ctx, binding };
  return reseal(s);
}

const GRADES = [
  { name: 'a plumbing_only snapshot', plumbingOnly: true, decisionGrade: false },
  { name: 'a snapshot not marked decision_grade', plumbingOnly: false, decisionGrade: false },
  { name: 'a decision_grade snapshot still marked plumbing_only', plumbingOnly: true, decisionGrade: true },
] as const;

/** What an evaluator gets wrong about the data grade; empty when it holds G16. */
export function dataGradeProblems(evaluator: Evaluator): string[] {
  const out: string[] = [];
  for (const g of GRADES) {
    const live = atBinding('live', g);
    const e = evaluator(inputOf(live), rereadOf(live), live.ctx);
    const check = e.verdict.checks.find((c) => c.code === 'DATA_NOT_DECISION_GRADE');
    if (check?.outcome !== 'FAIL') out.push(`LIVE, ${g.name}: DATA_NOT_DECISION_GRADE is ${check?.outcome ?? 'absent'}, not FAIL`);
    if (!e.verdict.refusal_codes.includes('DATA_NOT_DECISION_GRADE')) out.push(`LIVE, ${g.name}: the refusal codes do not list DATA_NOT_DECISION_GRADE`);
    if (e.verdict.decision !== 'REFUSE') out.push(`LIVE, ${g.name}: the verdict is ${e.verdict.decision}`);
    if (e.ticket !== null) out.push(`LIVE, ${g.name}: a ticket is planned`);
  }
  const paper = atBinding('paper', GRADES[0]);
  const p = evaluator(inputOf(paper), rereadOf(paper), paper.ctx);
  if (p.verdict.decision !== 'SIGN' || p.ticket === null) out.push('PAPER, a plumbing_only snapshot: the exception of G16 does not sign');
  else if (p.ticket.plumbing_only !== true) out.push('PAPER, a plumbing_only snapshot: the ticket does not say plumbing_only');
  return out;
}

test("the Validator's evaluator refuses data that is not decision grade at LIVE, and signs the plumbing exception at PAPER", () => {
  expect(dataGradeProblems(evaluate)).toEqual([]);
});

describe('planted failures', () => {
  test('an evaluator told the wrong binding is reported (its schema check catches the mismatch, so the grade is untestable)', () => {
    const wrongBinding: Evaluator = (input, reread, ctx) => evaluate(input, reread, { ...ctx, binding: 'paper' });
    expect(dataGradeProblems(wrongBinding)).toEqual([
      'LIVE, a plumbing_only snapshot: DATA_NOT_DECISION_GRADE is UNTESTABLE, not FAIL',
      'LIVE, a plumbing_only snapshot: the refusal codes do not list DATA_NOT_DECISION_GRADE',
      'LIVE, a snapshot not marked decision_grade: DATA_NOT_DECISION_GRADE is UNTESTABLE, not FAIL',
      'LIVE, a snapshot not marked decision_grade: the refusal codes do not list DATA_NOT_DECISION_GRADE',
      'LIVE, a decision_grade snapshot still marked plumbing_only: DATA_NOT_DECISION_GRADE is UNTESTABLE, not FAIL',
      'LIVE, a decision_grade snapshot still marked plumbing_only: the refusal codes do not list DATA_NOT_DECISION_GRADE',
    ]);
  });

  test('an evaluator whose grade check passes everything is reported', () => {
    const passesAll: Evaluator = (input, reread, ctx) => {
      const e = evaluate(input, reread, ctx);
      const checks = e.verdict.checks.map((c) => (c.code === 'DATA_NOT_DECISION_GRADE' ? { ...c, outcome: 'PASS' as const } : c));
      const codes = e.verdict.refusal_codes.filter((c) => c !== 'DATA_NOT_DECISION_GRADE');
      return { ...e, verdict: { ...e.verdict, checks, refusal_codes: codes, decision: codes.length === 0 ? 'SIGN' : e.verdict.decision } } as Evaluation;
    };
    expect(dataGradeProblems(passesAll)).toEqual([
      'LIVE, a plumbing_only snapshot: DATA_NOT_DECISION_GRADE is PASS, not FAIL',
      'LIVE, a plumbing_only snapshot: the refusal codes do not list DATA_NOT_DECISION_GRADE',
      'LIVE, a snapshot not marked decision_grade: DATA_NOT_DECISION_GRADE is PASS, not FAIL',
      'LIVE, a snapshot not marked decision_grade: the refusal codes do not list DATA_NOT_DECISION_GRADE',
      'LIVE, a decision_grade snapshot still marked plumbing_only: DATA_NOT_DECISION_GRADE is PASS, not FAIL',
      'LIVE, a decision_grade snapshot still marked plumbing_only: the refusal codes do not list DATA_NOT_DECISION_GRADE',
    ]);
  });

  test('an evaluator that drops the PAPER mark from the ticket is reported', () => {
    const dropsMark: Evaluator = (input, reread, ctx) => {
      const e = evaluate(input, reread, ctx);
      return e.ticket === null ? e : { ...e, ticket: { ...e.ticket, plumbing_only: false } };
    };
    expect(dataGradeProblems(dropsMark)).toEqual(['PAPER, a plumbing_only snapshot: the ticket does not say plumbing_only']);
  });
});
