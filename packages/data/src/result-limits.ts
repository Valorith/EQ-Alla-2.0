/**
 * Hard caps on search results. Exported separately from the services so client
 * components can tell "exactly 100 matches" from "cut off at 100" without
 * pulling database code into the browser bundle.
 */
export const resultLimits = {
  items: 100,
  npcs: 100,
  recipes: 100,
  spells: 500,
  catalogPerType: 24
} as const;
