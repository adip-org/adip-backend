import { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';

export const RESEND_CLIENT = Symbol('RESEND_CLIENT');

/** The slice of the Resend SDK the mail service uses (mockable). */
export interface ResendClient {
  emails: {
    send: Resend['emails']['send'];
  };
}

export const resendProvider: Provider = {
  provide: RESEND_CLIENT,
  inject: [ConfigService],
  useFactory: (config: ConfigService): ResendClient | null => {
    const apiKey = config.get<string>('RESEND_API_KEY');
    return apiKey ? new Resend(apiKey) : null;
  },
};
