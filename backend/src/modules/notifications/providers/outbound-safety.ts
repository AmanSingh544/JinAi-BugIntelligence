import {
  isHostAllowed,
  isUrlAllowedResolved,
} from '../../../shared/security/ssrf.guard';
import { ProviderError } from '../../integrations/providers/provider-error';

/** Ports a notification email channel may use to reach an SMTP server. */
export const ALLOWED_SMTP_PORTS = [25, 465, 587, 2525];

const WEBHOOK_TIMEOUT_MS = 10_000;

/**
 * Returns a reason the channel config is unsafe, or null if it is fine.
 * Webhooks must be http(s) URLs whose host resolves only to public addresses;
 * SMTP servers must be public hosts on a standard mail port. This keeps alert
 * channels from being used to reach or scan the server's private network.
 */
export async function unsafeChannelConfigReason(
  providerId: string,
  config: Record<string, unknown>,
): Promise<string | null> {
  if (providerId === 'slack' || providerId === 'teams') {
    const url = config.webhook_url;
    if (typeof url !== 'string' || url.trim() === '') {
      return 'webhook_url is required';
    }
    if (!(await isUrlAllowedResolved(url.trim()))) {
      return 'webhook_url must be a public http(s) address (internal, private and localhost addresses are not allowed)';
    }
    return null;
  }
  if (providerId === 'email') {
    const host = config.smtp_host;
    if (typeof host !== 'string' || host.trim() === '') {
      return 'smtp_host is required';
    }
    const port =
      config.smtp_port === undefined ? 587 : Number(config.smtp_port);
    if (!ALLOWED_SMTP_PORTS.includes(port)) {
      return `smtp_port must be one of ${ALLOWED_SMTP_PORTS.join(', ')}`;
    }
    if (!(await isHostAllowed(host))) {
      return 'smtp_host must be a public mail server (internal, private and localhost addresses are not allowed)';
    }
    return null;
  }
  return null;
}

/**
 * POSTs JSON to a webhook after re-checking the destination. Redirects are not
 * followed (a public URL could otherwise bounce the request inside), and the
 * request is bounded by a timeout. A blocked destination is a permanent
 * ProviderError, so the notification is not retried.
 */
export async function postToWebhook(
  providerId: string,
  url: string,
  body: unknown,
): Promise<Response> {
  if (typeof url !== 'string' || !(await isUrlAllowedResolved(url))) {
    throw new ProviderError({
      providerId,
      message:
        'Webhook URL blocked by outbound policy (must be a public http(s) address)',
      statusCode: 400,
    });
  }
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'manual',
    signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
  });
}

/** Throws a permanent ProviderError if the SMTP host/port is not allowed. */
export async function assertSafeSmtpServer(
  providerId: string,
  host: unknown,
  port: unknown,
): Promise<void> {
  const reason = await unsafeChannelConfigReason('email', {
    smtp_host: host,
    smtp_port: port,
  });
  if (reason) {
    throw new ProviderError({ providerId, message: reason, statusCode: 400 });
  }
}
