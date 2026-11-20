/** Per-provider concurrent reads only; never a server cache or authorization check. */
export function createScopedRead() {
  let scope: string | undefined;
  let generation = 0;
  let pending: Promise<void> | undefined;
  return {
    select(key: string) {
      if (scope === key) return false;
      scope = key;
      generation++;
      pending = undefined;
      return true;
    },
    current() {
      const captured = generation;
      return () => captured === generation;
    },
    run(work: (current: () => boolean) => Promise<void>) {
      if (pending) return pending;
      const current = this.current();
      const task = Promise.resolve().then(() => work(current));
      pending = task;
      void task
        .finally(() => {
          if (pending === task) pending = undefined;
        })
        .catch(() => {});
      return task;
    },
  };
}

export async function readParallel<A, B>(
  first: () => PromiseLike<A>,
  second: () => PromiseLike<B>,
) {
  return Promise.all([first(), second()]);
}
