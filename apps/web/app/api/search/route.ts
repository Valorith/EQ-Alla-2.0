import { searchCatalog } from "@eq-alla/data";
import { respondWithCatalog } from "../respond";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();

  return respondWithCatalog("Catalog search", () => q ? searchCatalog(q) : []);
}
