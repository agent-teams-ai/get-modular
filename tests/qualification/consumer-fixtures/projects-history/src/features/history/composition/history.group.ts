import { group } from "@get-modular/assembly";

import { historyModule } from "./history.module.ts";

export const historyGroup = group("history", [
  historyModule,
]);
