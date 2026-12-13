import { bootstrapService } from '@app/common';
import { AiAssessmentModule } from './ai-assessment.module';

void bootstrapService(AiAssessmentModule, {
  name: 'ai-assessment',
  defaultPort: 3003,
});
