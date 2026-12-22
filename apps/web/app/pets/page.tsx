import { PageHero } from "../../components/catalog-shell";
import { PetSearchClient } from "./pet-search-client";
import { buildPageMetadata } from "../../components/page-metadata";

export const metadata = buildPageMetadata({
  title: "Pet Search",
  description:
    "Browse summoned pets by owner class, then drill into the summoning spell, level range, and pet stats.",
  path: "/pets"
});

export default function PetsPage() {
  return (
    <>
      <PageHero eyebrow="Pets" title="Pet Search" description="Browse summoned pets by owner class, then drill into spell and stat details." />
      <PetSearchClient />
    </>
  );
}
