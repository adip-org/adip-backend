import { Module } from '@nestjs/common';
import {
  AuthVerifierModule,
  DatabaseModule,
  HealthModule,
  configModule,
} from '@app/common';
import { InternalNotificationsController } from './notifications/internal-notifications.controller';
import { NotificationsController } from './notifications/notifications.controller';
import { NotificationsRepository } from './notifications/notifications.repository';
import { PgNotificationsRepository } from './notifications/pg-notifications.repository';
import { NotificationsService } from './notifications/notifications.service';

/**
 * notifications service (owner: Dureti): internal WorkerReplied intake,
 * farmer inbox, mark-as-read, token verification, config and /health.
 */
@Module({
  imports: [
    configModule(['NOTIFICATION_DATABASE_URL', 'JWT_PUBLIC_KEY']),
    DatabaseModule.forService('NOTIFICATION_DATABASE_URL'),
    AuthVerifierModule,
    HealthModule.forService('notifications'),
  ],
  controllers: [InternalNotificationsController, NotificationsController],
  providers: [
    NotificationsService,
    {
      provide: NotificationsRepository,
      useClass: PgNotificationsRepository,
    },
  ],
})
export class NotificationsModule {}
