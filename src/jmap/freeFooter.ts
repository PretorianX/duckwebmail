export const FREE_WEBMAIL_FOOTER_TEXT = "Sent with AeloMail webmail. https://aelomail.com";

export const FREE_WEBMAIL_FOOTER_HTML =
  '<p>Sent with <a href="https://aelomail.com">AeloMail</a> webmail.</p>';

export function appendFreeWebmailFooter(html: string): string {
  const body = html.trim();
  if (body === "") return FREE_WEBMAIL_FOOTER_HTML;
  return `${body}${FREE_WEBMAIL_FOOTER_HTML}`;
}
