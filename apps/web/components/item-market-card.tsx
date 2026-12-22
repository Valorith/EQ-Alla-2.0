"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { useMemo } from "react";
import type { ItemMarketData } from "@eq-alla/data";
import { CoinDisplay } from "./coin-display";
import type { ChartDataPoint } from "./item-market-chart";
import { copperToCoinValue, formatDate } from "./market-format";

// The charting library is far larger than the rest of the item page, and most
// items have no sales to plot, so it is only downloaded when there is a chart.
const PriceHistoryChart = dynamic(() => import("./item-market-chart").then((module) => module.PriceHistoryChart), {
  ssr: false,
  loading: () => <div className="h-[220px] w-full rounded-[10px] bg-white/[0.02] sm:h-[260px]" />
});

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-US").format(value);
}

function StatPill({
  label,
  value,
  detail
}: {
  label: string;
  value: ReactNode;
  detail?: string;
}) {
  return (
    <div className="min-w-0 flex-1 basis-[calc(50%-0.25rem)] rounded-[10px] border border-white/8 bg-white/[0.03] px-3 py-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#9e8b6a]">{label}</p>
      <div className="mt-1 text-[14px] font-semibold leading-5 text-[#f2ead9]">{value}</div>
      {detail ? <p className="mt-0.5 text-[11px] leading-4 text-[#7a8599]">{detail}</p> : null}
    </div>
  );
}

function buildChartData(market: ItemMarketData): ChartDataPoint[] {
  const dailyTrend = market.history?.dailyTrend ?? [];
  if (dailyTrend.length === 0) return [];

  return dailyTrend
    .map((d) => ({
      date: d.saleDate,
      dateLabel: formatDate(d.saleDate, { month: "short", day: "numeric" }),
      avg: Math.round(d.averagePrice),
      min: Math.round(d.minPrice),
      max: Math.round(d.maxPrice),
      sales: d.unitsSold || d.salesCount
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function ItemMarketCard({
  itemName,
  market
}: {
  itemName: string;
  market: ItemMarketData | null;
}) {
  const lowestListing = useMemo(() => {
    const sorted = [...(market?.listings?.listings ?? [])].sort((left, right) => left.price - right.price || left.priceRank - right.priceRank);
    return sorted[0] ?? null;
  }, [market?.listings?.listings]);
  const lastSale = market?.history?.recentSales?.[0] ?? null;
  const averagePrice = market?.history?.stats.averagePrice ?? 0;
  const totalSales = market?.history?.stats.totalSales ?? 0;
  const totalUnitsSold = market?.history?.stats.totalUnitsSold ?? 0;
  const hasAnyMarketData = Boolean(market && (market.hasSalesHistory || market.hasActiveListings));

  const chartData = useMemo(() => (market ? buildChartData(market) : []), [market]);

  return (
    <section className="h-full min-w-0 rounded-[12px] border border-white/10 bg-[linear-gradient(180deg,rgba(23,29,38,0.96),rgba(14,19,27,0.94))] shadow-[0_18px_40px_rgba(0,0,0,0.3)] backdrop-blur-sm">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/8 px-5 py-4">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#b99a67]">CW Nexus Market</p>
          <h2 className="text-[20px] font-medium leading-tight tracking-[-0.03em] text-[#f2ead9]">Price History</h2>
          <p className="max-w-[34ch] text-[13px] leading-5 text-[#aeb8ca]">{itemName}</p>
        </div>
        <div className="rounded-full border border-[#d1ad6b]/25 bg-[#d1ad6b]/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#e6d1a6]">
          {market?.rangeDays ?? 180} days
        </div>
      </div>

      {hasAnyMarketData ? (
        <div className="space-y-0">
          {/* Stats strip */}
          <div className="flex flex-wrap gap-2 border-b border-white/8 px-5 py-3">
            <StatPill
              label="Avg Sale"
              value={averagePrice > 0 ? <CoinDisplay value={copperToCoinValue(averagePrice)} /> : "—"}
              detail={totalSales > 0 ? `${formatNumber(totalSales)} sales / ${formatNumber(totalUnitsSold)} units` : undefined}
            />
            <StatPill
              label="Last Sale"
              value={lastSale ? <CoinDisplay value={copperToCoinValue(lastSale.totalCost)} /> : "—"}
              detail={lastSale ? `${formatNumber(lastSale.quantity)} sold • ${formatDate(lastSale.occurredAt, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}` : undefined}
            />
            <StatPill
              label="Lowest Listing"
              value={lowestListing ? <CoinDisplay value={copperToCoinValue(lowestListing.price)} /> : "—"}
              detail={lowestListing ? `${lowestListing.sellerCharacterName} • ${lowestListing.charges} charges` : undefined}
            />
            <StatPill
              label="Active Listings"
              value={formatNumber(market?.listings?.summary.totalListings ?? 0)}
              detail={
                market?.listings
                  ? `${formatNumber(market.listings.summary.distinctSellers)} sellers`
                  : undefined
              }
            />
          </div>

          {/* Chart */}
          <div className="px-5 py-4">
            {chartData.length > 0 ? (
              <PriceHistoryChart data={chartData} />
            ) : (
              <p className="py-6 text-center text-[14px] text-[#7a8599]">No sales to chart yet.</p>
            )}
          </div>
        </div>
      ) : (
        <div className="px-5 py-4">
          <div className="rounded-[10px] border border-dashed border-white/10 bg-white/[0.025] px-4 py-4">
            <p className="text-[15px] leading-6 text-[#d7deea]">
              {market?.message ?? "Prices could not be loaded from CW Nexus right now. Reload the page to try again."}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
