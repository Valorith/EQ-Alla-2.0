import { getItemMarketData } from "@eq-alla/data";
import { ItemMarketCard } from "./item-market-card";

export async function ItemMarketSection({ itemId, itemName }: { itemId: number; itemName: string }) {
  return <ItemMarketCard itemName={itemName} market={await getItemMarketData(itemId)} />;
}

export function ItemMarketSkeleton() {
  return (
    <section className="h-full min-w-0 rounded-[12px] border border-white/10 bg-[linear-gradient(180deg,rgba(23,29,38,0.96),rgba(14,19,27,0.94))] shadow-[0_18px_40px_rgba(0,0,0,0.3)]">
      <div className="space-y-1 border-b border-white/8 px-5 py-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#b99a67]">CW Nexus Market</p>
        <h2 className="text-[20px] font-medium leading-tight tracking-[-0.03em] text-[#f2ead9]">Price History</h2>
        <p className="text-[13px] leading-5 text-[#aeb8ca]">Loading prices...</p>
      </div>
    </section>
  );
}
