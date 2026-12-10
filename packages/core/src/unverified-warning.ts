/**
 * The email that warns an account its address is still unconfirmed, and that the account will be deleted if it is not.
 *
 * Written in the language the owner saved (Vietnamese or English), and in plain words: the date, the address, what happens on
 * that date, and how to confirm. Pure, so the gateway's job and the tests read the same text. The dates are read on Vietnam's
 * clock, as the rest of the app reads them.
 */

/** The languages the app is written in. */
export type MailLocale = 'en' | 'vi';

/** A saved interface language as a mail language: Vietnamese when chosen, English otherwise. */
export function mailLocale(saved: string | null | undefined): MailLocale {
  return saved === 'vi' ? 'vi' : 'en';
}

const VIETNAM_TIME_ZONE = 'Asia/Ho_Chi_Minh';

/**
 * A date as a reader of that language writes it, on Vietnam's clock: "16 November 2026", or "16 tháng 11 năm 2026".
 *
 * Put together from its parts rather than left to `Intl`, whose Vietnamese long form is "16 tháng 11, 2026": the words of a mail
 * are fixed here, so they read the same on every host.
 */
export function mailDate(at: Date, locale: MailLocale): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: VIETNAM_TIME_ZONE, day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(at);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const day = value('day');
  const month = value('month');
  const year = value('year');
  if (locale === 'vi') return `${day} tháng ${month} năm ${year}`;
  const name = new Intl.DateTimeFormat('en-GB', { timeZone: VIETNAM_TIME_ZONE, month: 'long' }).format(at);
  return `${day} ${name} ${year}`;
}

export interface UnverifiedWarningInput {
  locale: MailLocale;
  email: string;
  /** The day the grace period ends: the last day the address can be confirmed without the account being deleted later. */
  deadline: Date;
  /** The day the account is deleted if it is still unconfirmed: three days after the deadline. */
  deleteOn: Date;
  /** Where the account signs in, so it can ask for the confirmation again. */
  signInUrl: string;
}

/** The subject and the plain text of the warning. */
export function unverifiedWarningMail(input: UnverifiedWarningInput): { subject: string; text: string } {
  const deadline = mailDate(input.deadline, input.locale);
  const deleteOn = mailDate(input.deleteOn, input.locale);
  if (input.locale === 'vi') {
    return {
      subject: `Xác nhận email Stocky trước ngày ${deadline}`,
      text: [
        `Tài khoản Stocky của bạn (${input.email}) chưa xác nhận địa chỉ email.`,
        '',
        `Hạn xác nhận là ngày ${deadline}. Nếu đến lúc đó email vẫn chưa được xác nhận, tài khoản và toàn bộ dữ liệu của bạn sẽ bị xoá sau 3 ngày, tức là vào ngày ${deleteOn}.`,
        '',
        `Để xác nhận, hãy đăng nhập tại ${input.signInUrl} rồi bấm "Gửi lại email" trên thanh thông báo ở đầu trang. Chúng tôi sẽ gửi cho bạn một liên kết xác nhận mới.`,
        '',
        'Nếu bạn không đăng ký tài khoản này, bạn có thể bỏ qua email này. Tài khoản sẽ được xoá theo thời hạn trên nếu không có ai xác nhận.',
      ].join('\n'),
    };
  }
  return {
    subject: `Confirm your Stocky email by ${deadline}`,
    text: [
      `Your Stocky account for ${input.email} has not confirmed its email address.`,
      '',
      `The deadline to confirm it is ${deadline}. If it is still not confirmed by then, the account and all its data will be deleted three days later, on ${deleteOn}.`,
      '',
      `To confirm, sign in at ${input.signInUrl} and use "Send the email again" in the banner at the top of the page. We will send you a new confirmation link.`,
      '',
      'If you did not sign up for this account, you can ignore this email. The account will be deleted on the date above if nobody confirms it.',
    ].join('\n'),
  };
}
