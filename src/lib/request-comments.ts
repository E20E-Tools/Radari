/** A row of `request_comments` (staged table; see supabase/pending/request_comments.sql). */
export interface RequestComment {
  id: string;
  request_id: string;
  parent_id: string | null;
  author_id: string;
  body: string;
  mentions: string[];
  resolved_at: string | null;
  resolved_by: string | null;
  created_at: string;
}

export interface CommentThread {
  root: RequestComment;
  replies: RequestComment[];
}

/**
 * Threads in posting order: open threads first, then resolved ones; replies under their thread,
 * oldest first. Replies whose thread is missing are dropped (they cannot be shown in context).
 */
export function buildThreads(rows: RequestComment[]): CommentThread[] {
  const byDate = [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const threads = byDate
    .filter((r) => !r.parent_id)
    .map((root) => ({ root, replies: byDate.filter((r) => r.parent_id === root.id) }));
  return [
    ...threads.filter((t) => !t.root.resolved_at),
    ...threads.filter((t) => t.root.resolved_at),
  ];
}

/** True when the comments table is not installed yet (PostgREST / Postgres "missing" errors). */
export function commentsNotInstalled(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    error.code === "PGRST202" ||
    /does not exist|could not find/i.test(error.message ?? "")
  );
}
