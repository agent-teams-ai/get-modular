import type { ProjectSnapshot } from "./src/features/projects/contracts/project-store.ts";

export const P7 = Object.freeze({ projectId: "P7" });
export const H = Object.freeze([
  Object.freeze({ ...P7, previousName: "Исток", name: "Бухта", revision: 3 }),
  Object.freeze({ ...P7, previousName: "Бухта", name: "Маяк", revision: 4 }),
]);
export const seed: ProjectSnapshot = Object.freeze({ ...P7, name: "Маяк", revision: 4, history: H });
export const fifth = Object.freeze({ ...P7, previousName: "Маяк", name: "Парус", revision: 5 });
export const sixth = Object.freeze({ ...P7, previousName: "Парус", name: "Берег", revision: 6 });
