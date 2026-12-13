import { bootstrapService } from '@app/common';
import { NotificationsModule } from './notifications.module';

void bootstrapService(NotificationsModule, {
  name: 'notifications',
  defaultPort: 3005,
});
