"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { PetSummary } from "@eq-alla/data";
import { Button, rowLinkClass } from "@eq-alla/ui";
import { ClassLoadingIndicator } from "../../components/class-loading-indicator";
import { PaginationControls, SearchPrompt, SectionCard, SimpleTable, TableSkeleton } from "../../components/catalog-shell";
import { SearchErrorNotice } from "../../components/search-error-notice";
import { describeResultCount, SearchStatus } from "../../components/search-results";
import { waitForLoadingIndicator } from "../../components/loading-state";
import { SpellIcon } from "../../components/spell-icon";
import { useTableSort, type TableSortColumn } from "../../components/table-sorting";
import { replaceSearchParams, useUrlPageState } from "../../components/url-list-state";

type SearchResolutionMeta = {
  key: string;
  durationMs: number;
  source: "network" | "cache";
};

type PetCacheEntry = {
  expiresAt: number;
  results: PetSummary[];
  touchedAt: number;
};

type PetClassOption = {
  name: string;
  iconSrc: string;
};

const petResultsPerPage = 20;
const petSearchCacheTtlMs = 180_000;
const petSearchCacheMaxEntries = 12;
const petSearchSessionStorageKey = "eq-pet-search-cache";
const petTableColumns: TableSortColumn<PetSummary>[] = [
  { label: "Class", getSortValue: (pet) => pet.ownerClass },
  { label: "Level", getSortValue: (pet) => pet.spellLevel || null },
  { label: "Icon", getSortValue: (pet) => Number(pet.spellIcon) || null },
  { label: "Spell name", getSortValue: (pet) => pet.spellName },
  { label: "Details" },
  { label: "Race", getSortValue: (pet) => pet.race },
  { label: "Pet level", getSortValue: (pet) => pet.petLevel || null },
  { label: "Pet class", getSortValue: (pet) => pet.petClass },
  { label: "HP", getSortValue: (pet) => pet.hp || null },
  { label: "Mana", getSortValue: (pet) => pet.mana || null },
  { label: "AC", getSortValue: (pet) => pet.ac || null },
  { label: "Min damage", getSortValue: (pet) => pet.minDamage || null },
  { label: "Max damage", getSortValue: (pet) => pet.maxDamage || null }
];
const petTableColumnLabels = petTableColumns.map((column) => column.label);
const petClassOptions: PetClassOption[] = [
  { name: "Beastlord", iconSrc: "/assets/icons/beastlord.gif" },
  { name: "Cleric", iconSrc: "/assets/icons/cleric.gif" },
  { name: "Druid", iconSrc: "/assets/icons/druid.gif" },
  { name: "Enchanter", iconSrc: "/assets/icons/enchanter.gif" },
  { name: "Magician", iconSrc: "/assets/icons/magician.gif" },
  { name: "Necromancer", iconSrc: "/assets/icons/necromancer.gif" },
  { name: "Shadow Knight", iconSrc: "/assets/icons/shadowknight.gif" },
  { name: "Shaman", iconSrc: "/assets/icons/shaman.gif" },
  { name: "Wizard", iconSrc: "/assets/icons/wizard.gif" }
];

const petResultCache = new Map<string, PetCacheEntry>();
let petCacheHydrated = false;

function normalizeSelectedClasses(classNames: string[]) {
  const optionOrder = new Map(petClassOptions.map((entry, index) => [entry.name.toLowerCase(), index]));

  return [...new Set(
    classNames
      .map((entry) => petClassOptions.find((option) => option.name.toLowerCase() === entry.trim().toLowerCase())?.name)
      .filter((entry): entry is string => Boolean(entry))
  )].sort((left, right) => (optionOrder.get(left.toLowerCase()) ?? 0) - (optionOrder.get(right.toLowerCase()) ?? 0));
}

function buildSearchKey(classNames: string[]) {
  return normalizeSelectedClasses(classNames).join("|");
}

function buildQueryValue(classNames: string[]) {
  return normalizeSelectedClasses(classNames).join(",");
}

/** Classes named in the URL, including the older single `class` param. */
function readUrlClasses(params: { get: (name: string) => string | null }) {
  return normalizeSelectedClasses((params.get("classes") || params.get("class") || "").split(","));
}

function hasQuery(classNames: string[]) {
  return buildSearchKey(classNames).length > 0;
}

function formatDuration(durationMs: number) {
  if (durationMs < 1_000) return `${Math.max(1, Math.round(durationMs))}ms`;
  return `${(durationMs / 1_000).toFixed(durationMs >= 10_000 ? 1 : 2)}s`;
}

function persistPetCache() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(petSearchSessionStorageKey, JSON.stringify(Object.fromEntries(petResultCache.entries())));
  } catch {}
}

function prunePetCache(now = Date.now()) {
  for (const [key, entry] of petResultCache.entries()) {
    if (entry.expiresAt < now) petResultCache.delete(key);
  }
  if (petResultCache.size <= petSearchCacheMaxEntries) return;
  const oldest = [...petResultCache.entries()]
    .sort((left, right) => left[1].touchedAt - right[1].touchedAt)
    .slice(0, petResultCache.size - petSearchCacheMaxEntries);
  for (const [key] of oldest) petResultCache.delete(key);
}

function hydratePetCache() {
  if (petCacheHydrated || typeof window === "undefined") return;
  petCacheHydrated = true;
  const payload = window.sessionStorage.getItem(petSearchSessionStorageKey);
  if (!payload) return;
  try {
    const parsed = JSON.parse(payload) as Record<string, PetCacheEntry>;
    const now = Date.now();
    for (const [key, entry] of Object.entries(parsed)) {
      if (entry && Array.isArray(entry.results) && typeof entry.expiresAt === "number") {
        petResultCache.set(key, {
          expiresAt: entry.expiresAt,
          results: entry.results,
          touchedAt: typeof entry.touchedAt === "number" ? entry.touchedAt : now
        });
      }
    }
    prunePetCache(now);
    persistPetCache();
  } catch {
    window.sessionStorage.removeItem(petSearchSessionStorageKey);
  }
}

function getCachedPets(key: string) {
  hydratePetCache();
  const entry = petResultCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    petResultCache.delete(key);
    persistPetCache();
    return null;
  }
  entry.touchedAt = Date.now();
  return entry.results;
}

function setCachedPets(key: string, results: PetSummary[]) {
  hydratePetCache();
  petResultCache.set(key, {
    expiresAt: Date.now() + petSearchCacheTtlMs,
    results,
    touchedAt: Date.now()
  });
  prunePetCache();
  persistPetCache();
}

function ClassSelector({
  selectedClasses,
  onToggle
}: {
  selectedClasses: string[];
  onToggle: (className: string) => void;
}) {
  return (
    <div className="grid gap-3 grid-cols-2 xl:grid-cols-4">
      {petClassOptions.map((option) => {
        const isSelected = selectedClasses.includes(option.name);

        return (
          <button
            key={option.name}
            type="button"
            onClick={() => onToggle(option.name)}
            aria-pressed={isSelected}
            className={`group flex min-w-0 items-center gap-2 rounded-[18px] border px-2 py-2.5 text-left sm:gap-3 sm:px-4 sm:py-3 transition ${
              isSelected
                ? "border-[#d7a45f]/55 bg-[linear-gradient(180deg,rgba(215,164,95,0.2),rgba(25,27,34,0.9))] shadow-[0_16px_34px_rgba(0,0,0,0.2)]"
                : "border-white/10 bg-[linear-gradient(180deg,rgba(19,23,31,0.92),rgba(10,14,21,0.9))] hover:border-[#c5a869]/38 hover:bg-[linear-gradient(180deg,rgba(32,38,49,0.95),rgba(14,18,25,0.92))]"
            }`}
          >
            <div className={`shrink-0 rounded-[14px] border p-1 sm:p-2 ${isSelected ? "border-[#d7a45f]/40 bg-black/25" : "border-white/10 bg-black/20"}`}>
              <img src={option.iconSrc} alt="" aria-hidden="true" className="size-6 object-contain sm:size-8" />
            </div>
            <div className="min-w-0">
              <p className={`text-[13px] font-semibold tracking-tight sm:text-[15px] sm:tracking-normal ${isSelected ? "text-white" : "text-[#e8decd] group-hover:text-white"}`}>{option.name}</p>
              <p className={`mt-0.5 hidden text-[11px] font-semibold uppercase sm:block tracking-[0.18em] ${isSelected ? "text-[#efd091]" : "text-[#9f8e79]"}`}>
                {isSelected ? "Selected" : "Show pets"}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
}

export function PetSearchClient() {
  // Read from the URL rather than from server props: the router reuses the page's
  // first server render on Back, which would forget classes picked since then.
  const searchParams = useSearchParams();
  const urlQueryValue = buildQueryValue(readUrlClasses(searchParams));
  const [selectedClasses, setSelectedClasses] = useState(() => readUrlClasses(searchParams));
  const [results, setResults] = useState<PetSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isFetching, setIsFetching] = useState(false);
  const [displayKey, setDisplayKey] = useState("");
  const [resolutionMeta, setResolutionMeta] = useState<SearchResolutionMeta | null>(null);
  const [submitCount, setSubmitCount] = useState(0);
  const { page, setPage, resetPage, clampPage } = useUrlPageState(displayKey);
  const abortRef = useRef<AbortController | null>(null);
  const currentUrlValueRef = useRef<string | null>(null);
  const lastHandledSubmitRef = useRef(0);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    // Our own clicks already updated the selection and started the search.
    if (urlQueryValue === currentUrlValueRef.current) {
      return;
    }

    currentUrlValueRef.current = urlQueryValue;
    abortRef.current?.abort();
    setSelectedClasses(normalizeSelectedClasses(urlQueryValue.split(",")));
    setResults([]);
    setError(null);
    setDisplayKey("");
    setIsFetching(false);
    setResolutionMeta(null);
    resetPage();

    if (urlQueryValue) {
      setSubmitCount((current) => current + 1);
    }
  }, [urlQueryValue, resetPage]);

  const clearSelection = () => {
    abortRef.current?.abort();
    setSelectedClasses([]);
    setResults([]);
    setError(null);
    setDisplayKey("");
    setIsFetching(false);
    setResolutionMeta(null);
    resetPage();
    currentUrlValueRef.current = "";
    replaceSearchParams({ classes: "", class: "" });
  };

  const toggleClass = (className: string) => {
    const nextClasses = selectedClasses.includes(className)
      ? selectedClasses.filter((entry) => entry !== className)
      : normalizeSelectedClasses([...selectedClasses, className]);

    if (nextClasses.length === 0) {
      clearSelection();
      return;
    }

    setSelectedClasses(nextClasses);
    const nextQueryValue = buildQueryValue(nextClasses);
    currentUrlValueRef.current = nextQueryValue;
    replaceSearchParams({ classes: nextQueryValue, class: "" });
    setSubmitCount((current) => current + 1);
  };

  useEffect(() => {
    if (submitCount === 0 || submitCount === lastHandledSubmitRef.current) {
      return;
    }

    lastHandledSubmitRef.current = submitCount;
    const nextQueryValue = buildQueryValue(selectedClasses);
    const nextKey = buildSearchKey(selectedClasses);

    abortRef.current?.abort();

    if (!nextKey) {
      setResults([]);
      setError(null);
      setDisplayKey("");
      setIsFetching(false);
      setResolutionMeta(null);
      resetPage();
      return;
    }

    const startedAt = performance.now();
    setIsFetching(true);
    setError(null);

    const cached = getCachedPets(nextKey);
    if (cached) {
      void (async () => {
        await waitForLoadingIndicator(startedAt);
        setResults(cached);
        setDisplayKey(nextKey);
        setError(null);
        setIsFetching(false);
        setResolutionMeta({ key: nextKey, durationMs: performance.now() - startedAt, source: "cache" });
      })();
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;

    void (async () => {
      try {
        const response = await fetch(`/api/pets?classes=${encodeURIComponent(nextQueryValue)}`, { signal: controller.signal });
        if (!response.ok) throw new Error(`Search failed with ${response.status}`);
        const payload = (await response.json()) as { data?: PetSummary[] };
        if (controller.signal.aborted) return;
        setResults(payload.data ?? []);
        setDisplayKey(nextKey);
        setCachedPets(nextKey, payload.data ?? []);
        setResolutionMeta({ key: nextKey, durationMs: performance.now() - startedAt, source: "network" });
      } catch (searchError) {
        if (controller.signal.aborted) return;
        console.error(searchError);
        setError("Could not load pet results. Check your connection and try again.");
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          await waitForLoadingIndicator(startedAt);
          setIsFetching(false);
        }
      }
    })();
  }, [selectedClasses, submitCount]);

  const showResults = hasQuery(selectedClasses) || isFetching || displayKey.length > 0;
  const { sortedRows: sortedResults, sort: tableSort } = useTableSort(results, petTableColumns, {
    urlParam: "sort",
    onSortChange: () => setPage(1)
  });
  const totalPages = Math.max(1, Math.ceil(sortedResults.length / petResultsPerPage));
  const visiblePage = Math.min(page, totalPages);
  const pagedResults = sortedResults.slice((visiblePage - 1) * petResultsPerPage, visiblePage * petResultsPerPage);
  const resultTitle = showResults ? (isFetching && results.length === 0 ? "Loading pets" : describeResultCount(results.length, "pet", "pets")) : "Results";
  const statusLabel = isFetching ? "Refreshing results..." : "";
  const resolvedTiming =
    resolutionMeta && resolutionMeta.key === displayKey && !isFetching
      ? `Loaded in ${formatDuration(resolutionMeta.durationMs)}${resolutionMeta.source === "cache" ? " from cache" : ""}`
      : null;

  useEffect(() => {
    clampPage(totalPages);
  }, [clampPage, totalPages]);

  return (
    <>
      <SectionCard
        title="Browse by class"
        right={
          <div className="flex items-center gap-3">
            <SearchStatus>{statusLabel}</SearchStatus>
            {selectedClasses.length > 0 ? (
              <Button type="button" variant="outline" className="px-3 py-2 text-xs uppercase tracking-[0.14em]" onClick={clearSelection}>
                Clear
              </Button>
            ) : null}
          </div>
        }
      >
        <div className="space-y-4">
          <div className="max-w-3xl text-sm leading-7 text-[#d7ccbb]">
            Pick one or more classes to list the pets they can summon.
          </div>
          <ClassSelector selectedClasses={selectedClasses} onToggle={toggleClass} />
        </div>
      </SectionCard>

      {error ? (
        <SearchErrorNotice
          message={error}
          onRetry={() => setSubmitCount((current) => current + 1)}
          isRetrying={isFetching}
        />
      ) : null}

      {/* A failed search has no count to report; the notice above says what happened. */}
      {error && results.length === 0 ? null : (
        <SectionCard title={resultTitle} announceTitle>
          <div className="relative">
            {showResults && results.length > 0 ? (
              <div className={isFetching ? "transition duration-200 opacity-40 blur-[2px]" : undefined}>
                <SimpleTable
                  columns={petTableColumnLabels}
                  stickyColumnIndex={3}
                  sort={tableSort}
                  rowKeys={pagedResults.map((pet) => `${pet.id}-${pet.ownerClassId}`)}
                  rows={pagedResults.map((pet) => [
                    pet.ownerClass,
                    pet.spellLevel,
                    <SpellIcon key={`${pet.id}-${pet.ownerClassId}-icon`} icon={pet.spellIcon} name={pet.spellName} />,
                    <Link key={`${pet.id}-${pet.ownerClassId}-spell`} href={`/spells/${pet.spellId}`} className={rowLinkClass}>
                      {pet.spellName}
                    </Link>,
                    <Link key={`${pet.id}-${pet.ownerClassId}-detail`} href={`/pets/${pet.id}`} className={rowLinkClass}>
                      View
                    </Link>,
                    pet.race,
                    pet.petLevel,
                    pet.petClass,
                    pet.hp,
                    pet.mana,
                    pet.ac,
                    pet.minDamage,
                    pet.maxDamage
                  ])}
                />
                <PaginationControls
                  currentPage={visiblePage}
                  totalPages={totalPages}
                  totalItems={results.length}
                  pageSize={petResultsPerPage}
                  onPageChange={setPage}
                />
              </div>
            ) : showResults ? (
              isFetching ? (
                <TableSkeleton columnCount={13} />
              ) : (
                <SearchPrompt message="No pets matched the selected classes." />
              )
            ) : (
              <SearchPrompt message="Pick a class above to list its pets." />
            )}

            {isFetching && results.length > 0 ? (
              <ClassLoadingIndicator overlay message="Loading pets" detail="Calling companions and familiars to the roster." />
            ) : null}
          </div>
          {resolvedTiming ? <p className="pt-1 text-right text-[11px] uppercase tracking-[0.16em] text-[#9f8e79]">{resolvedTiming}</p> : null}
        </SectionCard>
      )}
    </>
  );
}
