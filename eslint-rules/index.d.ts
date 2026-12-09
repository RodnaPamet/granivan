// Types for the CommonJS plugin beside this file, so a TypeScript test can import it.
import type { ESLint } from 'eslint';

declare const plugin: ESLint.Plugin & { rules: NonNullable<ESLint.Plugin['rules']> };
export = plugin;
