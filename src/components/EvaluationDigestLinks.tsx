import { Link } from "@tanstack/react-router";
import type { NotificationRow } from "@/lib/notifications";
import { useI18n } from "@/lib/i18n";
export function EvaluationDigestLinks({ row }: { row: NotificationRow }) {
  const { tx } = useI18n();
  if (!row.evaluation_items?.length) return null;
  return (
    <div className="mt-2 space-y-1 text-sm font-normal">
      <ul>
        {row.evaluation_items.map((i) => (
          <li key={i.id}>
            <Link
              to="/tech/$itemId"
              params={{ itemId: i.id }}
              className="text-primary underline break-words"
            >
              {i.name}
            </Link>
          </li>
        ))}
      </ul>
      <Link to="/reviews" className="text-primary underline">
        {tx("Mark reviewed")}
      </Link>
    </div>
  );
}
