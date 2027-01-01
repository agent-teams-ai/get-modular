import { posix, win32 } from "node:path";
import { pathToFileURL } from "node:url";

export function installedModulesURL(directory, windows = process.platform === "win32") {
  const paths = windows ? win32 : posix;
  return pathToFileURL(paths.join(directory, "node_modules") + paths.sep, { windows }).href;
}

export function assertInstalledModuleURL(directory, entry, windows = process.platform === "win32") {
  if (!entry.startsWith(installedModulesURL(directory, windows))) throw new Error("test.package-outside-installation");
}
