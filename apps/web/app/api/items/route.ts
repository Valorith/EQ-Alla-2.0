import { listItems } from "@eq-alla/data";
import { optionalNumber, respondWithCatalog } from "../respond";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q") ?? undefined;
  const classNames = searchParams.getAll("class").filter(Boolean);
  const races = searchParams.getAll("race").filter(Boolean);
  const slots = searchParams.getAll("slot").filter(Boolean);
  const type = searchParams.get("type") ?? undefined;
  const source = searchParams.get("source") ?? undefined;
  const tradeableParam = searchParams.get("tradeable");
  const tradeable = tradeableParam === "true" ? true : tradeableParam === "false" ? false : undefined;
  const minLevel = optionalNumber(searchParams, "minLevel");
  const maxLevel = optionalNumber(searchParams, "maxLevel");
  const minAc = optionalNumber(searchParams, "minAc");
  const minHp = optionalNumber(searchParams, "minHp");
  const minMana = optionalNumber(searchParams, "minMana");
  const minDamage = optionalNumber(searchParams, "minDamage");
  const maxDelay = optionalNumber(searchParams, "maxDelay");
  const minStr = optionalNumber(searchParams, "minStr");
  const minSta = optionalNumber(searchParams, "minSta");
  const minAgi = optionalNumber(searchParams, "minAgi");
  const minDex = optionalNumber(searchParams, "minDex");
  const minInt = optionalNumber(searchParams, "minInt");
  const minWis = optionalNumber(searchParams, "minWis");
  const minCha = optionalNumber(searchParams, "minCha");
  const minMr = optionalNumber(searchParams, "minMr");
  const minFr = optionalNumber(searchParams, "minFr");
  const minCr = optionalNumber(searchParams, "minCr");
  const minDr = optionalNumber(searchParams, "minDr");
  const minPr = optionalNumber(searchParams, "minPr");
  const minCorruption = optionalNumber(searchParams, "minCorruption");
  const minAttack = optionalNumber(searchParams, "minAttack");
  const minHaste = optionalNumber(searchParams, "minHaste");
  const minAccuracy = optionalNumber(searchParams, "minAccuracy");
  const minSpellDamage = optionalNumber(searchParams, "minSpellDamage");
  const minHealAmount = optionalNumber(searchParams, "minHealAmount");

  return respondWithCatalog("Item search", () =>
    listItems({
      q,
      classNames,
      races,
      slots,
      type,
      source,
      tradeable,
      minLevel,
      maxLevel,
      minAc,
      minHp,
      minMana,
      minDamage,
      maxDelay,
      minStr, minSta, minAgi, minDex, minInt, minWis, minCha,
      minMr, minFr, minCr, minDr, minPr, minCorruption,
      minAttack, minHaste, minAccuracy, minSpellDamage, minHealAmount
    })
  );
}
