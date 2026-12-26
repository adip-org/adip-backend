import { Module } from '@nestjs/common';
import { AuthVerifierModule, HealthModule, configModule } from '@app/common';
import { InternalNotificationsController } from './notifications/internal-notifications.controller';
import { NotificationsController } from './notifications/notifications.controller';
import {
  InMemoryNotificationsRepository,
  NotificationsRepository,
} from './notifications/notifications.repository';
import { NotificationsService } from './notifications/notifications.service';

/**
 * notifications service (owner: Dureti): internal WorkerReplied intake,
 * farmer inbox, mark-as-read, token verification, config and /health.
 */
@Module({
  imports: [
    configModule([]),
    AuthVerifierModule,
    HealthModule.forService('notifications'),
  ],
  controllers: [InternalNotificationsController, NotificationsController],
  providers: [
    NotificationsService,
    {
      provide: NotificationsRepository,
      useClass: InMemoryNotificationsRepository,
    },
  ],
})
export class NotificationsModule {}
