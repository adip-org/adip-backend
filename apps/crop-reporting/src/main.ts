import { bootstrapService } from '@app/common';
import { CropReportingModule } from './crop-reporting.module';

void bootstrapService(CropReportingModule, {
  name: 'crop-reporting',
  defaultPort: 3002,
});
