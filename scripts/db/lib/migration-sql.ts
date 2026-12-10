// Splits a migration file into statements and classifies each one (Step 0c2). Quotes,
// E'' strings, quoted identifiers, dollar-quoted bodies and both comment forms are read
// so that a keyword inside one is never mistaken for a statement. The body of a DO block
// is split again, so an enum change or a COMMIT inside DO is seen. After the shape of
// inflect-compliance's statement splitter (its enum-order guard); written for granivan.

export interface SqlStatement {
  /** The statement text with comments removed and whitespace collapsed. */
  readonly text: string;
  /** 1-based line of its first character in the file. */
  readonly line: number;
  /** True when it was read from inside a DO block's body. */
  readonly inDo: boolean;
}

/** Splits on top-level semicolons. Comments are dropped; string and dollar bodies kept. */
export function splitSqlStatements(sql: string, inDo = false, lineOffset = 0): SqlStatement[] {
  const out: SqlStatement[] = [];
  let buf = '';
  let line = 1;
  let start = -1;
  const push = () => {
    const text = buf.replace(/\s+/g, ' ').trim();
    if (text.length > 0) out.push({ text, line: lineOffset + start, inDo });
    buf = '';
    start = -1;
  };
  let i = 0;
  while (i < sql.length) {
    const c = sql[i] as string;
    const next = sql[i + 1];
    if (c === '\n') line++;
    if (c === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && next === '*') {
      let depth = 1;
      i += 2;
      while (i < sql.length && depth > 0) {
        if (sql[i] === '\n') line++;
        if (sql[i] === '/' && sql[i + 1] === '*') {
          depth++;
          i += 2;
        } else if (sql[i] === '*' && sql[i + 1] === '/') {
          depth--;
          i += 2;
        } else i++;
      }
      buf += ' ';
      continue;
    }
    if (start < 0 && !/\s/.test(c)) start = line;
    if (c === "'" || c === '"') {
      const quote = c;
      const escapes = quote === "'" && /[eE]$/.test(buf) && !/[A-Za-z0-9_][eE]$/.test(buf);
      buf += c;
      i++;
      while (i < sql.length) {
        const d = sql[i] as string;
        if (d === '\n') line++;
        buf += d;
        i++;
        if (escapes && d === '\\') {
          buf += sql[i] ?? '';
          i++;
          continue;
        }
        if (d === quote) {
          if (sql[i] === quote) {
            buf += quote;
            i++;
            continue;
          }
          break;
        }
      }
      continue;
    }
    if (c === '$') {
      const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (tag !== null) {
        const end = sql.indexOf(tag[0], i + tag[0].length);
        const stop = end < 0 ? sql.length : end + tag[0].length;
        const body = sql.slice(i, stop);
        line += (body.match(/\n/g) ?? []).length;
        buf += body;
        i = stop;
        continue;
      }
    }
    if (c === ';') {
      push();
      i++;
      continue;
    }
    buf += c;
    i++;
  }
  push();
  // A DO block's body is code that runs here: read its statements too.
  const expanded: SqlStatement[] = [];
  for (const s of out) {
    expanded.push(s);
    const m = /^DO\s+(?:LANGUAGE\s+\w+\s+)?(\$[A-Za-z_]*\$)([\s\S]*)\1/i.exec(s.text);
    if (m !== null) {
      const body = (m[2] as string).replace(/^\s*(DECLARE[\s\S]*?)?\bBEGIN\b/i, '').replace(/\bEND\s*;?\s*$/i, '');
      expanded.push(...splitSqlStatements(body, true, s.line - 1));
    }
  }
  return expanded;
}

export type StatementKind = 'transaction-control' | 'not-transactional' | 'other';

const TRANSACTION_CONTROL =
  /^(BEGIN\b|START\s+TRANSACTION\b|COMMIT\b|END\b|ROLLBACK\b|ABORT\b|SAVEPOINT\b|RELEASE\b|PREPARE\s+TRANSACTION\b|CALL\b)/i;
/** Inside a DO body BEGIN and END delimit PL/pgSQL blocks; these still end the transaction. */
const TRANSACTION_CONTROL_IN_DO = /^(COMMIT\b|ROLLBACK\b|SAVEPOINT\b|RELEASE\b|START\s+TRANSACTION\b|PREPARE\s+TRANSACTION\b|CALL\b)/i;
const NOT_TRANSACTIONAL =
  /^(CREATE\s+(UNIQUE\s+)?INDEX\s+CONCURRENTLY\b|DROP\s+INDEX\s+CONCURRENTLY\b|REINDEX\b.*\bCONCURRENTLY\b|VACUUM\b|CREATE\s+DATABASE\b|DROP\s+DATABASE\b|CREATE\s+TABLESPACE\b|DROP\s+TABLESPACE\b|ALTER\s+SYSTEM\b|CLUSTER\s*$|ALTER\s+TABLE\b.*\bDETACH\s+PARTITION\b.*\bCONCURRENTLY\b)/i;

/** Whether a statement controls the transaction or cannot run inside one. */
export function classifyStatement(s: SqlStatement): StatementKind {
  if ((s.inDo ? TRANSACTION_CONTROL_IN_DO : TRANSACTION_CONTROL).test(s.text)) return 'transaction-control';
  return NOT_TRANSACTIONAL.test(s.text) ? 'not-transactional' : 'other';
}
