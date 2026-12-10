// Sends a bare PostgreSQL StartupMessage for `user` and reads the server's first reply,
// with no password: proof of which authentication the server asks for (OD-91: SCRAM-
// SHA-256 only, never trust, cleartext or MD5). Non-privileged: it carries no secret.
import net from 'node:net';

export type StartupReply =
  | { readonly type: 'R'; readonly code: number; readonly mechs: readonly string[] }
  | { readonly type: 'E'; readonly message: string }
  | { readonly type: string };

export function startupProbe(host: string, port: number, user: string, database: string): Promise<StartupReply> {
  return new Promise((resolve, reject) => {
    const params = Buffer.from(`user\0${user}\0database\0${database}\0\0`, 'utf8');
    const msg = Buffer.alloc(8 + params.length);
    msg.writeInt32BE(msg.length, 0);
    msg.writeInt32BE(196608, 4);
    params.copy(msg, 8);
    let buf = Buffer.alloc(0);
    const sock = net.connect({ host, port }, () => sock.write(msg));
    sock.setTimeout(5000, () => sock.destroy(new Error('startup probe timed out')));
    sock.on('error', reject);
    sock.on('data', (d: Buffer) => {
      buf = Buffer.concat([buf, d]);
      if (buf.length < 5) return;
      const len = buf.readInt32BE(1);
      if (buf.length < 1 + len) return;
      const type = String.fromCharCode(buf[0] as number);
      const body = buf.subarray(5, 1 + len);
      sock.destroy();
      if (type === 'R') {
        const code = body.readInt32BE(0);
        const mechs = code === 10 ? body.subarray(4).toString('utf8').split('\0').filter((s) => s.length > 0) : [];
        resolve({ type, code, mechs });
      } else if (type === 'E') {
        resolve({ type, message: body.toString('utf8') });
      } else {
        resolve({ type });
      }
    });
  });
}
