import { implement } from "@get-modular/assembly";

import { readProjectHistory } from "../application/use-cases/read-project-history.ts";
import type { HistoryTabPort } from "../contracts/history-tab.ts";
import { HistoryTab, type HistoryCapabilities } from "./history.contracts.ts";
import { historyDeclaration } from "./history.declaration.ts";

export const historyModule = implement<HistoryCapabilities>()(historyDeclaration, async ({ history }) => {
  const tab: HistoryTabPort = { readHistory: (input, options) => readProjectHistory(history, { input, options }) };
  return { instance: tab, capabilities: { [HistoryTab.id]: tab } };
});
