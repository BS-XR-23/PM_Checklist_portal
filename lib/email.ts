import "server-only";
import nodemailer, { type Transporter } from "nodemailer";

// Outgoing email over the company's own SMTP relay or Microsoft 365 mailbox —
// no paid email service. Configured entirely by environment variables; when
// SMTP_HOST is missing, email is simply off: in-app alerts still work, and
// callers get { sent: false } instead of an error.
//
//   SMTP_HOST, SMTP_PORT (default 587), SMTP_SECURE ("true" for port 465),
//   SMTP_USER, SMTP_PASS, EMAIL_FROM (defaults to SMTP_USER)

export function isEmailConfigured(): boolean {
  return !!process.env.SMTP_HOST;
}

export function emailFrom(): string {
  return process.env.EMAIL_FROM || process.env.SMTP_USER || "pm-portal@localhost";
}

/** Absolute base URL for links in emails and the calendar feed. */
export function appBaseUrl(): string {
  return (process.env.APP_BASE_URL || process.env.NEXTAUTH_URL || "http://localhost:3000").replace(/\/+$/, "");
}

let transporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT || 587);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE === "true" || port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transporter;
}

export type OutgoingEmail = {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: { filename: string; content: Buffer; contentType?: string }[];
};

export async function sendEmail(mail: OutgoingEmail): Promise<{ sent: boolean; error?: string }> {
  if (!isEmailConfigured()) return { sent: false, error: "Email is not configured (SMTP_HOST is not set)." };
  try {
    await getTransporter().sendMail({ from: emailFrom(), ...mail });
    return { sent: true };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : String(err) };
  }
}
