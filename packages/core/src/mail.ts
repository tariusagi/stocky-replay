import { Resend } from 'resend';

/**
 * Sends the app's email through Resend. Sending from `mail.stockyinvest.com` needs its DNS records (SPF, DKIM, DMARC) in place,
 * or the mail is filtered as spam.
 *
 * Shared by the web app and the gateway, so both send the same way and follow the same rule. Without `RESEND_API_KEY` in
 * development, the mail is printed to the console instead, so the links can be followed locally. In production a missing key
 * is an error: a sign-up that sends no mail would strand the account.
 *
 * Imported as `@stocky/core/mail`, not from the package root: the root is also read by browser code, and this file loads the
 * Resend client.
 */
const FROM = process.env.MAIL_FROM ?? 'Stocky <no-reply@mail.stockyinvest.com>';

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
}

export async function sendMail({ to, subject, text }: OutgoingMail): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    if (process.env.NODE_ENV === 'production') throw new Error('RESEND_API_KEY must be set in production to send email.');
    console.log(`[mail] (not sent, no RESEND_API_KEY) to ${to}: ${subject}\n${text}`);
    return;
  }

  const { error } = await new Resend(key).emails.send({ from: FROM, to, subject, text });
  if (error) throw new Error(`Resend refused the mail to ${to}: ${error.message}`);
}
