import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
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
import { DeviceTokensController } from './push/device-tokens.controller';
import { DeviceTokensRepository } from './push/device-tokens.repository';
import { DeviceTokensService } from './push/device-tokens.service';
import { FcmPushSender, serviceAccountFromEnv } from './push/fcm-push-sender';
import { PgDeviceTokensRepository } from './push/pg-device-tokens.repository';
import { PushDispatcher } from './push/push-dispatcher';
import { NoopPushSender, PushSender } from './push/push-sender';
import {
  AfroMessageSmsSender,
  afroMessageSettingsFromEnv,
} from './sms/afromessage-sms-sender';
import {
  HttpSmsContactAdapter,
  SmsContactAdapter,
} from './sms/sms-contact.adapter';
import { NoopSmsSender, SmsSender } from './sms/sms-sender';

/**
 * notifications service (owner: Dureti): internal WorkerReplied intake,
 * farmer inbox, mark-as-read, FCM device tokens and OS push (CR-004),
 * AfroMessage SMS fallback (CR-005),
 * token verification, config and /health.
 */
@Module({
  imports: [
    configModule(['NOTIFICATION_DATABASE_URL', 'JWT_PUBLIC_KEY']),
    DatabaseModule.forService('NOTIFICATION_DATABASE_URL'),
    AuthVerifierModule,
    HealthModule.forService('notifications'),
  ],
  controllers: [
    InternalNotificationsController,
    NotificationsController,
    DeviceTokensController,
  ],
  providers: [
    NotificationsService,
    DeviceTokensService,
    PushDispatcher,
    { provide: DeviceTokensRepository, useClass: PgDeviceTokensRepository },
    { provide: SmsContactAdapter, useClass: HttpSmsContactAdapter },
    {
      // AfroMessage when an API key is configured, otherwise a no-op.
      provide: SmsSender,
      inject: [ConfigService],
      useFactory: (config: ConfigService): SmsSender => {
        const settings = afroMessageSettingsFromEnv((k) =>
          config.get<string>(k),
        );
        return settings
          ? new AfroMessageSmsSender(settings)
          : new NoopSmsSender();
      },
    },
    {
      // FCM when a service account is configured, otherwise a no-op so local
      // runs and CI need no Firebase project.
      provide: PushSender,
      inject: [ConfigService],
      useFactory: (config: ConfigService): PushSender => {
        const account = serviceAccountFromEnv((k) => config.get<string>(k));
        return account
          ? FcmPushSender.fromServiceAccount(account)
          : new NoopPushSender();
      },
    },
    {
      provide: NotificationsRepository,
      useClass: PgNotificationsRepository,
    },
  ],
})
export class NotificationsModule {}
