import * as bcrypt from 'bcryptjs';
import {
  AfroMessageOtpProvider,
  afroMessageSettingsFromEnv,
} from './afromessage-otp.provider';
import { NoopOtpProvider, OtpProvider } from './otp-provider';
import {
  PasswordResetService,
  RESET_ACCEPTED_MESSAGE,
  RESET_MAX_ATTEMPTS,
  phoneHash,
} from './password-reset.service';
import type { ResetChallenge } from './password-reset.repository';

const phone = '+251911223344';
const user = {
  id: '00000000-0000-4000-8000-000000000001',
  fullName: 'Almaz Bekele',
  phoneNormalized: phone,
  passwordHash: bcrypt.hashSync('old-password-1', 4),
  role: 'farmer' as const,
  status: 'active' as const,
  woredaIds: [],
  staffId: null,
};

class FakeOtp extends OtpProvider {
  readonly enabled = true;
  challenges: string[] = [];
  code = '123456';
  failChallenge = false;

  challenge(phoneE164: string): Promise<string> {
    this.challenges.push(phoneE164);
    if (this.failChallenge) return Promise.reject(new Error('provider down'));
    return Promise.resolve('vc-1');
  }

  verify(_phone: string, code: string, vc: string): Promise<boolean> {
    return Promise.resolve(vc === 'vc-1' && code === this.code);
  }
}

function makeService(otp: OtpProvider = new FakeOtp()) {
  const rows = new Map<string, ResetChallenge>();
  const challenges = {
    find: jest.fn((hash: string) => Promise.resolve(rows.get(hash) ?? null)),
    save: jest.fn((row: ResetChallenge) => {
      rows.set(row.phoneHash, row);
      return Promise.resolve();
    }),
    // Mirrors the SQL: one atomic check-and-increment, like UPDATE ... WHERE
    // attempts < max RETURNING.
    reserveAttempt: jest.fn((hash: string, max: number) => {
      const row = rows.get(hash);
      if (!row || row.attempts >= max) return Promise.resolve(false);
      row.attempts += 1;
      return Promise.resolve(true);
    }),
    clear: jest.fn((hash: string) => {
      rows.delete(hash);
      return Promise.resolve();
    }),
  };
  const users = {
    findByPhone: jest.fn((p: string) =>
      Promise.resolve(p === phone ? user : null),
    ),
    findById: jest.fn((id: string) =>
      Promise.resolve(id === user.id ? user : null),
    ),
    updatePasswordHash: jest.fn(() => Promise.resolve()),
  };
  const service = new PasswordResetService(
    users as never,
    challenges as never,
    otp,
    4,
  );
  return { service, users, challenges, rows, otp };
}

describe('PasswordResetService.request (CR-010)', () => {
  it('sends a code for a registered phone and stores only the vc', async () => {
    const { service, rows, otp } = makeService();
    const res = await service.request('0911223344');
    expect(res).toEqual({ message: RESET_ACCEPTED_MESSAGE });
    expect((otp as FakeOtp).challenges).toEqual([phone]);
    const row = rows.get(phoneHash(phone));
    expect(row?.vc).toBe('vc-1');
    expect(row?.userId).toBe(user.id);
  });

  it('answers identically and sends nothing for an unregistered phone', async () => {
    const { service, rows, otp } = makeService();
    const res = await service.request('0911999888');
    expect(res).toEqual({ message: RESET_ACCEPTED_MESSAGE });
    expect((otp as FakeOtp).challenges).toEqual([]);
    // A rate-limit row is still kept, with no user or challenge.
    const row = rows.get(phoneHash('+251911999888'));
    expect(row?.userId).toBeNull();
    expect(row?.vc).toBeNull();
  });

  it('answers identically for a malformed phone', async () => {
    const { service } = makeService();
    await expect(service.request('not-a-phone')).resolves.toEqual({
      message: RESET_ACCEPTED_MESSAGE,
    });
  });

  it('enforces the per-phone cooldown without changing the answer', async () => {
    const { service, otp } = makeService();
    const t0 = new Date('2026-12-29T12:00:00Z');
    await service.request(phone, t0);
    const res = await service.request(phone, new Date(t0.getTime() + 30_000));
    expect(res).toEqual({ message: RESET_ACCEPTED_MESSAGE });
    expect((otp as FakeOtp).challenges).toHaveLength(1);
  });

  it('caps requests per phone per hour', async () => {
    const { service, otp } = makeService();
    let t = new Date('2026-12-29T12:00:00Z').getTime();
    for (let i = 0; i < 7; i += 1) {
      await service.request(phone, new Date(t));
      t += 61_000;
    }
    expect((otp as FakeOtp).challenges).toHaveLength(5);
  });

  it('sends nothing when AfroMessage is not configured', async () => {
    const { service, rows } = makeService(new NoopOtpProvider());
    const res = await service.request(phone);
    expect(res).toEqual({ message: RESET_ACCEPTED_MESSAGE });
    expect(rows.get(phoneHash(phone))?.vc).toBeNull();
  });

  it('hides provider failure behind the generic answer', async () => {
    const otp = new FakeOtp();
    otp.failChallenge = true;
    const { service, rows } = makeService(otp);
    await expect(service.request(phone)).resolves.toEqual({
      message: RESET_ACCEPTED_MESSAGE,
    });
    expect(rows.get(phoneHash(phone))?.vc).toBeNull();
  });
});

describe('PasswordResetService.confirm (CR-010)', () => {
  it('sets the new password with the right code and clears the challenge', async () => {
    const { service, users, rows } = makeService();
    await service.request(phone);
    await service.confirm(phone, '123456', 'a-new-password-1');
    expect(users.updatePasswordHash).toHaveBeenCalledTimes(1);
    const [, hash] = users.updatePasswordHash.mock.calls[0] as [string, string];
    await expect(bcrypt.compare('a-new-password-1', hash)).resolves.toBe(true);
    expect(rows.size).toBe(0);
  });

  it('rejects a wrong code generically and counts the attempt', async () => {
    const { service, rows } = makeService();
    await service.request(phone);
    await expect(
      service.confirm(phone, '000000', 'a-new-password-1'),
    ).rejects.toMatchObject({ code: 'INVALID_RESET_CODE' });
    expect(rows.get(phoneHash(phone))?.attempts).toBe(1);
  });

  it('parallel guesses cannot use more than the allowed attempts', async () => {
    const otp = new FakeOtp();
    const { service } = makeService(otp);
    await service.request(phone);
    const verify = jest.spyOn(otp, 'verify');
    const guesses = Array.from({ length: 12 }, (_, i) =>
      service
        .confirm(phone, String(100000 + i), 'a-new-password-1')
        .catch((e: unknown) => e),
    );
    await Promise.all(guesses);
    expect(verify).toHaveBeenCalledTimes(RESET_MAX_ATTEMPTS);
  });

  it('rejects unknown, expired and exhausted challenges the same way', async () => {
    const { service, rows } = makeService();
    await expect(
      service.confirm(phone, '123456', 'a-new-password-1'),
    ).rejects.toMatchObject({ code: 'INVALID_RESET_CODE' });

    const t0 = new Date('2026-12-29T12:00:00Z');
    await service.request(phone, t0);
    await expect(
      service.confirm(
        phone,
        '123456',
        'a-new-password-1',
        new Date(t0.getTime() + 601_000),
      ),
    ).rejects.toMatchObject({ code: 'INVALID_RESET_CODE' });

    const row = rows.get(phoneHash(phone))!;
    row.attempts = 5;
    row.expiresAt = new Date(Date.now() + 600_000);
    await expect(
      service.confirm(phone, '123456', 'a-new-password-1'),
    ).rejects.toMatchObject({ code: 'INVALID_RESET_CODE' });
  });
});

describe('AfroMessageOtpProvider (CR-010)', () => {
  function fakeFetch(body: unknown, status = 200) {
    const fn = jest.fn((url: string, init?: RequestInit) => {
      void url;
      void init;
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        }),
      );
    });
    return { fn, typed: fn as unknown as typeof fetch };
  }

  it('reads settings from the CR-005 env names, null when unconfigured', () => {
    expect(afroMessageSettingsFromEnv(() => undefined)).toBeNull();
    const settings = afroMessageSettingsFromEnv(
      (k) =>
        ({ AFROMESSAGE_API_KEY: 'k', AFROMESSAGE_SENDER_NAME: 'FarmWise' })[k],
    );
    expect(settings).toMatchObject({ apiKey: 'k', senderName: 'FarmWise' });
  });

  it('GETs /challenge with Bearer key, len/ttl and returns the vc', async () => {
    const f = fakeFetch({ acknowledge: 'success', response: { vc: 'vc-9' } });
    const provider = new AfroMessageOtpProvider(
      { apiKey: 'k-123', identifierId: 'id-1', senderName: 'FarmWise' },
      f.typed,
    );
    await expect(provider.challenge(phone)).resolves.toBe('vc-9');
    const [url, init] = f.fn.mock.calls[0];
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe(
      'https://api.afromessage.com/api/challenge',
    );
    expect(parsed.searchParams.get('to')).toBe(phone);
    expect(parsed.searchParams.get('len')).toBe('6');
    expect(parsed.searchParams.get('ttl')).toBe('600');
    expect(parsed.searchParams.get('from')).toBe('id-1');
    expect(parsed.searchParams.get('sender')).toBe('FarmWise');
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      'Bearer k-123',
    );
  });

  it('GETs /verify with to/code/vc; a rejected code is false, not an error', async () => {
    const ok = fakeFetch({ acknowledge: 'success', response: {} });
    const provider = new AfroMessageOtpProvider({ apiKey: 'k' }, ok.typed);
    await expect(provider.verify(phone, '123456', 'vc-9')).resolves.toBe(true);
    const parsed = new URL(ok.fn.mock.calls[0][0]);
    expect(parsed.pathname).toBe('/api/verify');
    expect(parsed.searchParams.get('code')).toBe('123456');
    expect(parsed.searchParams.get('vc')).toBe('vc-9');

    const bad = fakeFetch({ acknowledge: 'error', response: {} });
    const rejecting = new AfroMessageOtpProvider({ apiKey: 'k' }, bad.typed);
    await expect(rejecting.verify(phone, '000000', 'vc-9')).resolves.toBe(
      false,
    );
  });
});
