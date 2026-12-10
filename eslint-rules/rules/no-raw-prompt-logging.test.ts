// T22 (Step 0f): local/no-raw-prompt-logging, run through ESLint's RuleTester. The valid
// cases are the load-bearing half: a reduction suffix, a receiver that is not a logger,
// a nested call, a string literal, and content names outside a sink call.
import { RuleTester } from 'eslint';
import { parser } from 'typescript-eslint';
import rule from './no-raw-prompt-logging.js';

const ruleTester = new RuleTester({ languageOptions: { parser, ecmaVersion: 2024, sourceType: 'module' } });
const raw = (name: string) => ({ messageId: 'rawContent', data: { name } });

ruleTester.run('no-raw-prompt-logging', rule, {
  valid: [
    "log.info('model.called', { promptDigest })",
    "log.info('model.called', { promptHash: h, outputTokens: n, textLength: t.length, messagesCount: 3, contentId: id })",
    "logger.warn('x', { len: prompt.length })",
    "ctx.log.info('x', { slot: 'review' })",
    "this.logger.error('x', 'MODEL_VETO', { inputTokens })",
    "log.info('prompt.sent')",
    "log.info('x', { digest: sha256(prompt) })",
    "map.set('prompt', prompt)",
    "store.save(prompt)",
    "const body = await res.json();",
    "console.info(prompt)",
    "metrics.counter('job.runs', 1, { job: 'x', outcome: 'ok' })",
    "span.setAttribute('slot', slotName)",
    "catalog.info(prompt)",
  ],
  invalid: [
    { code: "log.info('x', { prompt })", errors: [raw('prompt')] },
    { code: "log.info('x', prompt)", errors: [raw('prompt')] },
    { code: "logger.debug('x', { text: t })", errors: [raw('text')] },
    { code: "ctx.log.info('x', { p: req.body })", errors: [raw('body')] },
    { code: "log.info('x', { p: (await fetch(u)).body })", errors: [raw('body')] },
    { code: "jobLog.warn('x', { completion: c })", errors: [raw('completion')] },
    { code: "log.info('x', { 'systemPrompt': s })", errors: [raw('systemPrompt')] },
    { code: "log.info('x', { r: rawResponse })", errors: [raw('rawResponse')] },
    { code: "log.info('x', { r: result.messages })", errors: [raw('messages')] },
    { code: "log.info('x', { ...input })", errors: [raw('input')] },
    { code: "log.info('x', { n: [output] })", errors: [raw('output')] },
    { code: "log.info(`x ${userPrompt}`)", errors: [raw('userPrompt')] },
    { code: "log.info('x', { v: ok ? content : null })", errors: [raw('content')] },
    { code: "log.info('x', { v: requestBody ?? '' })", errors: [raw('requestBody')] },
    { code: "log?.info('x', { prompt })", errors: [raw('prompt')] },
    { code: "log.info('x', { v: prompt as string })", errors: [raw('prompt')] },
    { code: "span.setAttribute('model.prompt', prompt)", errors: [raw('prompt')] },
    { code: "span.addEvent('reply', { completion })", errors: [raw('completion')] },
    { code: "metrics.counter('job.runs', 1, { job: promptText, outcome: 'ok' })", errors: [raw('promptText')] },
  ],
});
