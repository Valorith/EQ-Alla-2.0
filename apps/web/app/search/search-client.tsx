"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { SearchHit } from "@eq-alla/data";
import { resultLimits } from "@eq-alla/data/result-limits";
import { entityLinkClass, rowLinkClass } from "@eq-alla/ui";
import { Flag, FlaskConical, Map as MapIcon, Package, ScrollText, Skull, Sparkles, type LucideIcon } from "lucide-react";
import { ClassLoadingIndicator } from "../../components/class-loading-indicator";
import { PaginationControls, SearchPrompt, SectionCard, TableSkeleton } from "../../components/catalog-shell";
import { SearchErrorNotice } from "../../components/search-error-notice";
import { waitForLoadingIndicator } from "../../components/loading-state";
import { ItemIcon } from "../../components/item-icon";
import { SpellIcon } from "../../components/spell-icon";
import { useUrlPageState } from "../../components/url-list-state";

type SearchClientProps = {
  initialQuery: string;
};

type SearchResolutionMeta = {
  key: string;
  durationMs: number;
  source: "network" | "cache";
};

type SearchCacheEntry = {
  expiresAt: number;
  hits: SearchHit[];
  touchedAt: number;
};

const searchCacheTtlMs = 180_000;
const searchCacheMaxEntries = 12;
const searchSessionStorageKey = "eq-global-search-cache";
const globalSearchResultsPerPage = 12;

const searchResultCache = new Map<string, SearchCacheEntry>();
let searchCacheHydrated = false;
const globalSearchOrder: SearchHit["type"][] = ["zone", "npc", "item", "spell", "faction", "recipe"];
const globalSearchLabels: Record<SearchHit["type"], string> = {
  item: "Items",
  spell: "Spells",
  npc: "NPCs",
  zone: "Zones",
  faction: "Factions",
  recipe: "Recipes",
  pet: "Pets",
  task: "Tasks",
  spawngroup: "Spawn Groups"
};

const globalSearchListings: Partial<Record<SearchHit["type"], string>> = {
  item: "/items",
  spell: "/spells",
  npc: "/npcs",
  zone: "/zones",
  faction: "/factions",
  recipe: "/recipes"
};
const globalSearchIcons: Partial<Record<SearchHit["type"], LucideIcon>> = {
  item: Package,
  spell: Sparkles,
  npc: Skull,
  zone: MapIcon,
  faction: Flag,
  recipe: FlaskConical
};

function renderSearchHitIcon(hit: SearchHit) {
  if (hit.type === "item" && hit.icon) {
    return <ItemIcon icon={hit.icon} name={hit.title} size="sm" tooltipItemId={Number(hit.id)} />;
  }

  if (hit.type === "spell" && hit.icon) {
    return <SpellIcon icon={hit.icon} name={hit.title} />;
  }

  const TypeIcon = globalSearchIcons[hit.type] ?? ScrollText;

  return (
    <span
      aria-hidden="true"
      className="flex size-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-[#c5a869]"
    >
      <TypeIcon className="size-4" strokeWidth={1.8} />
    </span>
  );
}

function formatDuration(durationMs: number) {
  if (durationMs < 1_000) {
    return `${Math.max(1, Math.round(durationMs))}ms`;
  }

  return `${(durationMs / 1_000).toFixed(durationMs >= 10_000 ? 1 : 2)}s`;
}

function persistSearchCache() {
  if (typeof window === "undefined") {
    return;
  }

  try {
    const payload = Object.fromEntries(searchResultCache.entries());
    window.sessionStorage.setItem(searchSessionStorageKey, JSON.stringify(payload));
  } catch {
    // Ignore storage failures and keep using memory cache.
  }
}

function pruneSearchCache(now = Date.now()) {
  for (const [key, entry] of searchResultCache.entries()) {
    if (entry.expiresAt < now) {
      searchResultCache.delete(key);
    }
  }

  if (searchResultCache.size <= searchCacheMaxEntries) {
    return;
  }

  const oldestEntries = [...searchResultCache.entries()]
    .sort((left, right) => left[1].touchedAt - right[1].touchedAt)
    .slice(0, searchResultCache.size - searchCacheMaxEntries);

  for (const [key] of oldestEntries) {
    searchResultCache.delete(key);
  }
}

function hydrateSearchCache() {
  if (searchCacheHydrated || typeof window === "undefined") {
    return;
  }

  searchCacheHydrated = true;

  const payload = window.sessionStorage.getItem(searchSessionStorageKey);
  if (!payload) {
    return;
  }

  try {
    const parsed = JSON.parse(payload) as Record<string, SearchCacheEntry>;
    const now = Date.now();

    for (const [key, entry] of Object.entries(parsed)) {
      if (entry && Array.isArray(entry.hits) && typeof entry.expiresAt === "number") {
        searchResultCache.set(key, {
          expiresAt: entry.expiresAt,
          hits: entry.hits,
          touchedAt: typeof entry.touchedAt === "number" ? entry.touchedAt : now
        });
      }
    }

    pruneSearchCache(now);
    persistSearchCache();
  } catch {
    window.sessionStorage.removeItem(searchSessionStorageKey);
  }
}

function getClientCachedHits(key: string) {
  hydrateSearchCache();

  const entry = searchResultCache.get(key);

  if (!entry) {
    return null;
  }

  if (entry.expiresAt < Date.now()) {
    searchResultCache.delete(key);
    persistSearchCache();
    return null;
  }

  entry.touchedAt = Date.now();
  return entry.hits;
}

function setClientCachedHits(key: string, hits: SearchHit[]) {
  hydrateSearchCache();

  searchResultCache.set(key, {
    expiresAt: Date.now() + searchCacheTtlMs,
    hits,
    touchedAt: Date.now()
  });

  pruneSearchCache();
  persistSearchCache();
}

/** Opens on the category whose names fit the query best, not simply the first with hits. */
function findBestMatchingType(groups: Array<{ type: SearchHit["type"]; hits: SearchHit[] }>, query: string) {
  const needle = query.toLowerCase();
  let best: { type: SearchHit["type"]; score: number } | null = null;

  for (const group of groups) {
    const score = Math.max(
      ...group.hits.map((hit) => {
        if (hit.id === needle) return 5;
        // Zone pages use short names, so their numbers yield to IDs seen in other URLs.
        if (hit.recordId === needle) return 4;
        const title = hit.title.toLowerCase().replace(/^(?:an?|the) /, "");
        if (title === needle || hit.title.toLowerCase() === needle) return 3;
        // "Sword Breaker" fits "sword" better than "swordfish" does.
        const wholeWord = ` ${title} `.includes(` ${needle} `) ? 0.5 : 0;
        if (title.startsWith(needle)) return 2 + wholeWord;
        return title.includes(needle) ? 1 + wholeWord : 0;
      })
    );

    if (!best || score > best.score) {
      best = { type: group.type, score };
    }
  }

  return best?.type ?? null;
}

export function SearchClient({ initialQuery }: SearchClientProps) {
  const query = initialQuery.trim();
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isFetching, setIsFetching] = useState(false);
  const [displayKey, setDisplayKey] = useState("");
  const [resolutionMeta, setResolutionMeta] = useState<SearchResolutionMeta | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [activeType, setActiveType] = useState<SearchHit["type"] | null>(null);
  const { page, setPage, clampPage } = useUrlPageState(displayKey);

  useEffect(() => {
    if (!query) {
      return;
    }

    const controller = new AbortController();
    const startedAt = performance.now();
    const showHits = (nextHits: SearchHit[], source: SearchResolutionMeta["source"]) => {
      setHits(nextHits);
      setDisplayKey(query);
      setActiveType(null);
      setIsFetching(false);
      setResolutionMeta({ key: query, durationMs: performance.now() - startedAt, source });
    };

    setIsFetching(true);
    setError(null);

    void (async () => {
      try {
        const cachedHits = getClientCachedHits(query);
        if (cachedHits) {
          await waitForLoadingIndicator(startedAt);
          if (!controller.signal.aborted) showHits(cachedHits, "cache");
          return;
        }

        const response = await fetch(`/api/search?${new URLSearchParams({ q: query })}`, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`Search failed with ${response.status}`);
        }

        const payload = (await response.json()) as { data?: SearchHit[] };
        const nextHits = payload.data ?? [];
        setClientCachedHits(query, nextHits);
        await waitForLoadingIndicator(startedAt);
        if (!controller.signal.aborted) showHits(nextHits, "network");
      } catch (searchError) {
        if (controller.signal.aborted) {
          return;
        }

        console.error(searchError);
        setHits([]);
        setDisplayKey("");
        setIsFetching(false);
        setError("Could not load search results. Check your connection and try again.");
      }
    })();

    return () => controller.abort();
  }, [query, retryCount]);

  const groupedHits = globalSearchOrder
    .map((type) => ({ type, hits: hits.filter((hit) => hit.type === type) }))
    .filter((entry) => entry.hits.length > 0);
  const visibleType =
    groupedHits.find((entry) => entry.type === activeType)?.type ?? findBestMatchingType(groupedHits, displayKey);
  const visibleHits = groupedHits.find((entry) => entry.type === visibleType)?.hits ?? [];
  const totalPages = Math.max(1, Math.ceil(visibleHits.length / globalSearchResultsPerPage));
  const visiblePage = Math.min(page, totalPages);
  const pagedVisibleHits = visibleHits.slice(
    (visiblePage - 1) * globalSearchResultsPerPage,
    visiblePage * globalSearchResultsPerPage
  );
  const isCapped = (count: number) => count >= resultLimits.catalogPerType;
  const anyCapped = groupedHits.some((entry) => isCapped(entry.hits.length));
  const listingHref = visibleType ? globalSearchListings[visibleType] : undefined;
  const isStale = isFetching && hits.length > 0;
  const resultTitle = error
    ? "Results"
    : displayKey !== query
      ? "Searching..."
      : `${hits.length}${anyCapped ? "+" : ""} ${hits.length === 1 ? "result" : "results"} for “${query}”`;
  const resolvedTiming =
    resolutionMeta && resolutionMeta.key === displayKey && !isFetching
      ? `Loaded in ${formatDuration(resolutionMeta.durationMs)}${resolutionMeta.source === "cache" ? " from cache" : ""}`
      : null;

  useEffect(() => {
    clampPage(totalPages);
  }, [clampPage, totalPages]);

  return (
    <>
      {error ? (
        <SearchErrorNotice message={error} onRetry={() => setRetryCount((current) => current + 1)} isRetrying={isFetching} />
      ) : null}

      <SectionCard title={resultTitle} announceTitle>
        <div className="relative">
          {hits.length > 0 ? (
            <div className={`space-y-4 ${isStale ? "transition duration-200 opacity-40 blur-[2px]" : ""}`.trim()}>
              <div role="group" aria-label="Result type" className="flex flex-wrap gap-2">
                {groupedHits.map((entry) => (
                  <button
                    key={entry.type}
                    type="button"
                    aria-pressed={visibleType === entry.type}
                    onClick={() => {
                      setActiveType(entry.type);
                      setPage(1);
                    }}
                    className={`rounded-full border px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] transition ${
                      visibleType === entry.type
                        ? "border-[#d7a45f] bg-[#d7a45f]/14 text-[#f5dfb8]"
                        : "border-white/12 bg-white/5 text-white/68 hover:border-white/25 hover:text-white"
                    }`}
                  >
                    {globalSearchLabels[entry.type]} ({entry.hits.length}
                    {isCapped(entry.hits.length) ? "+" : ""})
                  </button>
                ))}
              </div>

              <div className="rounded-2xl border border-[#7b603b]/20 bg-[linear-gradient(180deg,rgba(35,30,27,0.86),rgba(18,20,24,0.84))] px-4 py-4 shadow-[0_18px_44px_rgba(0,0,0,0.24)] backdrop-blur-md">
                <ul className="space-y-2.5">
                  {pagedVisibleHits.map((hit) => (
                    <li key={hit.href} className="grid grid-cols-[2.25rem_minmax(0,1fr)] items-center gap-x-3 text-left text-sm text-[#e8dfcf]">
                      {renderSearchHitIcon(hit)}
                      <div className="min-w-0">
                        <Link href={hit.href} className={`block truncate ${rowLinkClass}`}>
                          {hit.title}
                        </Link>
                        {hit.subtitle || hit.tags.length > 0 ? (
                          <p className="mt-0.5 text-xs leading-5 text-[#aa9d89]">
                            {[hit.subtitle, hit.tags.join(" • ")].filter(Boolean).join(" • ")}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
              <PaginationControls
                currentPage={visiblePage}
                totalPages={totalPages}
                totalItems={visibleHits.length}
                pageSize={globalSearchResultsPerPage}
                onPageChange={setPage}
              />
              {listingHref && visibleType && isCapped(visibleHits.length) ? (
                <Link
                  href={`${listingHref}?${new URLSearchParams({ q: displayKey })}`}
                  className={`inline-block text-sm ${entityLinkClass}`}
                >
                  See more matches in {globalSearchLabels[visibleType]}
                </Link>
              ) : null}
            </div>
          ) : error ? (
            <SearchPrompt message="Nothing to show yet." />
          ) : displayKey !== query ? (
            <TableSkeleton columnCount={3} />
          ) : (
            <SearchPrompt
              message={`Nothing matched “${query}”.`}
              hint="Check the spelling, or try just part of the name. Record IDs work too."
            />
          )}

          {isStale ? (
            <ClassLoadingIndicator overlay message="Searching" detail="Sweeping items, spells, NPCs, and zones." />
          ) : null}
        </div>

        {resolvedTiming ? <p className="pt-1 text-right text-[11px] uppercase tracking-[0.16em] text-[#9f8e79]">{resolvedTiming}</p> : null}
      </SectionCard>
    </>
  );
}
