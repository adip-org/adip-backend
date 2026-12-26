import { Module } from '@nestjs/common';
import { AuthVerifierModule, HealthModule, configModule } from '@app/common';
import {
  CROP_CASES_ADAPTER,
  HttpCropCasesAdapter,
} from './reports/adapters/crop-cases.adapter';
import {
  IDENTITY_ADAPTER,
  HttpIdentityAdapter,
} from './reports/adapters/identity.adapter';
import { ReportsController } from './reports/reports.controller';
import { ReportsService } from './reports/reports.service';

/**
 * report-management service (owner: Robel).
 * Stateless worker reporting, KPI summary and XLSX export powered by
 * auth identity verification and crop-reporting scoped internal APIs.
 */
@Module({
  imports: [
    configModule(['JWT_PUBLIC_KEY']),
    AuthVerifierModule,
    HealthModule.forService('report-management'),
  ],
  controllers: [ReportsController],
  providers: [
    ReportsService,
    { provide: IDENTITY_ADAPTER, useClass: HttpIdentityAdapter },
    { provide: CROP_CASES_ADAPTER, useClass: HttpCropCasesAdapter },
  ],
})
export class ReportManagementModule {}
