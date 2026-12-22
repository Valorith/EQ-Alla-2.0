import { listZoneEras, listZones, resolveZoneEraLabel } from "@eq-alla/data";
import { PageHero } from "../../components/catalog-shell";
import { ZoneSearchClient } from "./zone-search-client";
import { buildPageMetadata } from "../../components/page-metadata";

const zoneSearchEraOptions = [
  "Classic",
  "Ruins of Kunark",
  "Scars of Velious"
] as const;

export const metadata = buildPageMetadata({
  title: "Zones",
  description:
    "Browse EverQuest zones by name, era, or level range, with bestiary listings, named spawns, item drops, and crafting stations.",
  path: "/zones"
});

export default async function ZonesPage() {
  const zones = await listZones();
  const availableEras = new Set(await listZoneEras());

  return (
    <>
      <PageHero
        eyebrow="Zones"
        title="Zones"
        description="Every zone on the server, with its era and the levels it suits. Open one for its creatures, drops, and crafting stations."
      />
      <ZoneSearchClient
        eraOptions={zoneSearchEraOptions.filter((era) => availableEras.has(era))}
        zones={zones.map(({ id, shortName, longName, spawns, era, levelRange }) => ({
          id,
          shortName,
          longName,
          spawns,
          era: resolveZoneEraLabel(era),
          levelRange
        }))}
      />
    </>
  );
}
