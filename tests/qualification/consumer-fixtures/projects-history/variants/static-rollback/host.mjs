import assert from "node:assert/strict";
import { assemblyFor } from "@get-modular/assembly";
import { composeProjectsBorrowed } from "../../src/composition/projects-borrowed.root.ts";
import { ProjectSession, ProjectStore } from "../../src/features/projects/composition/projects.contracts.ts";
import { createProjectWriteAuthority } from "../../src/features/projects/composition/write-authority.ts";

assert.ok(process.send, "synthetic Host requires its owner process");
const resolved = {
  assembly: import.meta.resolve("@get-modular/assembly"),
  core: import.meta.resolve("@get-modular/core"),
};
let sequence = 0;
const pending = new Map();
function request(method, input) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    process.send({ kind: "store", id, method, input });
  });
}
process.on("message", message => {
  if (message.kind !== "store-result") return;
  const flight = pending.get(message.id);
  if (!flight) throw new Error("unknown store response");
  pending.delete(message.id);
  if (message.error) flight.reject(new Error(message.error));
  else flight.resolve(message.value);
});
const store = {
  read(input, { signal }) {
    signal.throwIfAborted();
    return request("read", input);
  },
  async renameProject(input, { signal }, authority) {
    const decision = await authority.commit(input.projectId, signal, () => request("rename", input));
    return decision.kind === "forbidden" ? { kind: "rejected", reason: "forbidden" } : decision.value;
  },
};
const prepared = await composeProjectsBorrowed(assemblyFor());
assert.equal(prepared.status, "prepared");
const session = { readableProjectIds: ["p1"], writeAuthority: createProjectWriteAuthority(["p1"]).authority };
const run = await prepared.prepared.run({ inputs: {
  store: { [ProjectStore.id]: store }, session: { [ProjectSession.id]: session },
} });
assert.equal(run.status, "succeeded");
process.on("message", async message => {
  if (message.kind !== "command") return;
  try {
    const options = { signal: new AbortController().signal };
    let value;
    if (message.action === "read") value = await run.roots.projects.readHistory(message.input, options);
    else if (message.action === "rename") value = await run.roots.projects.renameProject(message.input, options);
    else if (message.action === "stop") {
      assert.equal(pending.size, 0);
      process.send({ kind: "command-result", id: message.id });
      process.disconnect();
      return;
    } else throw new Error("unknown command");
    process.send({ kind: "command-result", id: message.id, value });
  } catch (error) {
    process.send({ kind: "command-result", id: message.id, error: String(error?.message ?? error) });
  }
});
process.send({ kind: "ready", pid: process.pid, resolved });
