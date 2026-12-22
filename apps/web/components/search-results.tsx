import type { ReactNode } from "react";

/**
 * Heading for a result list. Searches are capped, so a list that is exactly at
 * the cap is reported as "First 100", never as the total number of matches.
 */
export function describeResultCount(count: number, singular: string, plural: string, limit?: number) {
  if (limit !== undefined && count >= limit) {
    return `First ${count.toLocaleString("en-US")} ${plural}`;
  }

  return `${count.toLocaleString("en-US")} ${count === 1 ? singular : plural}`;
}

export function ResultLimitNotice({ count, limit, noun }: { count: number; limit: number; noun: string }) {
  if (count < limit) {
    return null;
  }

  return (
    <p className="mb-4 rounded-xl border border-[#d7a45f]/22 bg-[#d7a45f]/8 px-4 py-2.5 text-[13px] leading-5 text-[#e4d0aa]">
      More {noun} match than are shown. Only the closest {limit} are listed, so add a filter or a longer name to find the rest.
    </p>
  );
}

export function SearchStatus({ children }: { children: ReactNode }) {
  return children ? <p className="text-xs font-medium text-[#ccb594]">{children}</p> : null;
}

export function describeSearchStatus({
  hasError,
  isFetching,
  isApplied,
  hasFilters
}: {
  hasError: boolean;
  isFetching: boolean;
  isApplied: boolean;
  hasFilters: boolean;
}) {
  if (isFetching) return "Refreshing results...";
  if (hasError) return "";
  if (isApplied) return "Filters applied";
  return hasFilters ? "Press Search to apply filters" : "";
}
