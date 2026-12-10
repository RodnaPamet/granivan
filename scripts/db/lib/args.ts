// A small argument parser for the database CLIs: --name value pairs and declared boolean
// flags. An unknown flag, a missing value, or a flag given twice is refused, and no CLI
// takes a password or a URL as an argument (OD-91).
export class ArgsError extends Error {
  readonly code: string;
  constructor(code: string, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'ArgsError';
    this.code = code;
  }
}

export interface ArgSpec {
  readonly values: readonly string[];
  readonly flags: readonly string[];
}

export function parseArgs(
  argv: readonly string[],
  spec: ArgSpec,
  code: string,
): { values: Map<string, string>; flags: Set<string> } {
  const values = new Map<string, string>();
  const flags = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (!a.startsWith('--')) throw new ArgsError(code, `unexpected argument ${JSON.stringify(a)}`);
    const name = a.slice(2);
    if (/password$|^url$|connection-string/.test(name)) {
      throw new ArgsError(code, `--${name}: a password or URL is never an argument; pass a secret-file path (OD-91)`);
    }
    if (spec.flags.includes(name)) {
      if (flags.has(name)) throw new ArgsError(code, `--${name} given twice`);
      flags.add(name);
      continue;
    }
    if (!spec.values.includes(name)) throw new ArgsError(code, `unknown flag --${name}`);
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) throw new ArgsError(code, `--${name} needs a value`);
    if (values.has(name)) throw new ArgsError(code, `--${name} given twice`);
    values.set(name, v);
    i++;
  }
  return { values, flags };
}

export function required(values: Map<string, string>, name: string, code: string): string {
  const v = values.get(name);
  if (v === undefined) throw new ArgsError(code, `--${name} is required`);
  return v;
}

export function port(text: string, code: string): number {
  const n = Number(text);
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new ArgsError(code, `--port ${JSON.stringify(text)} is not a port`);
  return n;
}
