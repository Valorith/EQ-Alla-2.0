"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { copperToLabel, copperToShortLabel } from "./market-format";

export type ChartDataPoint = {
  date: string;
  dateLabel: string;
  avg: number;
  min: number;
  max: number;
  sales: number;
};

function ChartTooltipContent({ active, payload, label }: { active?: boolean; payload?: Array<{ value: number; dataKey: string }>; label?: string }) {
  if (!active || !payload?.length) return null;

  const avg = payload.find((p) => p.dataKey === "avg")?.value ?? 0;
  const min = payload.find((p) => p.dataKey === "min")?.value ?? 0;
  const max = payload.find((p) => p.dataKey === "max")?.value ?? 0;
  const sales = payload.find((p) => p.dataKey === "sales")?.value ?? 0;

  return (
    <div className="rounded-[10px] border border-white/15 bg-[rgba(14,19,27,0.96)] px-3 py-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.5)]">
      <p className="text-[11px] font-semibold text-[#ddd2b5]">{label}</p>
      <div className="mt-1.5 space-y-1 text-[12px]">
        <p className="text-[#f2ead9]">
          <span className="text-[#98a5b8]">Avg: </span>{copperToLabel(avg)}
        </p>
        {min !== max && (
          <p className="text-[#f2ead9]">
            <span className="text-[#98a5b8]">Range: </span>{copperToLabel(min)} – {copperToLabel(max)}
          </p>
        )}
        {sales > 0 && (
          <p className="text-[#f2ead9]">
            <span className="text-[#98a5b8]">Sold: </span>{sales} units
          </p>
        )}
      </div>
    </div>
  );
}

export function PriceHistoryChart({ data }: { data: ChartDataPoint[] }) {
  if (data.length === 0) {
    return (
      <div className="flex h-[220px] items-center justify-center rounded-[10px] border border-dashed border-white/10 bg-white/[0.02]">
        <p className="text-[14px] text-[#7a8599]">No price history available for chart</p>
      </div>
    );
  }

  const allPrices = data.flatMap((d) => [d.min, d.max, d.avg]);
  const dataMin = Math.min(...allPrices);
  const dataMax = Math.max(...allPrices);
  const range = dataMax - dataMin;

  const stepOptions = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];
  const targetSteps = 4;
  const rawStep = Math.max(range, 1) / targetSteps;
  const step = stepOptions.find((s) => s >= rawStep) ?? Math.ceil(rawStep / 1000) * 1000;

  const yMin = Math.max(0, Math.floor(dataMin / step) * step);
  const yMax = Math.ceil(dataMax / step) * step;
  const ticks: number[] = [];
  for (let v = yMin; v <= yMax; v += step) {
    ticks.push(v);
  }
  const longestLabel = Math.max(...ticks.map((t) => copperToShortLabel(t).length));
  const yAxisWidth = Math.max(36, longestLabel * 7 + 4);

  return (
    <div className="h-[220px] w-full sm:h-[260px]">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="priceGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#d1ad6b" stopOpacity={0.25} />
              <stop offset="100%" stopColor="#d1ad6b" stopOpacity={0.02} />
            </linearGradient>

          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
          <XAxis
            dataKey="dateLabel"
            tick={{ fill: "#7a8599", fontSize: 10 }}
            tickLine={false}
            axisLine={{ stroke: "rgba(255,255,255,0.08)" }}
            interval="preserveStartEnd"
            minTickGap={40}
          />
          <YAxis
            domain={[yMin, yMax]}
            ticks={ticks}
            tick={{ fill: "#7a8599", fontSize: 10 }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => copperToShortLabel(v)}
            width={yAxisWidth}
          />
          <Tooltip content={<ChartTooltipContent />} cursor={{ stroke: "rgba(209,173,107,0.2)", strokeWidth: 1 }} />
          <Area
            type="monotone"
            dataKey="avg"
            stroke="#d1ad6b"
            strokeWidth={2}
            fill="url(#priceGradient)"
            dot={false}
            activeDot={{ r: 4, fill: "#d1ad6b", stroke: "#0e131b", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
