import type { MetadataRoute } from "next";
import { siteUrl } from "../components/page-metadata";

const indexRoutes = [
  "/",
  "/items",
  "/spells",
  "/npcs",
  "/zones",
  "/zones/by-era",
  "/zones/by-level",
  "/aug-bench",
  "/crafted-spells",
  "/factions",
  "/recipes",
  "/pets"
];

export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  return indexRoutes.map((route) => ({ url: new URL(route, siteUrl).toString() }));
}
