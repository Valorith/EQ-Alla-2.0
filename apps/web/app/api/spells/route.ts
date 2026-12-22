import { listSpells } from "@eq-alla/data";
import { optionalNumber, respondWithCatalog } from "../respond";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q") ?? undefined;
  const className = searchParams.get("class") ?? undefined;
  const level = optionalNumber(searchParams, "level");
  const levelModeParam = searchParams.get("levelMode");
  const levelMode = levelModeParam === "min" || levelModeParam === "max" || levelModeParam === "exact" ? levelModeParam : undefined;

  return respondWithCatalog("Spell search", () => listSpells({ q, className, level, levelMode }));
}
