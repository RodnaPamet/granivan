// The narrow file-system surface the spool writer, reader, lock and sealer use (Step 0d
// item 4: injected, so a test can fail or kill the writer at a named point). The node
// implementation opens spool files O_WRONLY|O_CREAT|O_EXCL|O_APPEND|O_NOFOLLOW, mode 0600,
// and reads them O_RDONLY|O_NOFOLLOW.
import { constants, promises as fsp } from 'node:fs';

export interface SpoolFileHandle {
  /** Returns the bytes written; fewer than given is a short write. */
  write(bytes: Uint8Array): Promise<number>;
  fsync(): Promise<void>;
  truncate(length: number): Promise<void>;
  close(): Promise<void>;
}

export interface SpoolDirHandle {
  fsync(): Promise<void>;
  close(): Promise<void>;
}

export interface SpoolStat {
  readonly isFile: boolean;
  readonly isDirectory: boolean;
  readonly isSymbolicLink: boolean;
  readonly uid: number;
  readonly mode: number;
  readonly size: number;
}

export interface SpoolFs {
  open(path: string, flags: number, mode: number): Promise<SpoolFileHandle>;
  openDir(path: string): Promise<SpoolDirHandle>;
  readdir(path: string): Promise<string[]>;
  lstat(path: string): Promise<SpoolStat>;
  realpath(path: string): Promise<string>;
  mkdir(path: string, mode: number): Promise<void>;
  unlink(path: string): Promise<void>;
  /** The bytes from `offset` to the end, read O_RDONLY|O_NOFOLLOW. */
  readFrom(path: string, offset: number): Promise<Uint8Array>;
  getuid(): number;
}

export const SPOOL_FLAGS = {
  create: constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_APPEND | constants.O_NOFOLLOW,
  read: constants.O_RDONLY | constants.O_NOFOLLOW,
  /** For cutting a torn tail of a closed file: no O_APPEND, no O_CREAT. */
  rewrite: constants.O_WRONLY | constants.O_NOFOLLOW,
} as const;
export const SPOOL_FILE_MODE = 0o600;
export const SPOOL_DIR_MODE = 0o700;

export const nodeSpoolFs: SpoolFs = {
  async open(path, flags, mode) {
    const h = await fsp.open(path, flags, mode);
    return {
      write: async (bytes) => (await h.write(bytes, 0, bytes.length, null)).bytesWritten,
      fsync: () => h.sync(),
      truncate: (len) => h.truncate(len),
      close: () => h.close(),
    };
  },
  async openDir(path) {
    const h = await fsp.open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    return { fsync: () => h.sync(), close: () => h.close() };
  },
  readdir: (path) => fsp.readdir(path),
  async lstat(path) {
    const s = await fsp.lstat(path);
    return { isFile: s.isFile(), isDirectory: s.isDirectory(), isSymbolicLink: s.isSymbolicLink(), uid: s.uid, mode: s.mode, size: s.size };
  },
  realpath: (path) => fsp.realpath(path),
  async mkdir(path, mode) {
    await fsp.mkdir(path, { mode });
  },
  unlink: (path) => fsp.unlink(path),
  async readFrom(path, offset) {
    const h = await fsp.open(path, SPOOL_FLAGS.read);
    try {
      const { size } = await h.stat();
      if (size <= offset) return new Uint8Array(0);
      const buf = Buffer.alloc(size - offset);
      let got = 0;
      while (got < buf.length) {
        const { bytesRead } = await h.read(buf, got, buf.length - got, offset + got);
        if (bytesRead === 0) break;
        got += bytesRead;
      }
      return new Uint8Array(buf.subarray(0, got));
    } finally {
      await h.close();
    }
  },
  getuid: () => (typeof process.getuid === 'function' ? process.getuid() : -1),
};

/** fsync a directory, so a created, renamed or removed entry survives a crash. */
export async function fsyncDir(fs: SpoolFs, path: string): Promise<void> {
  const d = await fs.openDir(path);
  try {
    await d.fsync();
  } finally {
    await d.close();
  }
}

export function errnoOf(err: unknown): string | null {
  return typeof err === 'object' && err !== null && typeof (err as { code?: unknown }).code === 'string' ? (err as { code: string }).code : null;
}
