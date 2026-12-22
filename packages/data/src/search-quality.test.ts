import { describe, expect, it } from "vitest";
import { escapeLikePattern, isNamedNpcName, listFactions, getFactionDetail, listItems, listNpcs, listSpells, listZones, searchCatalog } from "./index";

describe("escapeLikePattern", () => {
  it("treats wildcards as literal text", () => {
    expect(escapeLikePattern("100%")).toBe("100\\%");
    expect(escapeLikePattern("fire_beetle")).toBe("fire\\_beetle");
    expect(escapeLikePattern("a\\b")).toBe("a\\\\b");
  });

  it("lets every apostrophe style match", () => {
    expect(["D'Vinn", "D`Vinn", "D’Vinn"].map(escapeLikePattern)).toEqual(["D_Vinn", "D_Vinn", "D_Vinn"]);
  });
});

describe("isNamedNpcName", () => {
  it.each(["#The_Avatar_of_War", "Fippy_Darkpaw", "#Lord_Nagafen", "The Prophet"])("treats %s as named", (name) => {
    expect(isNamedNpcName(name)).toBe(true);
  });

  it.each(["a_swordfish", "#a_froglok_king", "an_orc_pawn00", "the_restless_dead", "giant_rat", "A_Giant_Rat", "a swordfish", ""])(
    "treats %s as common",
    (name) => {
      expect(isNamedNpcName(name)).toBe(false);
    }
  );
});

describe("catalog search quality", () => {
  it("does not treat a bare wildcard as match-everything", async () => {
    const items = await listItems({ q: "%" });
    expect(items.every((item) => item.name.includes("%"))).toBe(true);
  });

  it("finds backtick names from a typed or curly apostrophe", async () => {
    const [plain, curly] = await Promise.all([listNpcs({ q: "D'Vinn" }), listNpcs({ q: "D’Vinn" })]);
    expect(plain.some((npc) => /D[`']Vinn/.test(npc.name))).toBe(true);
    expect(curly.map((npc) => npc.id)).toEqual(plain.map((npc) => npc.id));
  });

  it("keeps the type filter inside the rest of the item query", async () => {
    const [books, containers] = await Promise.all([
      listItems({ q: "tome", type: "Book" }),
      listItems({ q: "backpack", type: "Container" })
    ]);
    expect(books.every((item) => /tome/i.test(item.name))).toBe(true);
    expect(containers.length).toBeGreaterThan(0);
    expect(containers.every((item) => /backpack/i.test(item.name))).toBe(true);
  });

  it("ranks an exact NPC name above higher level partial matches", async () => {
    const npcs = await listNpcs({ q: "a skeleton" });
    expect(npcs[0]?.name.toLowerCase()).toBe("a skeleton");
  });

  it("finds an NPC by record ID in the global search", async () => {
    const [npc] = await listNpcs({ zone: "South Qeynos" });
    const hits = await searchCatalog(String(npc.id));
    expect(hits.find((hit) => hit.type === "npc")?.id).toBe(String(npc.id));
  });

  it("marks a zone found by its numeric ID", async () => {
    const [zone] = await listZones({ q: "qeynos" });
    const hits = await searchCatalog(String(zone.id));
    expect(hits.some((hit) => hit.type === "zone" && hit.recordId === String(zone.id))).toBe(true);
  });

  it("answers broad NPC filters without a name quickly", async () => {
    const startedAt = performance.now();
    const [byZone, byLevel, byRace] = await Promise.all([
      listNpcs({ zone: "South Qeynos" }),
      listNpcs({ minLevel: 50 }),
      listNpcs({ race: "Human", named: true })
    ]);

    expect(byZone.length).toBeGreaterThan(0);
    expect(byZone.every((npc) => npc.zone.includes("South Qeynos"))).toBe(true);
    expect(byLevel.length).toBeGreaterThan(0);
    expect(byLevel.every((npc) => Number(npc.level) >= 50)).toBe(true);
    expect(byRace.length).toBeGreaterThan(0);
    expect(byRace.every((npc) => npc.race.includes("Human") && npc.named)).toBe(true);
    // These used to take the better part of a minute.
    expect(performance.now() - startedAt).toBeLessThan(10_000);
  }, 30_000);

  it("lists spells matched by name before spells matched by a casting message", async () => {
    const spells = await listSpells({ q: "torrent" });
    const nameMatches = spells.map((spell) => spell.name.toLowerCase().includes("torrent"));
    expect(nameMatches[0]).toBe(true);
    expect(nameMatches.lastIndexOf(true)).toBeLessThan(nameMatches.indexOf(false));
  });

  it("shows the class that satisfies a level-only spell filter", async () => {
    const spells = await listSpells({ level: 49, levelMode: "exact" });
    expect(spells.length).toBeGreaterThan(0);
    expect(spells.every((spell) => spell.level === 49)).toBe(true);
    // A spell shared by several classes used to vanish unless its first class matched.
    expect(spells.some((spell) => spell.classes[0] !== spell.className)).toBe(true);
  });

  it("gives zones a real level range", async () => {
    const zones = await listZones({ q: "karnor" });
    expect(zones[0]?.levelRange).toMatch(/\d/);
  });

  it("formats NPC names on faction pages", async () => {
    const faction = (await listFactions()).find((entry) => entry.raisedByCount > 0);
    const detail = await getFactionDetail(faction!.id);
    expect(detail?.raisedBy.length).toBeGreaterThan(0);
    expect(detail?.raisedBy.every((entry) => !/[_#]/.test(entry.name))).toBe(true);
  });
});
