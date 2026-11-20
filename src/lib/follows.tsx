import { useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";

const KEY = "radar-follows";
const listeners = new Set<() => void>();
let cache: string[] | null = null;
let userId: string | null = null;

function read(): string[] {
  if (cache) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    cache = [];
  }
  return cache!;
}
function set(next: string[]) {
  cache = next;
  localStorage.setItem(KEY, JSON.stringify(next));
  listeners.forEach((l) => l());
}
async function push(next: string[]) {
  if (!userId) return;
  await supabase
    .from("user_follows")
    .upsert({ user_id: userId, item_ids: next, updated_at: new Date().toISOString() });
}
/** Loads the account's follows on sign-in, merging any follows made on this device before signing in. */
export async function pull(uid: string) {
  userId = uid;
  const { data } = await supabase
    .from("user_follows")
    .select("item_ids")
    .eq("user_id", uid)
    .maybeSingle();
  const remote = data?.item_ids ?? [];
  const merged = Array.from(new Set([...remote, ...read()]));
  set(merged);
  if (merged.length !== remote.length) await push(merged);
}
const EMPTY: string[] = [];

export function useFollows() {
  const ids = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    read,
    () => EMPTY,
  );
  const toggle = (id: string) => {
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    set(next);
    void push(next);
  };
  return { ids, isFollowing: (id: string) => ids.includes(id), toggle };
}

export function followsUserId() {
  return userId;
}
export function clearFollows() {
  userId = null;
  set([]);
}
