import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { snapshotByteLimit } from "./explain-request.js";

async function readBytes(path: string): Promise<Uint8Array | "too-large" | "not-file"> {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile()) {return "not-file";}
    if (stat.size > snapshotByteLimit) {return "too-large";}

    const buffer = Buffer.alloc(snapshotByteLimit + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset);
      if (bytesRead === 0) {break;}
      offset += bytesRead;
    }
    return offset > snapshotByteLimit ? "too-large" : buffer.subarray(0, offset);
  } finally {
    await file.close();
  }
}

export async function readExplainJson(path: string): Promise<
  { readonly kind: "value"; readonly value: unknown }
  | { readonly kind: "refused"; readonly reason: "unreadable" | "not-file" | "byte-limit" | "invalid-json" }
> {
  let bytes: Awaited<ReturnType<typeof readBytes>>;
  try {
    bytes = await readBytes(path);
  } catch {
    return { kind: "refused", reason: "unreadable" };
  }
  if (bytes === "not-file") {return { kind: "refused", reason: "not-file" };}
  if (bytes === "too-large") {return { kind: "refused", reason: "byte-limit" };}
  try {
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return { kind: "value", value };
  } catch {
    return { kind: "refused", reason: "invalid-json" };
  }
}
