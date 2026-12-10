// A SpoolFs over the real one that records every call and can fail or stop at a named
// point (Step 0d: "tests can kill or fail it between write and fsync and between fsync
// and seal"). For unit and crash tests only.
import { basename } from 'node:path';
import { nodeSpoolFs, type SpoolFileHandle, type SpoolFs } from '../spool/fs.ts';

export type HookPoint = 'beforeWrite' | 'afterWrite' | 'beforeFsync' | 'afterFsync' | 'beforeDirFsync' | 'afterDirFsync' | 'beforeOpen';

/** A hook may throw (an I/O error), return a short count (beforeWrite: a number) or return a promise to wait on. */
export type Hook = (detail: { readonly point: HookPoint; readonly file: string; readonly bytes?: Uint8Array }) => unknown;

export interface RecordingFs extends SpoolFs {
  readonly calls: string[];
  hooks: Partial<Record<HookPoint, Hook>>;
}

export function ioError(code: string): Error {
  return Object.assign(new Error(`${code}: injected`), { code });
}

export function recordingFs(base: SpoolFs = nodeSpoolFs): RecordingFs {
  const calls: string[] = [];
  const self: RecordingFs = {
    calls,
    hooks: {},
    async open(path, flags, mode) {
      calls.push(`open ${basename(path)} flags=${flags} mode=${mode.toString(8)}`);
      await self.hooks.beforeOpen?.({ point: 'beforeOpen', file: path });
      const h = await base.open(path, flags, mode);
      const wrapped: SpoolFileHandle = {
        async write(bytes) {
          const short = await self.hooks.beforeWrite?.({ point: 'beforeWrite', file: path, bytes });
          if (typeof short === 'number') {
            calls.push(`write ${basename(path)} short=${short}`);
            return short;
          }
          const n = await h.write(bytes);
          calls.push(`write ${basename(path)} ${n}`);
          await self.hooks.afterWrite?.({ point: 'afterWrite', file: path, bytes });
          return n;
        },
        async fsync() {
          await self.hooks.beforeFsync?.({ point: 'beforeFsync', file: path });
          await h.fsync();
          calls.push(`fsync ${basename(path)}`);
          await self.hooks.afterFsync?.({ point: 'afterFsync', file: path });
        },
        async truncate(len) {
          await h.truncate(len);
          calls.push(`truncate ${basename(path)} ${len}`);
        },
        async close() {
          await h.close();
          calls.push(`close ${basename(path)}`);
        },
      };
      return wrapped;
    },
    async openDir(path) {
      const d = await base.openDir(path);
      return {
        async fsync() {
          await self.hooks.beforeDirFsync?.({ point: 'beforeDirFsync', file: path });
          await d.fsync();
          calls.push(`fsyncdir ${basename(path)}`);
          await self.hooks.afterDirFsync?.({ point: 'afterDirFsync', file: path });
        },
        close: () => d.close(),
      };
    },
    readdir: (p) => base.readdir(p),
    lstat: (p) => base.lstat(p),
    realpath: (p) => base.realpath(p),
    mkdir: (p, m) => base.mkdir(p, m),
    async unlink(p) {
      await base.unlink(p);
      calls.push(`unlink ${basename(p)}`);
    },
    readFrom: (p, o) => base.readFrom(p, o),
    getuid: () => base.getuid(),
  };
  return self;
}
