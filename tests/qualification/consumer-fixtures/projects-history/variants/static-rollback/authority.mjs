import { readFile, writeFile } from "node:fs/promises";

// One synthetic external owner; this file format is not a Get Modular format.
export function openAuthority(path) {
  let writes = 0;
  async function read() {
    const document = JSON.parse(await readFile(path, "utf8"));
    if (document.format !== 1) throw new Error("test.data-format-unsupported");
    return document;
  }
  const port = {
    async read({ projectId }, { signal }) {
      signal.throwIfAborted();
      const { projectId: id, name, revision, history } = await read();
      return projectId === id ? { projectId: id, name, revision, history } : null;
    },
    async renameProject({ projectId, name, expectedRevision }, { signal }, authority) {
      const document = await read();
      const decision = await authority.commit(projectId, signal, async () => {
        signal.throwIfAborted();
        if (projectId !== document.projectId) return { kind: "rejected", reason: "not-found" };
        if (expectedRevision !== document.revision) return { kind: "rejected", reason: "revision-conflict" };
        if (name === document.name) return { kind: "unchanged", revision: document.revision };
        const revision = document.revision + 1;
        const entry = { projectId, previousName: document.name, name, revision };
        await writeFile(path, JSON.stringify({ ...document, name, revision, history: [...document.history, entry] }) + "\n");
        writes += 1;
        return { kind: "applied", revision };
      });
      return decision.kind === "forbidden" ? { kind: "rejected", reason: "forbidden" } : decision.value;
    },
  };
  return { port, writes: () => writes };
}
