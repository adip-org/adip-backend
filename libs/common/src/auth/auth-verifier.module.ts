import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { JwtAuthGuard } from './jwt-auth.guard';
import { ServiceTokenGuard } from './service-token.guard';

/**
 * Import once in every service's root module. Provides JwtAuthGuard
 * (verify user tokens with JWT_PUBLIC_KEY) and ServiceTokenGuard
 * (verify internal callers with INTERNAL_SERVICE_CREDENTIALS).
 * No signing key here: only the auth service signs tokens.
 */
@Global()
@Module({
  imports: [JwtModule.register({})],
  providers: [JwtAuthGuard, ServiceTokenGuard],
  exports: [JwtModule, JwtAuthGuard, ServiceTokenGuard],
})
export class AuthVerifierModule {}
