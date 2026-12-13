import { Module } from '@nestjs/common';
import { AuthVerifierModule, HealthModule, configModule } from '@app/common';

/**
 * ai-assessment service (owner: Daniel). Workspace skeleton only:
 * config, token verification and /health. Features go in ./<feature>/ folders,
 * see AGENTS.md and docs/features/.
 */
@Module({
  imports: [
    configModule([]),
    AuthVerifierModule,
    HealthModule.forService('ai-assessment'),
  ],
})
export class AiAssessmentModule {}
