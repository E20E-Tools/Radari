/**
 * Email center: every email the radar can send, who gets it and how it is delivered.
 * Switches live in `email_topics` (all off by default). Delivery needs the provider secrets
 * (RESEND_API_KEY + COMMITTEE_FROM_EMAIL) and a schedule for the matching job.
 */
export type EmailDelivery =
  | "bridge" // email copy of an in-app notification, for people who ticked "Also email me"
  | "committee" // committee invitations, packs and minutes (released in Committee settings)
  | "job" // its own scheduled job
  | "auth" // Supabase Auth (invites, password reset)
  | "manual"; // sent by a person from the page

export interface EmailTopic {
  key: string;
  title: string;
  who: string;
  when: string;
  delivery: EmailDelivery;
  /** Has its own switch in email_topics (bridge topics). */
  switchable: boolean;
  sample: { subject: string; body: string };
}

const site = "the Technology Radar";

export const EMAIL_TOPICS: EmailTopic[] = [
  {
    key: "request_updates",
    title: "Request status updates",
    who: "The person who sent the request",
    when: "Returned for information, approved, approved with changes, rejected or applied",
    delivery: "bridge",
    switchable: true,
    sample: {
      subject: "Your request was returned for more information",
      body: `Your request "Apache Kafka" needs more information before a decision.\n\nMissing:\n- Licence and cost\n- Teams or projects that will use it\n\nOpen your request on ${site} to update it.`,
    },
  },
  {
    key: "request_new",
    title: "New request to review",
    who: "Administrators",
    when: "Someone sends a new request",
    delivery: "bridge",
    switchable: true,
    sample: {
      subject: "New request to review: Apache Kafka",
      body: `A new request is waiting for a decision.\n\nTechnology: Apache Kafka\nType: Add a new technology\n\nOpen the review queue on ${site}.`,
    },
  },
  {
    key: "committee_notices",
    title: "Committee notices",
    who: "Committee members",
    when: "Items and decisions that need their attention (in-app committee notices)",
    delivery: "bridge",
    switchable: true,
    sample: {
      subject: "Committee: an item is ready for your vote",
      body: `GOV-12 "Move Jenkins to Hold" is open for voting until Thursday.\n\nOpen GovCom on ${site} to vote.`,
    },
  },
  {
    key: "followed_changes",
    title: "Changes to technologies you follow",
    who: "Followers of the technology",
    when: "A followed technology moves ring, changes section or appears in a new edition",
    delivery: "bridge",
    switchable: true,
    sample: {
      subject: "Jenkins moved to Hold",
      body: `A technology you follow changed.\n\nJenkins: Trial → Hold\nReason: replaced by GitHub Actions for new pipelines.\n\nOpen Jenkins on ${site}.`,
    },
  },
  {
    key: "committee_pack",
    title: "Meeting invitation, pre-read pack and minutes",
    who: "Committee members",
    when: "A meeting is scheduled and when its minutes are approved",
    delivery: "committee",
    switchable: false,
    sample: {
      subject: "Committee meeting on 4 Dec — pre-read pack",
      body: "The agenda and pre-read pack for the next meeting are attached.",
    },
  },
  {
    key: "review_due",
    title: "Review due reminders",
    who: "Technology owners",
    when: "A technology's review date is close or overdue",
    delivery: "job",
    switchable: false,
    sample: {
      subject: "Review due: Sigstore Cosign (4 Dec)",
      body: `Sigstore Cosign is due for its periodic review on 4 Dec.\n\nOpen it on ${site} to confirm or move it.`,
    },
  },
  {
    key: "weekly_digest",
    title: "Weekly summary",
    who: "People who chose a weekly email",
    when: "Once a week",
    delivery: "job",
    switchable: false,
    sample: {
      subject: "This week on the Technology Radar",
      body: "3 technologies moved, 1 decision, 2 reviews due next week.",
    },
  },
  {
    key: "monthly_report",
    title: "Monthly summary for administrators",
    who: "Active administrators",
    when: "Once a month (its own scheduled job and switch)",
    delivery: "job",
    switchable: false,
    sample: {
      subject: "Technology Radar: monthly summary (2026-11)",
      body: "• Radar summary: 24 technologies · 3 new\n• Recent changes: 4 moves in 31 days\n• Reviews: 2 overdue · 3 due in 30 days\n\nOpen Settings → Reports for the full tables.",
    },
  },
  {
    key: "quarterly_report",
    title: "Quarterly management report",
    who: "Recipients an administrator chose (Settings → Reports)",
    when: "Once a quarter, for the quarter just ended (its own job; schedule switch off by default)",
    delivery: "job",
    switchable: false,
    sample: {
      subject: "Technology Radar: quarterly report (Q3 2026)",
      body: "• Radar: 24 technologies\n• Ring movements: 4\n• New: 2 · Retired: 1\n\nThe full report is attached as a PDF.",
    },
  },
  {
    key: "exec_briefing",
    title: "Executive briefing",
    who: "The admin who writes it (to forward to leadership)",
    when: "On demand from Settings → AI tools",
    delivery: "manual",
    switchable: false,
    sample: {
      subject: "Technology Radar briefing — last 90 days",
      body: "Headline, highlights, ring changes, committee decisions, risks and next steps.",
    },
  },
  {
    key: "account",
    title: "Account invitations and password reset",
    who: "The account owner",
    when: "An admin creates an account or someone resets a password",
    delivery: "auth",
    switchable: false,
    sample: { subject: "Reset your password", body: "Sent by Supabase Auth." },
  },
];

export const BRIDGE_TOPICS = EMAIL_TOPICS.filter((t) => t.switchable).map((t) => t.key);

/** Plain-text email body for one in-app notification (bridge). */
export function notificationEmailText(n: {
  title: string;
  requestId: string | null;
  itemId: string | null;
  topic: string;
  site: string;
}): { subject: string; text: string } {
  const link = n.requestId
    ? `${n.site}/requests/${encodeURIComponent(n.requestId)}`
    : n.itemId
      ? `${n.site}/tech/${encodeURIComponent(n.itemId)}`
      : n.topic === "committee_notices"
        ? `${n.site}/manage/committee`
        : `${n.site}/notifications`;
  const subject = `Technology Radar — ${n.title}`.slice(0, 200);
  const text = [
    n.title,
    "",
    `Open: ${link}`,
    "",
    "You get this because you asked for email copies of your notifications.",
    `Change it in Notifications: ${n.site}/notifications`,
  ]
    .join("\n")
    .slice(0, 5000);
  return { subject, text };
}
