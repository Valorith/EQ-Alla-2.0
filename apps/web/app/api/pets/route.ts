import { listPets } from "@eq-alla/data";
import { respondWithCatalog } from "../respond";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const classesParam = searchParams.get("classes");
  const legacyClass = searchParams.get("class");
  const classNames = classesParam
    ? classesParam.split(",").map((entry) => entry.trim()).filter(Boolean)
    : legacyClass
      ? [legacyClass]
      : [];

  return respondWithCatalog("Pet search", () => listPets({ classNames, className: classNames[0] }));
}
