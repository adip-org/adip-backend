import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  AuthVerifierModule,
  DatabaseModule,
  HealthModule,
  JWT_AUDIENCE_DEFAULT,
  JWT_ISSUER_DEFAULT,
  configModule,
} from '@app/common';
import { ProfileController } from './profile/profile.controller';
import { ProfileService } from './profile/profile.service';
import { RegistrationController } from './registration/registration.controller';
import { RegistrationService } from './registration/registration.service';
import { SessionsController } from './sessions/sessions.controller';
import {
  BCRYPT_ROUNDS,
  SessionsService,
  TOKEN_CONFIG,
  type TokenConfig,
} from './sessions/sessions.service';
import {
  AfroMessageOtpProvider,
  afroMessageSettingsFromEnv,
} from './password-reset/afromessage-otp.provider';
import { NoopOtpProvider, OtpProvider } from './password-reset/otp-provider';
import { PasswordResetController } from './password-reset/password-reset.controller';
import { PasswordResetRepository } from './password-reset/password-reset.repository';
import { PasswordResetService } from './password-reset/password-reset.service';
import { InternalUsersController } from './users/internal-users.controller';
import { UsersRepository } from './users/users.repository';
import { WorkerApprovalController } from './worker-approval/worker-approval.controller';
import { WorkerApprovalService } from './worker-approval/worker-approval.service';

/** auth service (owner: Habib): login, sign-up, /me, own profile, logout, internal identity lookup. */
@Module({
  imports: [
    configModule(['AUTH_DATABASE_URL', 'JWT_PRIVATE_KEY', 'JWT_PUBLIC_KEY']),
    DatabaseModule.forService('AUTH_DATABASE_URL'),
    AuthVerifierModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }]),
    HealthModule.forService('auth'),
  ],
  controllers: [
    SessionsController,
    PasswordResetController,
    RegistrationController,
    ProfileController,
    InternalUsersController,
    WorkerApprovalController,
  ],
  providers: [
    UsersRepository,
    PasswordResetRepository,
    PasswordResetService,
    {
      // AfroMessage OTP when configured (same key as CR-005), otherwise a
      // no-op: reset requests are accepted generically and send nothing.
      provide: OtpProvider,
      inject: [ConfigService],
      useFactory: (config: ConfigService): OtpProvider => {
        const settings = afroMessageSettingsFromEnv((k) =>
          config.get<string>(k),
        );
        return settings
          ? new AfroMessageOtpProvider(settings)
          : new NoopOtpProvider();
      },
    },
    SessionsService,
    RegistrationService,
    ProfileService,
    WorkerApprovalService,
    {
      provide: TOKEN_CONFIG,
      inject: [ConfigService],
      useFactory: (config: ConfigService): TokenConfig => ({
        privateKey: config.getOrThrow<string>('JWT_PRIVATE_KEY'),
        issuer: config.get<string>('JWT_ISSUER', JWT_ISSUER_DEFAULT),
        audience: config.get<string>('JWT_AUDIENCE', JWT_AUDIENCE_DEFAULT),
        ttlSeconds: Number(
          config.get('JWT_TTL_SECONDS', ACCESS_TOKEN_TTL_SECONDS),
        ),
      }),
    },
    {
      provide: BCRYPT_ROUNDS,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        Number(config.get('BCRYPT_ROUNDS', 12)),
    },
  ],
})
export class AuthModule {}
