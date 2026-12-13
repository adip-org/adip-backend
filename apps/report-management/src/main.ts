import { bootstrapService } from '@app/common';
import { ReportManagementModule } from './report-management.module';

void bootstrapService(ReportManagementModule, {
  name: 'report-management',
  defaultPort: 3006,
});
