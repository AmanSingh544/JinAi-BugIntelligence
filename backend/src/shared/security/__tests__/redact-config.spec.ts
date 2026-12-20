import { mergeConfig, redactConfig, SECRET_MASK } from '../redact-config';

describe('redactConfig', () => {
  it('masks credentials at any depth and keeps other fields', () => {
    const out = redactConfig({
      domain: 'acme.atlassian.net',
      apiToken: 'tok-123',
      smtp_pass: 'hunter2',
      webhook_url: 'https://hooks.slack.com/services/T0/B0/secret',
      auth: {
        type: 'bearer',
        token: 'abc',
        username: 'bot',
        password: 'pw',
        apiKey: 'k',
      },
      projectKey: 'BUG',
    });
    expect(out).toEqual({
      domain: 'acme.atlassian.net',
      apiToken: SECRET_MASK,
      smtp_pass: SECRET_MASK,
      webhook_url: `https://hooks.slack.com/${SECRET_MASK}`,
      auth: {
        type: 'bearer',
        token: SECRET_MASK,
        username: 'bot',
        password: SECRET_MASK,
        apiKey: SECRET_MASK,
      },
      projectKey: 'BUG',
    });
  });

  it('returns {} for non-objects', () => {
    expect(redactConfig(null)).toEqual({});
    expect(redactConfig('x')).toEqual({});
  });
});

describe('mergeConfig', () => {
  const stored = {
    smtp_host: 'mail.example.com',
    smtp_pass: 'real-pass',
    webhook_url: 'https://hooks.slack.com/services/T0/B0/real',
    auth: { type: 'bearer', token: 'real-token' },
    old_field: 'x',
  };

  it('keeps stored secrets when the masked value is sent back', () => {
    const { old_field: _dropped, ...rest } = redactConfig(stored);
    const update = { ...rest, smtp_host: 'smtp.example.com' };
    expect(mergeConfig(stored, update)).toEqual({
      smtp_host: 'smtp.example.com',
      smtp_pass: 'real-pass',
      webhook_url: 'https://hooks.slack.com/services/T0/B0/real',
      auth: { type: 'bearer', token: 'real-token' },
    });
  });

  it('accepts new secrets and replaces the config', () => {
    expect(mergeConfig(stored, { smtp_pass: 'new-pass' })).toEqual({
      smtp_pass: 'new-pass',
    });
  });
});
