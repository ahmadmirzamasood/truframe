import { render, toPlainText } from "@react-email/render";
import { ActionEmail } from "./templates/action-email.tsx";
import { CommentEmail } from "./templates/comment-email.tsx";

export type EmailMessage = { to: string; subject: string; html: string; text: string };

export type AuthEmail =
  | { kind: "verify-email"; to: string; url: string }
  | { kind: "magic-link"; to: string; url: string }
  | { kind: "reset-password"; to: string; url: string };

const COPY = {
  "verify-email": {
    subject: "Verify your email for ZeroCanvas",
    heading: "Verify your email",
    intro: "Confirm this address to finish creating your ZeroCanvas account.",
    action: "Verify email",
    expiry: "1 hour",
  },
  "magic-link": {
    subject: "Your ZeroCanvas sign-in link",
    heading: "Sign in to ZeroCanvas",
    intro: "Use this link to sign in. It works once.",
    action: "Sign in",
    expiry: "5 minutes",
  },
  "reset-password": {
    subject: "Reset your ZeroCanvas password",
    heading: "Reset your password",
    intro: "Someone asked to reset the password for this account. Choose a new one here.",
    action: "Choose a new password",
    expiry: "1 hour",
  },
} as const;

export async function renderAuthEmail(email: AuthEmail): Promise<EmailMessage> {
  const copy = COPY[email.kind];
  const html = await render(
    <ActionEmail
      preview={copy.intro}
      heading={copy.heading}
      intro={copy.intro}
      action={copy.action}
      url={email.url}
      expiry={copy.expiry}
    />,
  );
  return { to: email.to, subject: copy.subject, html, text: toPlainText(html) };
}

export type CommentNotification = {
  to: string;
  /** Why this person is told: they were mentioned, or they are in the thread. */
  reason: "mention" | "reply";
  authorName: string;
  projectName: string;
  body: string;
  url: string;
};

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Comment text is user content: React escapes it in html, and it is clipped. */
export async function renderCommentEmail(n: CommentNotification): Promise<EmailMessage> {
  const author = clip(n.authorName, 80);
  const project = clip(n.projectName, 80);
  const heading =
    n.reason === "mention" ? `${author} mentioned you` : `${author} replied in a thread`;
  const intro = `On ${project}:`;
  const html = await render(
    <CommentEmail
      preview={`${heading} on ${project}`}
      heading={heading}
      intro={intro}
      quote={clip(n.body, 500)}
      url={n.url}
    />,
  );
  return {
    to: n.to,
    subject: `${heading} on ${project}`,
    html,
    text: toPlainText(html),
  };
}
