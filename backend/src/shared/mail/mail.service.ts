import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

export type MailResult = 'sent' | 'not_configured';

/**
 * Sends account emails (invitations) through the SMTP server in SMTP_HOST.
 * Same rules as the auth emails: SMTP_USER/SMTP_PASS are optional, and a
 * missing SMTP_HOST is reported as 'not_configured' instead of failing.
 * Send errors are thrown so callers can decide how to report them.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly config: ConfigService) {}

  isConfigured(): boolean {
    return Boolean(this.config.get<string>('SMTP_HOST'));
  }

  async send(msg: {
    to: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<MailResult> {
    const host = this.config.get<string>('SMTP_HOST');
    if (!host) {
      this.logger.warn(`Email "${msg.subject}" not sent: SMTP_HOST is not set`);
      return 'not_configured';
    }
    const port =
      Number(this.config.get<string | number>('SMTP_PORT') ?? 587) || 587;
    const user = this.config.get<string>('SMTP_USER');
    const pass = this.config.get<string>('SMTP_PASS');
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      ...(user ? { auth: { user, pass: pass ?? '' } } : {}),
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
    });
    const from =
      this.config.get<string>('SMTP_FROM') ??
      (user
        ? `"Bug Intelligence" <${user}>`
        : 'accounts@bugintelligence.local');
    await transporter.sendMail({ from, ...msg });
    return 'sent';
  }
}

/** Escape text for safe use inside an HTML email body. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
