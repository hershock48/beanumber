/**
 * Gmail API Service
 * Handles Gmail API authentication and email sending via Google Workspace
 *
 * This module follows the WAT architecture pattern:
 * - Returns structured results { success, data?, error? }
 * - Never throws unhandled exceptions
 * - Logs all operations
 */

import { google } from 'googleapis';
import { logger } from './logger';
import { fromHeader } from './from-header';
import { getEmailConfig, isGmailConfigured } from './env';

// ============================================================================
// TYPES
// ============================================================================

export interface GmailSendOptions {
  to: string | string[];
  from?: string;
  /** The name shown next to the address in the inbox. */
  fromName?: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  /**
   * Extra MIME headers to append. Used for RFC 8058 one-click unsubscribe
   * (`List-Unsubscribe`, `List-Unsubscribe-Post`) and any other per-message
   * routing signals. Keys are copied verbatim — the caller is responsible
   * for correct casing.
   */
  headers?: Record<string, string>;
  /**
   * When true, send as text/plain only (no multipart, no HTML).
   * Required for carrier email-to-SMS gateways which choke on MIME.
   */
  plainTextOnly?: boolean;
}

export interface GmailSendResult {
  success: boolean;
  data?: {
    messageId: string;
    provider: 'gmail';
  };
  error?: string;
}

// ============================================================================
// GMAIL CLIENT
// ============================================================================

let gmailClient: ReturnType<typeof google.gmail> | null = null;

/**
 * Initialize Gmail API client with OAuth2
 * Returns null if Gmail is not configured
 */
function getGmailClient(): ReturnType<typeof google.gmail> | null {
  if (gmailClient) {
    return gmailClient;
  }

  if (!isGmailConfigured()) {
    return null;
  }

  const config = getEmailConfig();

  const oauth2Client = new google.auth.OAuth2(
    config.gmailClientId,
    config.gmailClientSecret,
    'urn:ietf:wg:oauth:2.0:oob' // Redirect URI for installed apps
  );

  // Set the refresh token
  oauth2Client.setCredentials({
    refresh_token: config.gmailRefreshToken,
  });

  // Create Gmail API client
  gmailClient = google.gmail({
    version: 'v1',
    auth: oauth2Client,
  });

  return gmailClient;
}

/**
 * Create a MIME message for Gmail API
 */
function createMessage(
  to: string | string[],
  from: string,
  subject: string,
  html: string,
  text?: string,
  replyTo?: string,
  extraHeaders?: Record<string, string>,
  plainTextOnly?: boolean
): string {
  const recipients = Array.isArray(to) ? to.join(', ') : to;
  const textContent = text || stripHtml(html);

  // Extra headers go BEFORE Content-Type so the MIME boundary stays intact.
  // We sanitize values — any embedded CR/LF is a classic header-injection
  // vector in raw-MIME email senders.
  const extraHeaderLines = extraHeaders
    ? Object.entries(extraHeaders)
        .filter(([k, v]) => k && v)
        .map(([k, v]) => `${k}: ${String(v).replace(/[\r\n]+/g, ' ')}`)
    : [];

  // RFC 2047: encode Subject as base64 UTF-8 so non-ASCII characters
  // (middot, em-dash, curly quotes, etc.) survive MIME transport.
  const encodedSubject = /[^\x20-\x7E]/.test(subject)
    ? `=?UTF-8?B?${Buffer.from(subject, 'utf-8').toString('base64')}?=`
    : subject;

  // Build common headers
  const headerLines = [
    `To: ${recipients}`,
    `From: ${from}`,
    `Subject: ${encodedSubject}`,
  ];
  if (replyTo) headerLines.push(`Reply-To: ${replyTo}`);
  for (const line of extraHeaderLines) headerLines.push(line);
  headerLines.push('MIME-Version: 1.0');

  // Plain text mode for SMS gateways — no multipart, no HTML.
  // Carrier gateways (T-Mobile, AT&T, etc.) choke on multipart MIME.
  if (plainTextOnly) {
    headerLines.push('Content-Type: text/plain; charset=utf-8');
    const message = [
      ...headerLines,
      '',  // blank line separating headers from body (REQUIRED by MIME)
      textContent,
    ].join('\r\n');
    return Buffer.from(message)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  }

  // Full multipart/alternative for real email clients
  // IMPORTANT: MIME requires blank lines to separate headers from body
  // content and each part's headers from its content.
  headerLines.push('Content-Type: multipart/alternative; boundary="boundary123"');

  const message = [
    ...headerLines,
    '',  // blank line separating headers from body (REQUIRED by MIME)
    '--boundary123',
    'Content-Type: text/plain; charset=utf-8',
    '',  // blank line before plain text content (REQUIRED by MIME)
    textContent,
    '',
    '--boundary123',
    'Content-Type: text/html; charset=utf-8',
    '',  // blank line before HTML content (REQUIRED by MIME)
    html,
    '',
    '--boundary123--',
  ].join('\r\n');

  // Encode to base64url format (Gmail API requirement)
  return Buffer.from(message)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Send email via Gmail API
 *
 * @param options - Email sending options
 * @returns Structured result with success/failure and data/error
 *
 * @example
 * const result = await sendEmailViaGmail({
 *   to: 'user@example.com',
 *   subject: 'Hello',
 *   html: '<p>Hello World</p>'
 * });
 * if (result.success) {
 *   console.log('Sent:', result.data?.messageId);
 * } else {
 *   console.error('Failed:', result.error);
 * }
 */
export async function sendEmailViaGmail(options: GmailSendOptions): Promise<GmailSendResult> {
  // Validate Gmail is configured
  if (!isGmailConfigured()) {
    logger.warn('Gmail send attempted but Gmail is not configured');
    return {
      success: false,
      error: 'Gmail is not configured. Set GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, and GMAIL_REFRESH_TOKEN environment variables.',
    };
  }

  // Validate required fields
  if (!options.to || (Array.isArray(options.to) && options.to.length === 0)) {
    return {
      success: false,
      error: 'Email recipient (to) is required.',
    };
  }

  if (!options.subject) {
    return {
      success: false,
      error: 'Email subject is required.',
    };
  }

  if (!options.html) {
    return {
      success: false,
      error: 'Email content (html) is required.',
    };
  }

  try {
    const config = getEmailConfig();
    const gmail = getGmailClient();

    if (!gmail) {
      return {
        success: false,
        error: 'Failed to initialize Gmail client.',
      };
    }

    const fromAddress = options.from || config.gmailUserEmail || config.fromEmail;
    const recipients = Array.isArray(options.to) ? options.to : [options.to];

    // Create the message
    const rawMessage = createMessage(
      options.to,
      fromHeader(fromAddress, options.fromName),
      options.subject,
      options.html,
      options.text,
      options.replyTo,
      options.headers,
      options.plainTextOnly
    );

    // Send the message
    const response = await gmail.users.messages.send({
      userId: 'me',
      requestBody: {
        raw: rawMessage,
      },
    });

    const messageId = response.data.id || 'unknown';

    logger.info('Email sent successfully via Gmail', {
      to: recipients.map(r => logger.maskEmail(r)),
      subject: options.subject,
      messageId,
    });

    return {
      success: true,
      data: {
        messageId,
        provider: 'gmail',
      },
    };
  } catch (error: unknown) {
    const err = error as { code?: number; message?: string; response?: { data?: unknown } };
    const recipients = Array.isArray(options.to) ? options.to : [options.to];

    logger.error('Failed to send email via Gmail', {
      to: recipients.map(r => logger.maskEmail(r)),
      subject: options.subject,
      error: err.message,
      details: err.response?.data,
    });

    // Return specific error messages for known Gmail API errors
    if (err.code === 401) {
      return {
        success: false,
        error: 'Gmail authentication failed. Please check your refresh token.',
      };
    } else if (err.code === 403) {
      return {
        success: false,
        error: 'Gmail API permission denied. Please check your OAuth scopes.',
      };
    } else if (err.code === 429) {
      return {
        success: false,
        error: 'Gmail API rate limit exceeded. Please try again later.',
      };
    }

    return {
      success: false,
      error: err.message || 'Failed to send email via Gmail.',
    };
  }
}

// Re-export isGmailConfigured from env.ts for backwards compatibility
export { isGmailConfigured } from './env';

/**
 * Helper function to strip HTML tags for plain text fallback
 */
function stripHtml(html: string): string {
  return html
    .replace(/<style[^>]*>.*?<\/style>/gi, '')
    .replace(/<script[^>]*>.*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
