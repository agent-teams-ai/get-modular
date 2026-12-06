import assert from "node:assert/strict";
import { createConnection, createServer } from "node:net";

/** A finite loopback control owned by this qualification, never a remote service. */
export async function createNetworkControl() {
  const server = createServer(socket => socket.destroy());
  await new Promise<void>((resolveListening, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => { server.off("error", reject); resolveListening(); });
  });
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  const dispose = () => new Promise<void>((resolveClosed, reject) =>
    server.close(error => error ? reject(error) : resolveClosed()));
  return { port: address.port, dispose };
}

// Both controls use the live listener above. A timeout is a failed probe,
// never evidence of network denial.
export async function connectionOutcome(port: number): Promise<string> {
  return new Promise((resolveOutcome, reject) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    socket.setTimeout(1000);
    socket.once("connect", () => { socket.destroy(); resolveOutcome("connected"); });
    socket.once("error", (error: NodeJS.ErrnoException) => { socket.destroy(); resolveOutcome(error.code ?? "unknown"); });
    socket.once("timeout", () => { socket.destroy(); reject(new Error("closed construction network probe timed out")); });
  });
}
