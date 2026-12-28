import {
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RESEND_CLIENT, type ResendClient } from './resend.provider';

export interface SendEmailInput {
  to: string | string[];
  subject: string;
  html?: string;
  text?: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(
    @Inject(RESEND_CLIENT) private readonly resend: ResendClient | null,
    private readonly config: ConfigService,
  ) {}

  private client(): ResendClient {
    if (!this.resend) {
      throw new ServiceUnavailableException(
        'Resend is not configured: set RESEND_API_KEY and MAIL_FROM',
      );
    }
    return this.resend;
  }

  /** Sends an email via Resend. Returns the Resend email id. */
  async sendEmail(input: SendEmailInput): Promise<string> {
    const from = this.config.get<string>('MAIL_FROM');
    if (!from) {
      throw new ServiceUnavailableException(
        'Resend is not configured: set RESEND_API_KEY and MAIL_FROM',
      );
    }
    const { data, error } = await this.client().emails.send({
      from,
      to: input.to,
      subject: input.subject,
      ...(input.html !== undefined ? { html: input.html } : {}),
      ...(input.text !== undefined ? { text: input.text } : {}),
    } as Parameters<ResendClient['emails']['send']>[0]);
    if (error || !data) {
      this.logger.error(
        `Resend failed to send email: ${error?.name ?? 'unknown'} ${error?.message ?? ''}`,
      );
      throw new InternalServerErrorException('Failed to send email');
    }
    return data.id;
  }

  /**
   * Sends the signup verification email. Accepts either a full verification
   * URL or a bare token (the link is then built from APP_URL).
   */
  async sendVerificationEmail(to: string, tokenOrUrl: string): Promise<string> {
    const appName = this.config.get<string>('APP_NAME') ?? 'ADIP';
    const url = /^https?:\/\//.test(tokenOrUrl)
      ? tokenOrUrl
      : `${(this.config.get<string>('APP_URL') ?? 'http://localhost:3000').replace(/\/$/, '')}/verify-email?token=${encodeURIComponent(tokenOrUrl)}`;

    return this.sendEmail({
      to,
      subject: `Verify your ${appName} account`,
      text:
        `Welcome to ${appName}. Verify your email address by opening this link:\n\n${url}\n\n` +
        'If you did not create an account, you can ignore this email.',
      html:
        `<p>Welcome to ${appName}.</p>` +
        `<p>Verify your email address by clicking the link below:</p>` +
        `<p><a href="${url.replace(/"/g, '&quot;')}">Verify my email</a></p>` +
        '<p>If you did not create an account, you can ignore this email.</p>',
    });
  }
}
