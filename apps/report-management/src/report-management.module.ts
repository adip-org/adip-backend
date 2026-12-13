import { Module } from '@nestjs/common';
import { AuthVerifierModule, HealthModule, configModule } from '@app/common';

/**
 * report-management service (owner: Robel + Eyobed). Workspace skeleton only:
 * config, token verification and /health. Features go in ./<feature>/ folders,
 * see AGENTS.md and docs/features/.
 */
@Module({
  imports: [
    configModule([]),
    AuthVerifierModule,
    HealthModule.forService('report-management'),
  ],
})
export class ReportManagementModule {}
