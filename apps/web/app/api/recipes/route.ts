import { listRecipes } from "@eq-alla/data";
import { optionalNumber, respondWithCatalog } from "../respond";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q") ?? undefined;
  const tradeskill = searchParams.get("tradeskill") ?? undefined;
  const minTrivial = optionalNumber(searchParams, "minTrivial") || undefined;
  const maxTrivial = optionalNumber(searchParams, "maxTrivial") || undefined;

  return respondWithCatalog("Recipe search", () => listRecipes({ q, tradeskill, minTrivial, maxTrivial }));
}
