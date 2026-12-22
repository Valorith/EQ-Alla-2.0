"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { ZoneSummary } from "@eq-alla/data";
import { resolveZoneEra } from "@eq-alla/data/zone-eras";
import { Button, Input, rowLinkClass } from "@eq-alla/ui";
import { PaginationControls, SearchPrompt, SectionCard, SelectField, SimpleTable } from "../../components/catalog-shell";
import { describeResultCount } from "../../components/search-results";
import { getLeadingSortNumber, useTableSort, type TableSortColumn } from "../../components/table-sorting";
import { parsePageParam, replaceSearchParams, useUrlPageState } from "../../components/url-list-state";

export type ZoneListEntry = Pick<ZoneSummary, "id" | "shortName" | "longName" | "spawns" | "era" | "levelRange">;

type ZoneFilters = {
  q: string;
  era: string;
};

const zoneResultsPerPage = 25;
const zoneTableColumns: TableSortColumn<ZoneListEntry>[] = [
  { label: "Name", getSortValue: (zone) => zone.longName },
  { label: "Era", getSortValue: (zone) => zone.era },
  { label: "Levels", getSortValue: (zone) => getLeadingSortNumber(zone.levelRange) },
  { label: "Short name", getSortValue: (zone) => zone.shortName },
  { label: "ID", getSortValue: (zone) => zone.id },
  { label: "Spawn points", getSortValue: (zone) => zone.spawns }
];
const zoneTableColumnLabels = zoneTableColumns.map((column) => column.label);

function buildFilterKey(filters: ZoneFilters) {
  return JSON.stringify([filters.q.trim(), filters.era]);
}

function normalizeSearchText(value: string) {
  return value.toLowerCase().replace(/[`´‘’]/g, "'");
}

export function ZoneSearchClient({
  zones,
  eraOptions
}: {
  zones: ZoneListEntry[];
  eraOptions: string[];
}) {
  const searchParams = useSearchParams();
  const readFilters = (params: { get: (name: string) => string | null }): ZoneFilters => {
    // Links may use a short form or alias such as `era=kunark`.
    const era = resolveZoneEra(params.get("era"))?.label ?? "";
    return {
      q: params.get("q") ?? "",
      era: eraOptions.includes(era) ? era : ""
    };
  };

  const [filters, setFilters] = useState<ZoneFilters>(() => readFilters(searchParams));
  const filterKey = buildFilterKey(filters);
  const appliedKeyRef = useRef(filterKey);
  const { page, setPage, clampPage } = useUrlPageState(filterKey, parsePageParam(searchParams.get("page")));

  // Follow links that change the query while this page stays mounted. The live
  // URL is read directly because `searchParams` can trail behind fast typing.
  useEffect(() => {
    const urlFilters = readFilters(new URLSearchParams(window.location.search));
    const urlKey = buildFilterKey(urlFilters);

    if (urlKey !== appliedKeyRef.current) {
      appliedKeyRef.current = urlKey;
      setFilters(urlFilters);
    }
  }, [searchParams]);

  const applyFilters = (nextFilters: ZoneFilters) => {
    appliedKeyRef.current = buildFilterKey(nextFilters);
    setFilters(nextFilters);
    replaceSearchParams({ q: nextFilters.q.trim(), era: nextFilters.era });
  };
  const clearFilters = () => applyFilters({ q: "", era: "" });

  const hasFilters = filters.q.trim().length > 0 || filters.era.length > 0;
  const results = useMemo(() => {
    const query = normalizeSearchText(filters.q.trim());

    return zones.filter(
      (zone) =>
        (!filters.era || zone.era === filters.era) &&
        (!query ||
          normalizeSearchText(zone.longName).includes(query) ||
          zone.shortName.toLowerCase().includes(query) ||
          String(zone.id) === query)
    );
  }, [filters, zones]);

  const { sortedRows, sort } = useTableSort(results, zoneTableColumns, {
    urlParam: "sort",
    initialSort: searchParams.get("sort"),
    onSortChange: () => setPage(1)
  });
  const totalPages = Math.max(1, Math.ceil(sortedRows.length / zoneResultsPerPage));
  const visiblePage = Math.min(page, totalPages);
  const pagedRows = sortedRows.slice((visiblePage - 1) * zoneResultsPerPage, visiblePage * zoneResultsPerPage);

  useEffect(() => {
    clampPage(totalPages);
  }, [clampPage, totalPages]);

  return (
    <>
      <SectionCard
        title="Find a zone"
        right={
          <div className="flex items-center gap-4 text-sm">
            <Link href="/zones/by-level" className="text-white/70 hover:text-white hover:underline">
              By level
            </Link>
            <Link href="/zones/by-era" className="text-white/70 hover:text-white hover:underline">
              By era
            </Link>
          </div>
        }
      >
        <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] md:items-end">
          <label className="grid gap-2 text-sm">
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/70">Zone name, short name, or ID</span>
            <Input
              name="q"
              type="search"
              value={filters.q}
              onChange={(event) => applyFilters({ ...filters, q: event.target.value })}
              placeholder="Mistmoore..."
            />
          </label>
          <SelectField label="Era" name="era" value={filters.era} onChange={(era) => applyFilters({ ...filters, era })} options={eraOptions} />
          <Button type="button" variant="outline" className="h-11" onClick={clearFilters} disabled={!hasFilters}>
            Clear
          </Button>
        </div>
      </SectionCard>

      <SectionCard title={describeResultCount(results.length, "zone", "zones")} announceTitle>
        {results.length > 0 ? (
          <>
            <SimpleTable
              columns={zoneTableColumnLabels}
              stickyColumnIndex={0}
              sort={sort}
              rowKeys={pagedRows.map((zone) => zone.shortName)}
              rows={pagedRows.map((zone) => [
                <Link key={zone.shortName} href={`/zones/${zone.shortName}`} className={rowLinkClass}>
                  {zone.longName}
                </Link>,
                zone.era,
                zone.levelRange,
                zone.shortName,
                zone.id,
                zone.spawns
              ])}
            />
            <PaginationControls
              currentPage={visiblePage}
              totalPages={totalPages}
              totalItems={results.length}
              pageSize={zoneResultsPerPage}
              onPageChange={setPage}
            />
          </>
        ) : (
          <SearchPrompt
            message="No zones matched."
            hint="Try part of the name, or clear the era filter."
            action={{ label: "Clear filters", onClick: clearFilters }}
          />
        )}
      </SectionCard>
    </>
  );
}
