import { getZonesByLevel, zoneByLevelCap } from "@eq-alla/data";
import { PageHero, SectionCard } from "../../../components/catalog-shell";
import { ZonesByLevelMatrix } from "./zones-by-level-matrix";
import { buildPageMetadata } from "../../../components/page-metadata";
import { Breadcrumbs } from "../../../components/breadcrumbs";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: "Zones by Level",
  description:
    "Approximate hunting bands for every zone, binned from live NPC levels into 5-level ranges.",
  path: "/zones/by-level"
});

export default async function ZonesByLevelPage() {
  const zones = await getZonesByLevel();

  return (
    <>
      <Breadcrumbs entries={[{ label: "Zones", href: "/zones" }, { label: "By Level" }]} />
      <PageHero
        eyebrow="Zones"
        title="Zones by Level"
        description="Find somewhere to hunt at your level, based on the creatures that live in each zone."
      />

      <SectionCard
        title="Zone progression"
        right={
          <p className="max-w-xl text-sm leading-6 text-[#b8ab94]">
            Each number is how many kinds of creature a zone has in that level band.
          </p>
        }
      >
        <ZonesByLevelMatrix zones={zones} levelCap={zoneByLevelCap} />
      </SectionCard>
    </>
  );
}
