import {
  InMemoryDeviceTokensRepository,
  MAX_TOKENS_PER_USER,
} from './device-tokens.repository';
import { DeviceTokensService } from './device-tokens.service';

const A = '00000000-0000-4000-8000-000000000001';
const B = '00000000-0000-4000-8000-000000000002';

describe('DeviceTokensService', () => {
  let repo: InMemoryDeviceTokensRepository;
  let service: DeviceTokensService;

  beforeEach(() => {
    repo = new InMemoryDeviceTokensRepository();
    service = new DeviceTokensService(repo);
  });

  it('registers a token once even if sent twice', async () => {
    await service.register(A, 'tok', 'android');
    await service.register(A, 'tok', 'android');
    expect(repo.rows).toHaveLength(1);
  });

  it('moves a token to the account that registered it last', async () => {
    await service.register(A, 'shared-phone', 'android');
    await service.register(B, 'shared-phone', 'android');
    expect(await repo.tokensForUser(A)).toEqual([]);
    expect(await repo.tokensForUser(B)).toEqual(['shared-phone']);
  });

  it("unregister removes only the caller's own token", async () => {
    await service.register(A, 'tok-a', 'android');
    await service.unregister(B, 'tok-a');
    expect(await repo.tokensForUser(A)).toEqual(['tok-a']);
    await service.unregister(A, 'tok-a');
    expect(await repo.tokensForUser(A)).toEqual([]);
  });

  it(`keeps only the newest ${MAX_TOKENS_PER_USER} tokens per user`, async () => {
    for (let i = 0; i <= MAX_TOKENS_PER_USER; i++) {
      await service.register(A, `tok-${i}`, 'android');
      await new Promise((r) => setTimeout(r, 2));
    }
    const tokens = await repo.tokensForUser(A);
    expect(tokens).toHaveLength(MAX_TOKENS_PER_USER);
    expect(tokens).not.toContain('tok-0');
  });
});
