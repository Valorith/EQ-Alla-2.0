import { listZones } from "@eq-alla/data";
import { respondWithCatalog } from "../respond";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q") ?? undefined;
  const era = searchParams.get("era") ?? undefined;

  return respondWithCatalog("Zone search", () => listZones({ q, era }));
}
