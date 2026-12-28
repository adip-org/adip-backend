import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { MailService } from './mail.service';
import { RESEND_CLIENT } from './resend.provider';

const configValues: Record<string, string> = {
  MAIL_FROM: 'ADIP <noreply@example.et>',
  APP_NAME: 'ADIP',
  APP_URL: 'https://app.example.et',
};

async function buildService(client: unknown) {
  const moduleRef = await Test.createTestingModule({
    providers: [
      MailService,
      { provide: RESEND_CLIENT, useValue: client },
      {
        provide: ConfigService,
        useValue: { get: (key: string) => configValues[key] },
      },
    ],
  }).compile();
  return moduleRef.get(MailService);
}

describe('MailService', () => {
  it('sends an email via Resend and returns its id', async () => {
    const client = {
      emails: {
        send: jest
          .fn()
          .mockResolvedValue({ data: { id: 'email-1' }, error: null }),
      },
    };
    const service = await buildService(client);

    await expect(
      service.sendEmail({
        to: 'farmer@example.et',
        subject: 'Hi',
        text: 'Hello',
      }),
    ).resolves.toBe('email-1');
    expect(client.emails.send).toHaveBeenCalledWith({
      from: 'ADIP <noreply@example.et>',
      to: 'farmer@example.et',
      subject: 'Hi',
      text: 'Hello',
    });
  });

  it('builds a verification link from a bare token', async () => {
    const client = {
      emails: {
        send: jest
          .fn<
            (input: {
              subject: string;
              text?: string;
              html?: string;
            }) => Promise<{ data: { id: string }; error: null }>
          >()
          .mockResolvedValue({ data: { id: 'email-2' }, error: null }),
      },
    };
    const service = await buildService(client);

    await service.sendVerificationEmail('farmer@example.et', 'tok en/+');

    const sent = (
      client.emails.send.mock.calls as unknown as [
        [{ subject: string; text: string; html: string }],
      ]
    )[0][0];
    expect(sent.subject).toBe('Verify your ADIP account');
    expect(sent.text).toContain(
      'https://app.example.et/verify-email?token=tok%20en%2F%2B',
    );
    expect(sent.html).toContain('Verify my email');
  });

  it('accepts a full verification URL', async () => {
    const client = {
      emails: {
        send: jest
          .fn<
            (input: { text?: string }) => Promise<{
              data: { id: string };
              error: null;
            }>
          >()
          .mockResolvedValue({ data: { id: 'email-3' }, error: null }),
      },
    };
    const service = await buildService(client);

    await service.sendVerificationEmail(
      'farmer@example.et',
      'https://app.example.et/verify?token=abc',
    );

    expect(
      (client.emails.send.mock.calls as unknown as [[{ text: string }]])[0][0]
        .text,
    ).toContain('https://app.example.et/verify?token=abc');
  });

  it('throws when Resend returns an error', async () => {
    const client = {
      emails: {
        send: jest.fn().mockResolvedValue({
          data: null,
          error: { name: 'validation_error', message: 'bad from address' },
        }),
      },
    };
    const service = await buildService(client);

    await expect(
      service.sendEmail({
        to: 'farmer@example.et',
        subject: 'Hi',
        text: 'Hello',
      }),
    ).rejects.toThrow('Failed to send email');
  });

  it('fails clearly when Resend is not configured', async () => {
    const service = await buildService(null);

    await expect(
      service.sendVerificationEmail('farmer@example.et', 'token'),
    ).rejects.toThrow(/Resend is not configured/);
  });
});
