import { pathToFileURL } from "node:url";
import { runStarter } from "./main.ts";

export { runStarter };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log((await runStarter()).text);
}
