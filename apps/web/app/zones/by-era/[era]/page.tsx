import { notFound } from "next/navigation";
import { getZonesByEra, resolveZoneEra } from "@eq-alla/data";
import { Breadcrumbs } from "../../../../components/breadcrumbs";
import { buildNotFoundMetadata, buildPageMetadata } from "../../../../components/page-metadata";
import { PageHero, SectionCard } from "../../../../components/catalog-shell";
import { ZonesByEraTable } from "./zones-by-era-table";

export const dynamic = "force-dynamic";

type ZonesByEraDetailPageProps = {
  params: Promise<{ era: string }>;
};

export async function generateMetadata({ params }: ZonesByEraDetailPageProps) {
  const { era } = await params;
  const normalizedEra = resolveZoneEra(era)?.label;

  if (!normalizedEra) {
    return buildNotFoundMetadata("Expansion");
  }

  return buildPageMetadata({
    title: `${normalizedEra} Zones`,
    description: `Every EverQuest zone mapped to the ${normalizedEra} expansion, with suggested levels.`,
    path: `/zones/by-era/${era}`
  });
}

export default async function ZonesByEraDetailPage({ params }: ZonesByEraDetailPageProps) {
  const { era } = await params;
  const normalizedEra = resolveZoneEra(era)?.label;

  if (!normalizedEra) notFound();

  const zones = await getZonesByEra(normalizedEra);

  if (zones.length === 0) notFound();

  return (
    <>
      <Breadcrumbs
        entries={[
          { label: "Zones", href: "/zones" },
          { label: "By Era", href: "/zones/by-era" },
          { label: normalizedEra }
        ]}
      />
      <PageHero eyebrow="Zones" title={`${normalizedEra} Zones`} description="Every zone from this expansion, with the levels it suits." />
      <SectionCard title={`${zones.length} ${zones.length === 1 ? "zone" : "zones"}`}>
        <ZonesByEraTable zones={zones} />
      </SectionCard>
    </>
  );
}
