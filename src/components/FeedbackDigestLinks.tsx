import { Link } from "@tanstack/react-router";
import type { NotificationRow } from "@/lib/notifications";
import { FEEDBACK_REASONS } from "@/lib/tech-feedback";
import { useI18n } from "@/lib/i18n";

/** "Feedback this month" block inside the monthly admin notice (public names and counts only). */
export function FeedbackDigestLinks({ row }: { row: NotificationRow }) {
  const { tx } = useI18n();
  if (!row.feedback_items?.length) return null;
  return (
    <div className="mt-2 space-y-1 text-sm font-normal">
      <p className="text-xs font-medium text-muted-foreground">{tx("Feedback this month")}</p>
      <ol className="list-decimal space-y-0.5 ps-5">
        {row.feedback_items.map((i) => (
          <li key={i.id}>
            <Link
              to="/tech/$itemId"
              params={{ itemId: i.id }}
              className="text-primary underline break-words"
            >
              {i.name ?? ""}
            </Link>{" "}
            <span className="text-muted-foreground">
              · {tx("{p}% helpful", { p: i.helpfulPct })}
              {i.reasons.length > 0 &&
                ` · ${i.reasons
                  .map((r) => {
                    const label = FEEDBACK_REASONS.find((x) => x.id === r.reason)?.label;
                    return label ? tx(label) : r.reason;
                  })
                  .join(", ")}`}
            </span>
          </li>
        ))}
      </ol>
      <Link
        to="/manage"
        search={{ section: "activity", tab: "feedback" }}
        className="text-primary underline"
      >
        {tx("Open feedback report")}
      </Link>
    </div>
  );
}
