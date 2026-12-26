import { ConfigService } from '@nestjs/config';

export function serviceTokenFor(caller: string, config: ConfigService): string {
  const raw = config.get<string>('INTERNAL_SERVICE_CREDENTIALS', '');
  for (const pair of raw.split(',')) {
    const idx = pair.indexOf(':');
    if (idx > 0 && pair.slice(0, idx).trim() === caller) {
      return pair.slice(idx + 1).trim();
    }
  }
  return '';
}
