import type { ProjectWriteAuthority } from "../contracts/write-authority.ts";

/** Synthetic session owner. A revoke is effective once its returned promise settles. */
export function createProjectWriteAuthority(initial: readonly string[]): Readonly<{
  authority: ProjectWriteAuthority;
  revoke: (projectId: string) => Promise<void>;
}> {
  const allowed = new Set(initial);
  let tail: Promise<void> = Promise.resolve();
  function enqueue<T>(action: () => Promise<T>): Promise<T> {
    const result = tail.then(action);
    tail = result.then(() => undefined, () => undefined);
    return result;
  }
  const authority: ProjectWriteAuthority = {
    canWrite: id => allowed.has(id),
    commit: (id, signal, action) => enqueue(async () => {
      signal.throwIfAborted();
      if (!allowed.has(id)) return { kind: "forbidden" };
      return { kind: "authorized", value: await action() };
    }),
  };
  return { authority, revoke: id => enqueue(async () => { allowed.delete(id); }) };
}
