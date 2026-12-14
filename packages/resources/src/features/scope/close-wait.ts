import type { CloseReport } from "./types.js";

/** Abandoning one caller returns a snapshot without interrupting the shared close flight. */
export function waitForClose(
  done: Promise<CloseReport>, abandon: AbortSignal | undefined, snapshot: () => CloseReport,
): Promise<CloseReport> {
  if (abandon === undefined) {
    return done;
  }
  if (abandon.aborted) {
    return Promise.resolve(snapshot());
  }
  return new Promise<CloseReport>((resolve) => {
    const onAbandon = (): void => { resolve(snapshot()); };
    abandon.addEventListener("abort", onAbandon, { once: true });
    void (async () => {
      const report = await done;
      abandon.removeEventListener("abort", onAbandon);
      resolve(report);
    })();
  });
}
