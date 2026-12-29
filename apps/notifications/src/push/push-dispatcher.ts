import { Injectable, Logger } from '@nestjs/common';
import { SmsContactAdapter } from '../sms/sms-contact.adapter';
import { SmsSender } from '../sms/sms-sender';
import { DeviceTokensRepository } from './device-tokens.repository';
import { PushSender } from './push-sender';

/** Generic push text: never the reply body, symptoms or the farmer's data. */
export const PUSH_TITLE = 'Expert replied';
export const PUSH_BODY = 'Your crop report has a reply.';

/** Generic SMS text (CR-005): no case details, no advice, no links. */
export const SMS_REPLY_TEXT =
  'FarmWise: An expert replied to your crop report. Open the FarmWise app to read it.';

/**
 * Alerts the farmer that a stored reply is waiting. Best effort: called after
 * the inbox row is saved and never throws, so delivery never undoes the inbox.
 *
 * 1. OS push (CR-004) to the farmer's registered devices.
 * 2. If no device took the push (push off, no devices, all tokens dead, or the
 *    provider failed), one SMS through AfroMessage (CR-005), so farmers
 *    without the app open, or on a basic phone, still hear about it.
 */
@Injectable()
export class PushDispatcher {
  private readonly logger = new Logger(PushDispatcher.name);

  constructor(
    private readonly tokens: DeviceTokensRepository,
    private readonly sender: PushSender,
    private readonly sms: SmsSender,
    private readonly contacts: SmsContactAdapter,
  ) {}

  async notifyReply(
    recipientId: string,
    caseId: string,
    notificationId: string,
  ): Promise<void> {
    const pushed = await this.tryPush(recipientId, caseId, notificationId);
    if (!pushed) await this.trySms(recipientId);
  }

  /** True when at least one device token accepted the push. */
  private async tryPush(
    recipientId: string,
    caseId: string,
    notificationId: string,
  ): Promise<boolean> {
    if (!this.sender.enabled) return false;
    try {
      const tokens = await this.tokens.tokensForUser(recipientId);
      if (tokens.length === 0) return false;
      const { invalidTokens } = await this.sender.send(tokens, {
        title: PUSH_TITLE,
        body: PUSH_BODY,
        data: { caseId, notificationId },
      });
      if (invalidTokens.length > 0) {
        await this.tokens.removeTokens(invalidTokens);
      }
      return invalidTokens.length < tokens.length;
    } catch (err) {
      this.logger.warn(`push dispatch failed: ${errorCode(err)}`);
      return false;
    }
  }

  private async trySms(recipientId: string): Promise<void> {
    if (!this.sms.enabled) return;
    try {
      const phone = await this.contacts.phoneFor(recipientId);
      if (!phone) return;
      await this.sms.send(phone, SMS_REPLY_TEXT);
    } catch (err) {
      // Code only: never the phone number or the message.
      this.logger.warn(`sms dispatch failed: ${errorCode(err)}`);
    }
  }
}

function errorCode(err: unknown): string {
  const raw = (err as { code?: unknown } | null)?.code;
  if (typeof raw === 'string') return raw;
  return err instanceof Error ? err.name : 'unknown';
}
