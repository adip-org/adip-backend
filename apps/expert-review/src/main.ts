import { bootstrapService } from '@app/common';
import { ExpertReviewModule } from './expert-review.module';

void bootstrapService(ExpertReviewModule, {
  name: 'expert-review',
  defaultPort: 3004,
});
