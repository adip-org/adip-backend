import { Module } from '@nestjs/common';
import { AuthVerifierModule, HealthModule, configModule } from '@app/common';

/**
 * expert-review service (owner: Eyobed). Workspace skeleton only:
 * config, token verification and /health. Features go in ./<feature>/ folders,
 * see AGENTS.md and docs/features/.
 */
@Module({
  imports: [
    configModule([]),
    AuthVerifierModule,
    HealthModule.forService('expert-review'),
  ],
})
export class ExpertReviewModule {}
