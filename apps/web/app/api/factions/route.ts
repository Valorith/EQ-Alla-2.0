import { listFactions } from "@eq-alla/data";
import { respondWithCatalog } from "../respond";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q") ?? undefined;
  const zone = searchParams.get("zone") ?? undefined;
  const relationship = searchParams.get("relationship") ?? undefined;

  return respondWithCatalog("Faction search", () => listFactions({
    q,
    zone,
    relationship: relationship === "raises" || relationship === "lowers" || relationship === "both" || relationship === "none" ? relationship : undefined
  }));
}
