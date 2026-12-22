// The v0 hard caps' signature (Step 1e item 7; G28): sign with a throwaway key, verify with its
// public half; change any one field of the body and verification fails; another key fails; a
// file out of shape is SCHEMA; the verifier never throws. The ExitIntent's hash covers every field.
import { generateKeyPairPem, privateKeyFromPem, publicKeyFromPem } from './ed25519-pem.ts';
import { exitIntentHash, hardCapsId, signHardCaps, verifyHardCaps } from './hard-caps.ts';
import type { ExitIntent, HardCapsBody } from '../schemas/executor.ts';

const BODY: HardCapsBody = {
  schema_version: 1,
  binding: 'paper',
  venue: 'ibkr',
  account_alias: 'paper-main',
  defined_risk_only: true,
  max_loss_per_trade: { amount: '500.00', currency: 'USD' },
  max_contracts: 2,
  universe: ['SPY'],
};

const keys = () => {
  const p = generateKeyPairPem();
  return { priv: privateKeyFromPem(p.privatePem), pub: publicKeyFromPem(p.publicPem) };
};

describe('hard caps', () => {
  it('verifies with the public half of the signing key', () => {
    const k = keys();
    const signed = signHardCaps(k.priv, BODY);
    const v = verifyHardCaps(k.pub, signed);
    expect(v.ok).toBe(true);
    expect(v.ok && v.caps.body).toEqual(BODY);
  });

  it('fails when any field of the body changes', () => {
    const k = keys();
    const signed = signHardCaps(k.priv, BODY);
    const changes: Partial<HardCapsBody>[] = [
      { binding: 'live' },
      { account_alias: 'paper-other' },
      { max_loss_per_trade: { amount: '500.01', currency: 'USD' } },
      { max_contracts: 3 },
      { universe: ['SPY', 'QQQ'] },
    ];
    for (const c of changes) {
      expect(verifyHardCaps(k.pub, { ...signed, body: { ...signed.body, ...c } })).toEqual({ ok: false, reason: 'SIGNATURE' });
    }
  });

  it('fails under another key, and answers SCHEMA for a file out of shape without throwing', () => {
    const k = keys();
    const signed = signHardCaps(k.priv, BODY);
    expect(verifyHardCaps(keys().pub, signed)).toEqual({ ok: false, reason: 'SIGNATURE' });
    expect(verifyHardCaps(k.pub, { ...signed, body: { ...signed.body, defined_risk_only: false } })).toEqual({ ok: false, reason: 'SCHEMA' });
    expect(verifyHardCaps(k.pub, null)).toEqual({ ok: false, reason: 'SCHEMA' });
    expect(verifyHardCaps(k.pub, { ...signed, extra: 1 })).toEqual({ ok: false, reason: 'SCHEMA' });
    expect(verifyHardCaps(new Uint8Array(3), signed)).toEqual({ ok: false, reason: 'SIGNATURE' });
  });

  it('names the body by its content id', () => {
    expect(hardCapsId(BODY)).toMatch(/^[0-9a-f]{64}$/);
    expect(hardCapsId({ ...BODY, max_contracts: 3 })).not.toBe(hardCapsId(BODY));
  });
});

describe('exitIntentHash', () => {
  const contract = {
    broker_ids: { ibkr: '771219151' },
    expiry: '2026-12-18',
    multiplier: { amount: '100.00', currency: 'USD' as const },
    right: 'PUT' as const,
    root: 'SPY',
    settlement: 'PHYSICAL' as const,
    settlement_time: 'PM' as const,
    strike: { currency: 'USD' as const, price: '575.000' },
    style: 'AMERICAN' as const,
    tick_table: { effective_from: '2026-11-16', name: 'penny-all-prices' },
    underlying: 'SPY',
  };
  const INTENT: ExitIntent = {
    schema_version: 1,
    binding: 'paper',
    account_alias: 'paper-main',
    structure_id: 'paper-0-0195f000-0000-7000-8000-000000000001',
    reason: 'PROFIT_TAKE',
    legs: [{ contract, side: 'BUY', ratio: 1, position_intent: 'CLOSE' }],
    quantity: '1',
    price_policy: 'EXIT_LADDER',
    time_in_force: 'DAY',
    origin: 'rules',
    owner_command_hash: null,
  };
  it('changes with every field', () => {
    const h = exitIntentHash(INTENT);
    expect(exitIntentHash({ ...INTENT, quantity: '2' })).not.toBe(h);
    expect(exitIntentHash({ ...INTENT, reason: 'LOSS' })).not.toBe(h);
    expect(exitIntentHash({ ...INTENT, origin: 'reconciler' })).not.toBe(h);
  });
});
