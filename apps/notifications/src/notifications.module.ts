import { Module } from '@nestjs/common';
import { AuthVerifierModule, HealthModule, configModule } from '@app/common';

/**
 * notifications service (owner: Dureti). Workspace skeleton only:
 * config, token verification and /health. Features go in ./<feature>/ folders,
 * see AGENTS.md and docs/features/.
 */
@Module({
  imports: [
    configModule([]),
    AuthVerifierModule,
    HealthModule.forService('notifications'),
  ],
})
export class NotificationsModule {}
