import { cacheGetOrResolve } from "./cache";
import { bodyTypeNameMap } from "./body-type-names";
import { getCraftedSpellRecipeRefsForItem } from "./crafted-spells";
import { getDb } from "./db";
import { itemClassNames, itemSlotFlags } from "./item-search-filters";
import { canonicalizeItemTypeName, itemTypeIdFromName, itemTypeNameFromId } from "./item-types";
import {
  getLootChestNpcIds,
  getLootChestNpcIdsForSourceNpcId,
  getLootChestNpcIdsForSourceNpcIds,
  getLootChestSourceNpcIdsByChestNpcId,
  getLootChestSourceNpcIdsForZoneShortName,
  getLootChestZoneShortNamesBySourceNpcId,
  listLootChestSourceNpcIds
} from "./loot-chest-npc-attribution";
import { getManualNpcIdsForZone, getManualNpcZoneLinksByNpcId, listManualZoneNpcIds } from "./manual-npc-zone-overrides";
import { formatPlayableItemRaceMask, playableItemRaceFlags, raceNames } from "./race-names";
import { getReferenceSpellEffectName, getSpellEffectName, resolveSpellEffectDirection, summarizeSpellEffects } from "./spell-effects";
import { formatExpansion, formatZoneEra, getZoneEraLabels, listZoneEraDefinitions, matchesZoneEraFilter } from "./zone-eras";
import { resultLimits } from "./result-limits";
import { sql } from "kysely";
import type {
  CatalogStats,
  FactionDetail,
  ItemAvailability,
  FactionSummary,
  ItemDetail,
  ItemDetailStat,
  ItemDetailStatSection,
  ItemSummary,
  NpcDetail,
  NpcSummary,
  PetDetail,
  PetSummary,
  RecipeDetail,
  RecipeStationRequirement,
  RecipeStationZone,
  RecipeSummary,
  SearchHit,
  SpellEffect,
  SpellDetail,
  SpellSummary,
  SpawnGroupDetail,
  TaskDetail,
  ZoneByLevelSummary,
  ZoneCraftingService,
  ZoneDetail,
  ZoneLevelBand,
  ZoneSummary
} from "./types";

type ItemFilters = {
  q?: string;
  classNames?: string[];
  races?: string[];
  slots?: string[];
  type?: string;
  source?: string;
  tradeable?: boolean;
  minLevel?: number;
  maxLevel?: number;
  minAc?: number;
  minHp?: number;
  minMana?: number;
  minDamage?: number;
  maxDelay?: number;
  minStr?: number;
  minSta?: number;
  minAgi?: number;
  minDex?: number;
  minInt?: number;
  minWis?: number;
  minCha?: number;
  minMr?: number;
  minFr?: number;
  minCr?: number;
  minDr?: number;
  minPr?: number;
  minCorruption?: number;
  minAttack?: number;
  minHaste?: number;
  minAccuracy?: number;
  minSpellDamage?: number;
  minHealAmount?: number;
};
type SpellFilters = { q?: string; className?: string; level?: number; levelMode?: "exact" | "min" | "max" };
type NpcFilters = {
  q?: string;
  zone?: string;
  minLevel?: number;
  maxLevel?: number;
  minHp?: number;
  maxHp?: number;
  race?: string;
  className?: string;
  bodyType?: string;
  named?: boolean;
  merchant?: boolean;
};
type ZoneFilters = { q?: string; era?: string };
type RecipeFilters = { q?: string; tradeskill?: string; minTrivial?: number; maxTrivial?: number };
type PetFilters = { className?: string; classNames?: string[] };

type ItemSearchRow = {
  id: number;
  name: string;
  itemclass: number;
  itemtype: number;
  slots: number;
  classes: number;
  races: number;
  nodrop: number;
  reqlevel: number;
  damage: number;
  delay: number;
  source: string | null;
  ac: number;
  hp: number;
  mana: number;
  astr: number;
  asta: number;
  aagi: number;
  adex: number;
  aint: number;
  awis: number;
  acha: number;
  mr: number;
  fr: number;
  cr: number;
  dr: number;
  pr: number;
  svcorruption: number;
  attack: number;
  haste: number;
  accuracy: number;
  spelldmg: number;
  healamt: number;
  icon: number;
};

const db = getDb();
const sourceMode = db ? "live" : "database-unavailable";
const databaseEnabled = Boolean(db);
const itemSearchLimit = resultLimits.items;
const itemSearchCacheTtlSeconds = 60;
const listCacheTtlSeconds = 60;
// Records and whole-catalog rollups change only when content is edited, and are
// the slowest queries here, so they can go a little longer than searches.
const detailCacheTtlSeconds = 300;
const catalogSearchTypeLimit = resultLimits.catalogPerType;
const npcSummaryLimit = resultLimits.npcs;
const npcCandidateBatchSize = 2_000;
const zoneLevelBandSize = 5;
export const zoneByLevelCap = 60;
const zoneLevelBandMaximum = zoneByLevelCap;
const zoneLevelBandSignificanceFloor = 5;
const publicZoneStatusCeiling = 1;
const requiredTrackableNpcValue = 1;
const merchantNpcClasses = [40, 41, 59, 61, 67, 68, 70] as const;
export const spellSearchLevelCap = 60;
export const petSearchLevelCap = 60;

const classNames = itemClassNames;

const classCodes = [
  "WAR",
  "CLR",
  "PAL",
  "RNG",
  "SHD",
  "DRU",
  "MNK",
  "BRD",
  "ROG",
  "SHM",
  "NEC",
  "WIZ",
  "MAG",
  "ENC",
  "BST",
  "BER"
] as const;

const slotFlags = itemSlotFlags;

const sizeNames: Record<number, string> = {
  0: "TINY",
  1: "SMALL",
  2: "MEDIUM",
  3: "LARGE",
  4: "GIANT"
};

const skillNames: Record<number, string> = {
  0: "1HS",
  1: "2HS",
  2: "1HP",
  3: "1HB",
  4: "2HB",
  5: "Archery",
  7: "Throwing",
  8: "Shield",
  35: "2HP",
  42: "H2H"
};

// Canonical EQEmu skill IDs from common/skills.h.
export const eqEmuSkillTypeNames: Record<number, string> = {
  [-1]: "Hit",
  0: "1H Blunt",
  1: "1H Slashing",
  2: "2H Blunt",
  3: "2H Slashing",
  4: "Abjuration",
  5: "Alteration",
  6: "Apply Poison",
  7: "Archery",
  8: "Backstab",
  9: "Bind Wound",
  10: "Bash",
  11: "Block",
  12: "Brass Instruments",
  13: "Channeling",
  14: "Conjuration",
  15: "Defense",
  16: "Disarm",
  17: "Disarm Traps",
  18: "Divination",
  19: "Dodge",
  20: "Double Attack",
  21: "Dragon Punch",
  22: "Dual Wield",
  23: "Eagle Strike",
  24: "Evocation",
  25: "Feign Death",
  26: "Flying Kick",
  27: "Forage",
  28: "Hand to Hand",
  29: "Hide",
  30: "Kick",
  31: "Meditate",
  32: "Mend",
  33: "Offense",
  34: "Parry",
  35: "Pick Lock",
  36: "1H Piercing",
  37: "Riposte",
  38: "Round Kick",
  39: "Safe Fall",
  40: "Sense Heading",
  41: "Singing",
  42: "Sneak",
  43: "Specialize Abjuration",
  44: "Specialize Alteration",
  45: "Specialize Conjuration",
  46: "Specialize Divination",
  47: "Specialize Evocation",
  48: "Pick Pockets",
  49: "Stringed Instruments",
  50: "Swimming",
  51: "Throwing",
  52: "Tiger Claw",
  53: "Tracking",
  54: "Wind Instruments",
  55: "Fishing",
  56: "Make Poison",
  57: "Tinkering",
  58: "Research",
  59: "Alchemy",
  60: "Baking",
  61: "Tailoring",
  62: "Sense Traps",
  63: "Blacksmithing",
  64: "Fletching",
  65: "Brewing",
  66: "Alcohol Tolerance",
  67: "Begging",
  68: "Jewelry Making",
  69: "Pottery",
  70: "Percussion Instruments",
  71: "Intimidation",
  72: "Berserking",
  73: "Taunt",
  74: "Frenzy",
  75: "Remove Traps",
  76: "Triple Attack",
  77: "2H Piercing"
};

const lightNames: Record<number, string> = {
  9: "Light",
  10: "Greater Light",
  11: "Brilliant Light",
  12: "Shiny Light"
};

const effectCastTypes: Record<number, string> = {
  0: "Combat",
  1: "Clicky",
  2: "Clicky",
  3: "Clicky",
  4: "Must Equip. Clicky",
  5: "Inventory Clicky"
};

const twoHandDamageBonuses = [
  0,
  14, 14, 14, 14, 14, 14, 14, 14, 14,
  14, 14, 14, 14, 14, 14, 14, 14, 14, 14,
  14, 14, 14, 14, 14, 14, 14, 14, 35, 35,
  36, 36, 37, 37, 38, 38, 39, 39, 40, 40,
  42, 42, 42, 45, 45, 47, 48, 49, 49, 51,
  51, 52, 53, 54, 54, 56, 56, 57, 58, 59,
  59, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  68, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 80, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 88
];

const npcClassNames: Record<number, string> = {
  1: "Warrior",
  2: "Cleric",
  3: "Paladin",
  4: "Ranger",
  5: "Shadow Knight",
  6: "Druid",
  7: "Monk",
  8: "Bard",
  9: "Rogue",
  10: "Shaman",
  11: "Necromancer",
  12: "Wizard",
  13: "Magician",
  14: "Enchanter",
  15: "Beastlord",
  16: "Berserker",
  20: "Warrior Guildmaster",
  21: "Cleric Guildmaster",
  22: "Paladin Guildmaster",
  23: "Ranger Guildmaster",
  24: "Shadow Knight Guildmaster",
  25: "Druid Guildmaster",
  26: "Monk Guildmaster",
  27: "Bard Guildmaster",
  28: "Rogue Guildmaster",
  29: "Shaman Guildmaster",
  30: "Necromancer Guildmaster",
  31: "Wizard Guildmaster",
  32: "Magician Guildmaster",
  33: "Enchanter Guildmaster",
  34: "Beastlord Guildmaster",
  35: "Berserker Guildmaster",
  40: "Banker",
  41: "Merchant",
  59: "Discord Merchant",
  60: "Adventure Recruiter",
  61: "Adventure Merchant",
  62: "Adventure Treasure",
  63: "Tribute Master",
  64: "Guild Tribute Master",
  66: "Guild Banker",
  67: "Radiant Crystal Merchant",
  68: "Ebon Crystal Merchant",
  69: "Fellowship Master",
  70: "Alternate Currency Merchant",
  71: "Mercenary Liaison"
};

const spellSkillSpecialNames: Record<number, string> = {
  98: "Combat Ability"
};

export const itemElementDamageTypeNames: Record<number, string> = {
  1: "Magic",
  2: "Fire",
  3: "Cold",
  4: "Poison",
  5: "Disease",
  6: "Chromatic",
  7: "Prismatic",
  9: "Corruption"
};

export const bardSkillTypeNames: Record<number, string> = {
  23: "Woodwind",
  24: "Strings",
  25: "Brass",
  26: "Percussion",
  50: "Singing",
  51: "All Instruments"
};

function formatSkillModifierType(skillId: number | null | undefined) {
  const normalized = Number(skillId ?? 0);
  if (normalized < 0) {
    return eqEmuSkillTypeNames[normalized] ?? `Skill ${normalized}`;
  }

  if (normalized === 0) {
    return undefined;
  }

  return eqEmuSkillTypeNames[normalized] ?? `Skill ${normalized}`;
}

function formatSkillModifierValue(value: number | null | undefined, skillId: number | null | undefined) {
  const normalizedValue = Number(value ?? 0);
  if (normalizedValue === 0) {
    return undefined;
  }

  const prefix = normalizedValue > 0 ? "+" : "";
  const skillName = formatSkillModifierType(skillId);
  return skillName ? `${skillName}: ${prefix}${normalizedValue}%` : `${prefix}${normalizedValue}%`;
}

function formatExtraDamageSkillType(skillId: number | null | undefined) {
  const normalized = Number(skillId ?? 0);
  if (normalized <= 0) {
    return undefined;
  }

  return skillNames[normalized - 1] ?? skillNames[normalized] ?? eqEmuSkillTypeNames[normalized] ?? `Skill ${normalized}`;
}

function formatItemElementDamageType(typeId: number | null | undefined) {
  const normalized = Number(typeId ?? 0);
  if (normalized <= 0) {
    return undefined;
  }

  return itemElementDamageTypeNames[normalized] ?? `Type ${normalized}`;
}

function formatItemElementDamageLabel(typeId: number | null | undefined) {
  const typeName = formatItemElementDamageType(typeId);
  return typeName ? `${typeName} Dmg` : "Elemental Dmg";
}

function formatBardModifierType(typeId: number | null | undefined) {
  const normalized = Number(typeId ?? 0);
  if (normalized <= 0) {
    return undefined;
  }

  return bardSkillTypeNames[normalized] ?? `Type ${normalized}`;
}

function formatBaneRace(raceId: number | null | undefined) {
  const normalized = Number(raceId ?? 0);
  if (normalized <= 0) {
    return undefined;
  }

  return raceNames[normalized] ?? `Race ${normalized}`;
}

function formatBaneBodyType(bodyType: number | null | undefined) {
  const normalized = Number(bodyType ?? 0);
  if (normalized <= 0) {
    return undefined;
  }

  return bodyTypeNameMap[normalized] ?? `Body Type ${normalized}`;
}

const npcSpawnContentFlagsIgnoredForAvailability = ["cw_halloween", "cw_christmas"] as const;

function sqlStringLiteral(value: string) {
  return `'${value.replaceAll("'", "''")}'`;
}

function ignoredContentFlagCondition(alias: string, column: string, ignoredFlags: readonly string[]) {
  if (ignoredFlags.length === 0) {
    return "";
  }

  return `lower(trim(coalesce(${alias}.${column}, ''))) in (${ignoredFlags.map(sqlStringLiteral).join(", ")})`;
}

function enabledContentFlagsCondition(
  alias: string,
  requiredColumn = "content_flags",
  disabledColumn = "content_flags_disabled",
  ignoredFlags: readonly string[] = []
) {
  const ignoredRequiredFlag = ignoredContentFlagCondition(alias, requiredColumn, ignoredFlags);
  const ignoredDisabledFlag = ignoredContentFlagCondition(alias, disabledColumn, ignoredFlags);

  return `(
    (
      coalesce(${alias}.${requiredColumn}, '') = ''
      ${ignoredRequiredFlag ? `or ${ignoredRequiredFlag}` : ""}
      or exists (
        select 1
        from content_flags required_cf
        where required_cf.flag_name = ${alias}.${requiredColumn}
          and coalesce(required_cf.enabled, 0) <> 0
      )
    )
    and (
      coalesce(${alias}.${disabledColumn}, '') = ''
      ${ignoredDisabledFlag ? `or ${ignoredDisabledFlag}` : ""}
      or not exists (
        select 1
        from content_flags disabled_cf
        where disabled_cf.flag_name = ${alias}.${disabledColumn}
          and coalesce(disabled_cf.enabled, 0) <> 0
      )
    )
  )`;
}

function trackableNpcCondition(alias: string) {
  return `(
    coalesce(${alias}.trackable, 0) = ${requiredTrackableNpcValue}
    and lower(trim(coalesce(${alias}.name, ''))) <> 'bazaar'
  )`;
}

function enabledRecipeCondition(alias: string) {
  return `coalesce(${alias}.enabled, 1) = 1`;
}

function merchantAvailabilityCondition(alias: string) {
  return `(
    coalesce(${alias}.min_status, 0) <= ${publicZoneStatusCeiling}
    and ${enabledContentFlagsCondition(alias)}
  )`;
}

function publicEnabledSpawnSubquery(alias: string) {
  return sql.raw(`(
    select
      s2.id as spawn2_id,
      s2.spawngroupID,
      s2.zone,
      s2.version,
      s2.x,
      s2.y,
      s2.z,
      s2.respawntime,
      z.long_name,
      s2.content_flags,
      s2.content_flags_disabled
    from spawn2 s2
    left join spawn2_disabled s2d
      on s2d.spawn2_id = s2.id
     and coalesce(s2d.disabled, 0) <> 0
    join (
      select short_name, min(long_name) as long_name
      from zone
      where coalesce(version, 0) = 0
        and coalesce(min_status, 0) <= ${publicZoneStatusCeiling}
      group by short_name
    ) z on z.short_name = s2.zone
    where s2d.spawn2_id is null
      and coalesce(s2.version, 0) in (0, -1)
      and ${enabledContentFlagsCondition(
        "s2",
        "content_flags",
        "content_flags_disabled",
        npcSpawnContentFlagsIgnoredForAvailability
      )}
  ) ${alias}`);
}

const resistNames: Record<number, string> = {
  0: "Unresistable",
  1: "Magic",
  2: "Fire",
  3: "Cold",
  4: "Poison",
  5: "Disease",
  6: "Chromatic",
  7: "Prismatic",
  9: "Corruption",
  255: "Beneficial"
};

const targetNames: Record<number, string> = {
  1: "Line of sight",
  2: "Area of effect over the caster",
  3: "Group teleport",
  4: "Area of effect around the caster",
  5: "Single target",
  6: "Self only",
  8: "Area of effect around the target",
  9: "Animal",
  10: "Undead only",
  11: "Summoned beings",
  13: "Life Tap",
  14: "Caster's pet",
  15: "Target's corpse",
  16: "Plant",
  17: "Giant",
  18: "Dragon",
  20: "Targeted area of effect life tap",
  24: "Area of effect on undeads",
  32: "Area of effect around the caster",
  33: "NPC hate list",
  34: "Dungeon object",
  35: "Muramite",
  36: "Area - PC only",
  37: "Area - NPC only",
  38: "Summoned pet",
  39: "Group without pets",
  40: "Friendly area of effect",
  41: "Group",
  42: "Self only (directional)",
  43: "Group with pets",
  44: "Beam"
};

const spellTypeNames: Record<number, string> = {
  1: "Nuke",
  2: "Heal",
  4: "Root",
  8: "Buff",
  16: "Escape",
  32: "Pet",
  64: "Lifetap",
  128: "Snare",
  256: "Dot"
};

const recipeTradeskillNames: Record<number, string> = {
  55: "Fishing",
  56: "Poison",
  57: "Tinkering",
  58: "Research",
  59: "Alchemy",
  60: "Baking",
  61: "Tailoring",
  63: "Blacksmithing",
  64: "Fletching",
  65: "Brewing",
  68: "Jewelry",
  69: "Pottery",
  75: "Poison"
};

const staticTradeskillContainers: Record<number, { name: string; icon: string }> = {
  14: { name: "Oven", icon: "" },
  15: { name: "Mixing Bowl", icon: "" },
  16: { name: "Loom", icon: "" },
  17: { name: "Forge", icon: "" },
  18: { name: "Fletching Kit", icon: "" },
  19: { name: "Brewing Barrel", icon: "" },
  20: { name: "Jeweler's Kit", icon: "" },
  21: { name: "Pottery Wheel", icon: "" },
  22: { name: "Kiln", icon: "" },
  31: { name: "Forge", icon: "" },
  32: { name: "Forge", icon: "" },
  33: { name: "Forge", icon: "" },
  34: { name: "Forge", icon: "" },
  36: { name: "Forge", icon: "" },
  38: { name: "Forge", icon: "" },
  39: { name: "Forge", icon: "" },
  40: { name: "Forge", icon: "" },
  47: { name: "Forge", icon: "" },
  48: { name: "Forge", icon: "" }
};

const zoneCraftingObjectTypes = [
  9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 24, 30, 31, 32, 33, 34, 35, 36, 38, 39, 40, 41, 42, 43, 44,
  45, 46, 47, 48, 49, 50
] as const;

type ZoneCraftingServiceDefinition = Pick<ZoneCraftingService, "slug" | "label">;

const zoneCraftingServiceOrder = [
  "Alchemy",
  "Tinkering",
  "Poisoncrafting",
  "Research",
  "Baking / Oven",
  "Tailoring / Loom",
  "Blacksmithing / Forge",
  "Fletching",
  "Brewing",
  "Jewelcraft",
  "Pottery Wheel",
  "Pottery Kiln",
  "Fly Making",
  "Experiment Combine"
] as const;

const zoneCraftingServiceRank = new Map<string, number>(zoneCraftingServiceOrder.map((label, index) => [label, index]));

const zoneCraftingServicesByType: Record<number, ZoneCraftingServiceDefinition> = {
  9: { slug: "alchemy", label: "Alchemy" },
  10: { slug: "tinkering", label: "Tinkering" },
  11: { slug: "research", label: "Research" },
  12: { slug: "poisoncrafting", label: "Poisoncrafting" },
  13: { slug: "experiment", label: "Experiment Combine" },
  14: { slug: "baking", label: "Baking / Oven" },
  15: { slug: "baking", label: "Baking / Oven" },
  16: { slug: "tailoring", label: "Tailoring / Loom" },
  17: { slug: "blacksmithing", label: "Blacksmithing / Forge" },
  18: { slug: "fletching", label: "Fletching" },
  19: { slug: "brewing", label: "Brewing" },
  20: { slug: "jewelcraft", label: "Jewelcraft" },
  21: { slug: "pottery-wheel", label: "Pottery Wheel" },
  22: { slug: "pottery-kiln", label: "Pottery Kiln" },
  24: { slug: "experiment", label: "Experiment Combine" },
  30: { slug: "experiment", label: "Experiment Combine" },
  31: { slug: "blacksmithing", label: "Blacksmithing / Forge" },
  32: { slug: "blacksmithing", label: "Blacksmithing / Forge" },
  33: { slug: "blacksmithing", label: "Blacksmithing / Forge" },
  34: { slug: "blacksmithing", label: "Blacksmithing / Forge" },
  35: { slug: "blacksmithing", label: "Blacksmithing / Forge" },
  36: { slug: "blacksmithing", label: "Blacksmithing / Forge" },
  38: { slug: "blacksmithing", label: "Blacksmithing / Forge" },
  39: { slug: "blacksmithing", label: "Blacksmithing / Forge" },
  40: { slug: "blacksmithing", label: "Blacksmithing / Forge" },
  41: { slug: "tailoring", label: "Tailoring / Loom" },
  42: { slug: "tailoring", label: "Tailoring / Loom" },
  43: { slug: "tailoring", label: "Tailoring / Loom" },
  44: { slug: "fletching", label: "Fletching" },
  45: { slug: "pottery-wheel", label: "Pottery Wheel" },
  46: { slug: "fly-making", label: "Fly Making" },
  47: { slug: "blacksmithing", label: "Blacksmithing / Forge" },
  48: { slug: "blacksmithing", label: "Blacksmithing / Forge" },
  49: { slug: "blacksmithing", label: "Blacksmithing / Forge" },
  50: { slug: "blacksmithing", label: "Blacksmithing / Forge" }
};

const recipeStationFallbackByTradeskill: Record<number, RecipeStationRequirement> = {
  56: { slug: "poisoncrafting", label: "Poisoncrafting" },
  57: { slug: "tinkering", label: "Tinkering" },
  58: { slug: "research", label: "Research" },
  59: { slug: "alchemy", label: "Alchemy" },
  60: { slug: "baking", label: "Baking / Oven" },
  61: { slug: "tailoring", label: "Tailoring / Loom" },
  63: { slug: "blacksmithing", label: "Blacksmithing / Forge" },
  64: { slug: "fletching", label: "Fletching" },
  65: { slug: "brewing", label: "Brewing" },
  68: { slug: "jewelcraft", label: "Jewelcraft" },
  75: { slug: "poisoncrafting", label: "Poisoncrafting" }
};

const zoneCraftingObjectTypesBySlug = Object.entries(zoneCraftingServicesByType).reduce<Record<string, number[]>>((accumulator, [type, service]) => {
  if (!accumulator[service.slug]) {
    accumulator[service.slug] = [];
  }

  accumulator[service.slug].push(Number(type));
  return accumulator;
}, {});

/**
 * Escapes LIKE metacharacters so "%" and "_" are searched for literally, and
 * lets any apostrophe match any other. The catalog mixes ' and ` in names
 * ("D`Vinn", "Qeynos' Finest") and phones type a curly quote, so an exact
 * comparison misses records that are plainly there.
 */
export function escapeLikePattern(value: string) {
  return value.replace(/[\\%_]/g, "\\$&").replace(/['`\u2018\u2019\u00b4]/g, "_");
}

function like(query?: string) {
  return `%${escapeLikePattern(query ?? "")}%`;
}

function likePrefix(query: string) {
  return `${escapeLikePattern(query)}%`;
}

function foldApostrophes(value: string) {
  return value.replace(/[`\u2018\u2019\u00b4]/g, "'");
}

function normalizedNpcSearchText(value?: string) {
  return value
    ?.toLowerCase()
    .replace(/[#!~]/g, "")
    .replace(/_/g, " ")
    .replace(/\d+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function npcSearchTerms(query?: string) {
  const normalized = normalizedNpcSearchText(query);
  if (!normalized) {
    return [];
  }

  const withoutLeadingArticle = normalized.replace(/^the\s+/, "").trim();
  return [...new Set([normalized, withoutLeadingArticle].filter(Boolean))];
}

function normalizeText(value?: string) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function normalizeNumber(value?: number) {
  return Number.isFinite(value) ? Number(value) : undefined;
}

function parseExactNumericQueryId(value?: string) {
  const normalized = normalizeText(value);

  if (!normalized || !/^\d+$/.test(normalized)) {
    return undefined;
  }

  const parsed = Number(normalized);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

// In the EQEmu item schema used here, `nodrop = 0` means the item is no-drop
// and `nodrop = 1` means it can be traded.
function isTradeableItem(nodrop: number | null | undefined) {
  return Number(nodrop ?? 0) !== 0;
}

export function formatItemFlags(item: {
  magic?: number | null;
  loregroup?: number | null;
  nodrop?: number | null;
  norent?: number | null;
  attuneable?: number | null;
  artifactflag?: number | null;
  evoitem?: number | null;
  summonedflag?: number | null;
  questitemflag?: number | null;
  tradeskills?: number | null;
  potionbelt?: number | null;
  nopet?: number | null;
}) {
  return [
    Number(item.magic ?? 0) > 0 ? "Magic" : null,
    Number(item.loregroup ?? 0) !== 0 ? "Lore" : null,
    !isTradeableItem(item.nodrop) ? "No Drop" : null,
    Number(item.norent ?? 1) === 0 ? "No Rent" : null,
    Number(item.attuneable ?? 0) > 0 ? "Attuneable" : null,
    Number(item.artifactflag ?? 0) > 0 ? "Artifact" : null,
    Number(item.evoitem ?? 0) > 0 ? "Evolving" : null,
    Number(item.summonedflag ?? 0) > 0 ? "Summoned" : null,
    Number(item.questitemflag ?? 0) > 0 ? "Quest Item" : null,
    Number(item.tradeskills ?? 0) > 0 ? "Tradeskill" : null,
    Number(item.potionbelt ?? 0) > 0 ? "Potion Belt" : null,
    Number(item.nopet ?? 0) > 0 ? "No Pet" : null
  ].filter((value): value is string => Boolean(value));
}

function effectiveItemLevel(levelRequired: number | null | undefined) {
  return Math.max(1, Number(levelRequired ?? 0));
}

function normalizeItemFilters(filters: ItemFilters = {}): ItemFilters {
  const classNames = Array.from(
    new Set((filters.classNames ?? []).map((value) => normalizeText(value)).filter((value): value is string => Boolean(value)))
  );
  const races = Array.from(
    new Set((filters.races ?? []).map((value) => normalizeText(value)).filter((value): value is string => Boolean(value)))
  );
  const slots = Array.from(
    new Set((filters.slots ?? []).map((value) => normalizeText(value)).filter((value): value is string => Boolean(value)))
  );

  return {
    q: normalizeText(filters.q),
    classNames,
    races,
    slots,
    type: normalizeText(filters.type),
    source: normalizeText(filters.source),
    tradeable: typeof filters.tradeable === "boolean" ? filters.tradeable : undefined,
    minLevel: normalizeNumber(filters.minLevel),
    maxLevel: normalizeNumber(filters.maxLevel),
    minAc: normalizeNumber(filters.minAc),
    minHp: normalizeNumber(filters.minHp),
    minMana: normalizeNumber(filters.minMana),
    minDamage: normalizeNumber(filters.minDamage),
    maxDelay: normalizeNumber(filters.maxDelay),
    minStr: normalizeNumber(filters.minStr),
    minSta: normalizeNumber(filters.minSta),
    minAgi: normalizeNumber(filters.minAgi),
    minDex: normalizeNumber(filters.minDex),
    minInt: normalizeNumber(filters.minInt),
    minWis: normalizeNumber(filters.minWis),
    minCha: normalizeNumber(filters.minCha),
    minMr: normalizeNumber(filters.minMr),
    minFr: normalizeNumber(filters.minFr),
    minCr: normalizeNumber(filters.minCr),
    minDr: normalizeNumber(filters.minDr),
    minPr: normalizeNumber(filters.minPr),
    minCorruption: normalizeNumber(filters.minCorruption),
    minAttack: normalizeNumber(filters.minAttack),
    minHaste: normalizeNumber(filters.minHaste),
    minAccuracy: normalizeNumber(filters.minAccuracy),
    minSpellDamage: normalizeNumber(filters.minSpellDamage),
    minHealAmount: normalizeNumber(filters.minHealAmount)
  };
}

function listCacheKey(scope: string, filters: object) {
  const entries = Object.entries(filters)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => [key, typeof value === "string" ? value.trim().toLowerCase() : value] as const)
    .sort(([left], [right]) => left.localeCompare(right));
  return `${scope}:${JSON.stringify(entries)}`;
}

function createItemSearchCacheKey(filters: ItemFilters) {
  return `items:${JSON.stringify({
    q: filters.q ?? "",
    classNames: filters.classNames ?? [],
    races: filters.races ?? [],
    slots: filters.slots ?? [],
    type: filters.type ?? "",
    source: filters.source ?? "",
    tradeable: typeof filters.tradeable === "boolean" ? String(filters.tradeable) : "",
    minLevel: filters.minLevel ?? "",
    maxLevel: filters.maxLevel ?? "",
    minAc: filters.minAc ?? "",
    minHp: filters.minHp ?? "",
    minMana: filters.minMana ?? "",
    minDamage: filters.minDamage ?? "",
    maxDelay: filters.maxDelay ?? "",
    minStr: filters.minStr ?? "", minSta: filters.minSta ?? "", minAgi: filters.minAgi ?? "", minDex: filters.minDex ?? "",
    minInt: filters.minInt ?? "", minWis: filters.minWis ?? "", minCha: filters.minCha ?? "",
    minMr: filters.minMr ?? "", minFr: filters.minFr ?? "", minCr: filters.minCr ?? "", minDr: filters.minDr ?? "", minPr: filters.minPr ?? "", minCorruption: filters.minCorruption ?? "",
    minAttack: filters.minAttack ?? "", minHaste: filters.minHaste ?? "", minAccuracy: filters.minAccuracy ?? "", minSpellDamage: filters.minSpellDamage ?? "", minHealAmount: filters.minHealAmount ?? ""
  })}`;
}

function classMaskForFilter(classNamesFilter: string[] = []) {
  const masks = classNamesFilter
    .map((className) => {
      const index = classNames.findIndex((entry) => entry.toLowerCase() === className.toLowerCase());
      return index >= 0 ? 1 << index : 0;
    })
    .filter((mask) => mask > 0);

  return masks.length > 0 ? masks.reduce((sum, mask) => sum | mask, 0) : null;
}

function raceMaskForFilter(racesFilter: string[] = []) {
  const flags = playableItemRaceFlags
    .filter(([, label]) => racesFilter.some((race) => label.toLowerCase() === race.toLowerCase()))
    .map(([flag]) => flag);
  return flags.length > 0 ? flags.reduce((sum, flag) => sum | flag, 0) : null;
}

function slotMaskForFilter(slotsFilter: string[] = []) {
  const flags = slotFlags
    .filter(([, label]) => slotsFilter.some((slot) => label.toLowerCase() === slot.toLowerCase()))
    .map(([flag]) => flag);
  return flags.length > 0 ? flags.reduce((sum, flag) => sum | flag, 0) : null;
}

function typeClauseForFilter(type?: string) {
  if (!type) return null;

  switch (type.trim().toLowerCase()) {
    case "weapon":
      return sql`itemclass = 0 and damage > 0`;
    case "container": {
      const typeId = itemTypeIdFromName("Container");
      return typeId !== undefined ? sql`(itemclass = 1 or itemtype = ${typeId})` : sql`itemclass = 1`;
    }
    case "book": {
      const bookId = itemTypeIdFromName("Book");
      const spellBookId = itemTypeIdFromName("Book with Spell Effect");
      if (bookId !== undefined && spellBookId !== undefined) {
        return sql`(itemclass = 2 or itemtype in (${bookId}, ${spellBookId}))`;
      }
      return sql`itemclass = 2`;
    }
    case "throwing":
      return sql`itemclass = 0 and itemtype in (7, 19)`;
    case "bard instrument":
      return sql`itemclass = 0 and itemtype in (23, 24, 25, 26, 50, 51)`;
    case "food & drink":
      return sql`itemclass = 0 and itemtype in (14, 15, 38)`;
    case "fishing":
      return sql`itemclass = 0 and itemtype in (36, 37)`;
    case "key":
      return sql`itemclass = 0 and itemtype in (33, 39, 41)`;
    case "currency":
      return sql`itemclass = 0 and itemtype = 63`;
    default:
      break;
  }

  const typeId = itemTypeIdFromName(type);
  return typeId !== undefined ? sql`itemclass = 0 and itemtype = ${typeId}` : null;
}

function itemTypeMatchesFilter(itemType: string, filterType?: string) {
  if (!filterType) return true;

  if (filterType.trim().toLowerCase() === "weapon") {
    return ["1H Slashing", "2H Slashing", "Piercing", "1H Blunt", "2H Blunt", "Archery", "Crossbow", "Throwing v1", "Throwing v2", "2H Piercing", "Hand to Hand"].includes(itemType);
  }

  const groupedTypes: Record<string, string[]> = {
    throwing: ["Throwing v1", "Throwing v2"],
    "bard instrument": ["Wind Instrument", "Stringed Instrument", "Brass Instrument", "Percussion Instrument", "Singing Instrument", "All Instruments"],
    "food & drink": ["Food", "Drink", "Alcohol"],
    fishing: ["Fishing Pole", "Fishing Bait"],
    key: ["Key v1", "Key v2", "Metal Key"],
    currency: ["Alternate Currency"]
  };
  const grouped = groupedTypes[filterType.trim().toLowerCase()];
  if (grouped) return grouped.includes(itemType);

  const canonical = canonicalizeItemTypeName(filterType);
  return canonical ? itemType === canonical : includesFolded(itemType, filterType);
}

function itemMatchesFilters(item: ItemSummary, filters: ItemFilters) {
  const exactQueryId = parseExactNumericQueryId(filters.q);

  if (!includesFolded(item.name, filters.q) && (exactQueryId === undefined || item.id !== exactQueryId)) return false;
  if (
    filters.classNames?.length &&
    !item.classes.includes("All") &&
    !filters.classNames.some((className) => item.classes.some((klass) => includesFolded(klass, className)))
  ) {
    return false;
  }
  if (
    filters.races?.length &&
    !(item.races ?? ["All"]).includes("All") &&
    !filters.races.some((race) => (item.races ?? []).some((itemRace) => includesFolded(itemRace, race)))
  ) {
    return false;
  }
  if (filters.slots?.length && !filters.slots.some((slot) => includesFolded(item.slot, slot))) return false;
  if (!itemTypeMatchesFilter(item.type, filters.type)) return false;
  if (!includesFolded(item.zone, filters.source)) return false;
  if (typeof filters.tradeable === "boolean" && item.tradeable !== filters.tradeable) return false;
  const itemLevel = effectiveItemLevel(item.levelRequired);
  if (filters.minLevel && itemLevel < filters.minLevel) return false;
  if (filters.maxLevel && itemLevel > filters.maxLevel) return false;
  if (filters.minAc !== undefined && item.ac < filters.minAc) return false;
  if (filters.minHp !== undefined && item.hp < filters.minHp) return false;
  if (filters.minMana !== undefined && item.mana < filters.minMana) return false;
  if (filters.minDamage !== undefined && item.damage < filters.minDamage) return false;
  if (filters.maxDelay !== undefined && item.delay > filters.maxDelay) return false;
  return true;
}

function decodeClassMask(mask: number | null | undefined) {
  if (!mask || mask <= 0 || mask >= 65535) {
    return ["All"];
  }

  const classes = classNames.filter((_, index) => (mask & (1 << index)) !== 0);
  return classes.length > 0 ? [...classes] : ["All"];
}

function decodePlayableRaceMask(mask: number | null | undefined) {
  if (!mask || mask <= 0 || mask >= 65535) {
    return ["All"];
  }

  const races = playableItemRaceFlags.filter(([flag]) => (mask & flag) !== 0).map(([, label]) => label);
  return races.length > 0 ? races : ["All"];
}

function formatClassMask(mask: number | null | undefined) {
  if (!mask || mask <= 0 || mask >= 65535) {
    return "ALL";
  }

  const classes = classCodes.filter((_, index) => (mask & (1 << index)) !== 0);
  return classes.length > 0 ? classes.join(" ") : "ALL";
}

function formatRaceMask(mask: number | null | undefined) {
  return formatPlayableItemRaceMask(mask);
}

function formatSlotList(mask: number | null | undefined, itemClass: number | null | undefined) {
  if (itemClass && itemClass !== 0) {
    return "Inventory";
  }

  const slots = slotFlags.filter(([flag]) => ((mask ?? 0) & flag) !== 0).map(([, label]) => label);
  const unique = [...new Set(slots)];
  return unique.length > 0 ? unique.join(", ") : "Inventory";
}

function formatSlotMask(mask: number | null | undefined, itemClass: number | null | undefined) {
  if (itemClass && itemClass !== 0) {
    return "Inventory";
  }

  const slots = slotFlags.filter(([flag]) => ((mask ?? 0) & flag) !== 0).map(([, label]) => label);
  const unique = [...new Set(slots)];
  if (unique.length === 0) return "Inventory";
  if (unique.length > 2) return `${unique[0]} / ${unique[1]}`;
  return unique.join(" / ");
}

function formatItemType(itemClass: number | null | undefined, itemType: number | null | undefined, damage?: number | null) {
  if (itemClass === 1) return "Container";
  if (itemClass === 2) return "Book";
  if ((damage ?? 0) > 0 && (itemType ?? -1) < 0) return "Weapon";
  return itemTypeNameFromId(itemType);
}

function formatDetailedItemType(itemType: number | null | undefined) {
  return itemTypeNameFromId(itemType);
}

function formatWeight(weight: number | null | undefined) {
  const normalized = Number(weight ?? 0) / 10;
  return normalized % 1 === 0 ? String(normalized.toFixed(0)) : String(normalized);
}

function formatSize(size: number | null | undefined) {
  return sizeNames[size ?? 2] ?? "MEDIUM";
}

function formatSkill(itemType: number | null | undefined, damage: number | null | undefined, itemClass: number | null | undefined) {
  if (itemClass && itemClass !== 0) {
    return "Container";
  }

  if ((damage ?? 0) <= 0) {
    return formatItemType(itemClass, itemType, damage);
  }

  return skillNames[itemType ?? -1] ?? formatItemType(itemClass, itemType, damage);
}

function formatItemTypeLabel(
  itemType: number | null | undefined,
  damage: number | null | undefined,
  itemClass: number | null | undefined,
  light: number | null | undefined
) {
  if ((damage ?? 0) > 0) {
    return formatItemType(itemClass, itemType, damage);
  }

  if ((light ?? 0) > 0) {
    return lightNames[Number(light)] ?? "Light";
  }

  return formatItemType(itemClass, itemType, damage);
}

function calculateDamageBonus(itemType: number | null | undefined, damage: number | null | undefined, delay: number | null | undefined) {
  if ((damage ?? 0) <= 0) {
    return 0;
  }

  if ([0, 2, 3, 42].includes(itemType ?? -1)) {
    return 13;
  }

  if ([1, 4, 35].includes(itemType ?? -1)) {
    return twoHandDamageBonuses[Number(delay ?? 0)] ?? 0;
  }

  return 0;
}

function formatCoinValue(price: number | null | undefined) {
  const totalCopper = Math.max(0, Number(price ?? 0));
  return {
    pp: Math.floor(totalCopper / 1000),
    gp: Math.floor((totalCopper % 1000) / 100),
    sp: Math.floor((totalCopper % 100) / 10),
    cp: totalCopper % 10
  };
}

function formatRace(race: number | null | undefined) {
  return raceNames[race ?? -1] ?? `Race ${race ?? "?"}`;
}

function formatNpcClass(klass: number | null | undefined) {
  return npcClassNames[klass ?? -1] ?? `Class ${klass ?? "?"}`;
}

function formatSpellSkill(skill: number | null | undefined) {
  const normalized = Number(skill ?? 0);
  return eqEmuSkillTypeNames[normalized] ?? spellSkillSpecialNames[normalized] ?? `Skill ${normalized}`;
}

function formatSpellClassMask(mask: number | null | undefined) {
  const normalized = Math.abs(Number(mask ?? 0));
  if (!Number.isFinite(normalized) || normalized <= 0) {
    return undefined;
  }

  const matched = classNames.filter((_, index) => (normalized & (1 << index)) !== 0);
  return matched.length > 0 ? matched.join(", ") : `Class ${normalized}`;
}

function formatEffectSkillName(skill: number | null | undefined) {
  const normalized = Number(skill ?? 0);
  if (!Number.isFinite(normalized)) {
    return undefined;
  }

  if (normalized === -1) {
    return "All Skills";
  }

  return eqEmuSkillTypeNames[normalized] ?? skillNames[normalized - 1] ?? skillNames[normalized] ?? `Skill ${normalized}`;
}

const statCapNames: Record<number, string> = {
  0: "STR",
  1: "STA",
  2: "AGI",
  3: "DEX",
  4: "WIS",
  5: "INT",
  6: "CHA",
  7: "Magic Resist",
  8: "Cold Resist",
  9: "Fire Resist",
  10: "Poison Resist",
  11: "Disease Resist",
  12: "Corruption Resist"
};

function formatStatCapName(stat: number | null | undefined) {
  const normalized = Number(stat ?? 0);
  return statCapNames[normalized] ?? `Stat ${normalized}`;
}

function formatResist(resist: number | null | undefined) {
  return resistNames[resist ?? -1] ?? `Resist ${resist ?? 0}`;
}

function formatTarget(target: number | null | undefined) {
  return targetNames[target ?? -1] ?? `Target ${target ?? 0}`;
}

function formatTradeskill(tradeskill: number | null | undefined) {
  return recipeTradeskillNames[tradeskill ?? -1] ?? `Tradeskill ${tradeskill ?? 0}`;
}

function resolveRecipeTradeskillIds(tradeskill?: string) {
  if (!tradeskill) return [];

  return Object.entries(recipeTradeskillNames)
    .filter(([, name]) => includesFolded(name, tradeskill))
    .map(([id]) => Number(id));
}

function classIdFromName(className?: string) {
  if (!className) return 0;
  const index = classNames.findIndex((entry) => entry.toLowerCase() === className.toLowerCase());
  return index >= 0 ? index + 1 : 0;
}

function formatLevelRange(minLevel: number | null | undefined, maxLevel: number | null | undefined) {
  const min = Number(minLevel ?? 0);
  const max = Number(maxLevel ?? 0);
  const hasMin = min > 0;
  const hasFiniteMax = max > 0 && max < 255;

  if (hasMin && hasFiniteMax && min !== max) return `${min} - ${max}`;
  if (hasMin && hasFiniteMax) return String(min);
  if (hasMin) return `${min}+`;
  if (hasFiniteMax) return `Up to ${max}`;
  return "All levels";
}

/**
 * Accepts raw (`#a_swordfish`) or formatted names. Generic creatures are written
 * in lower case ("giant rat", "the restless dead") or led by an article, whatever
 * the capitalisation; proper names start with a capital ("The Avatar of War").
 */
export function isNamedNpcName(name: string) {
  const formatted = formatNpcName(name);
  if (!formatted || /^an?\s/i.test(formatted)) return false;

  const firstLetter = formatted.match(/\p{L}/u)?.[0];
  return Boolean(firstLetter && firstLetter === firstLetter.toUpperCase());
}

function formatNpcClassification(name: string) {
  if (name.startsWith("###")) return "Boss";
  if (name.startsWith("##")) return "Mini-Boss";
  if (name.startsWith("#")) return "Named";
  if (name.startsWith("~")) return "Quest NPC";
  if (name.startsWith("!")) return "Hidden";
  if (name.startsWith("_")) return "Event Spawned";
  return "Normal";
}

function formatNpcName(name: string) {
  return name
    .replace(/[#!~]/g, "")
    .replace(/_/g, " ")
    .replace(/\d+/g, "")
    .trim();
}

function resolveZoneCraftingService(
  type: number | null | undefined,
  displayName: string | null | undefined,
  objectName: string | null | undefined
): ZoneCraftingServiceDefinition | undefined {
  const haystack = `${displayName ?? ""} ${objectName ?? ""}`.toLowerCase();

  if (haystack.includes("poison")) return { slug: "poisoncrafting", label: "Poisoncrafting" };
  if (haystack.includes("alchemy")) return { slug: "alchemy", label: "Alchemy" };
  if (haystack.includes("tinkering") || haystack.includes("tool box")) return { slug: "tinkering", label: "Tinkering" };
  if (haystack.includes("research")) return { slug: "research", label: "Research" };
  if (haystack.includes("jewelry")) return { slug: "jewelcraft", label: "Jewelcraft" };
  if (haystack.includes("fletching")) return { slug: "fletching", label: "Fletching" };
  if (haystack.includes("fly making")) return { slug: "fly-making", label: "Fly Making" };
  if (haystack.includes("forge")) return { slug: "blacksmithing", label: "Blacksmithing / Forge" };
  if (haystack.includes("loom") || haystack.includes("tailor")) return { slug: "tailoring", label: "Tailoring / Loom" };
  if (haystack.includes("oven") || haystack.includes("baking")) return { slug: "baking", label: "Baking / Oven" };
  if (haystack.includes("brew")) return { slug: "brewing", label: "Brewing" };
  if (haystack.includes("pottery wheel")) return { slug: "pottery-wheel", label: "Pottery Wheel" };
  if (haystack.includes("kiln")) return { slug: "pottery-kiln", label: "Pottery Kiln" };
  if (haystack.includes("mortar") || haystack.includes("experiment")) return { slug: "experiment", label: "Experiment Combine" };

  return type !== null && type !== undefined ? zoneCraftingServicesByType[type] : undefined;
}

function resolveRecipeStationRequirementFromContainerName(name: string): RecipeStationRequirement | undefined {
  const lower = name.trim().toLowerCase();

  if (!lower) return undefined;
  if (lower.includes("forge")) return { slug: "blacksmithing", label: "Blacksmithing / Forge" };
  if (lower.includes("sewing") || lower.includes("loom")) return { slug: "tailoring", label: "Tailoring / Loom" };
  if (lower.includes("spit") || lower.includes("oven") || lower.includes("mixing bowl")) return { slug: "baking", label: "Baking / Oven" };
  if (lower.includes("brew") || lower.includes("barrel")) return { slug: "brewing", label: "Brewing" };
  if (lower.includes("fletching")) return { slug: "fletching", label: "Fletching" };
  if (lower.includes("jeweler") || lower.includes("jeweller") || lower.includes("jewelry")) return { slug: "jewelcraft", label: "Jewelcraft" };
  if (lower.includes("pottery wheel")) return { slug: "pottery-wheel", label: "Pottery Wheel" };
  if (lower.includes("kiln")) return { slug: "pottery-kiln", label: "Pottery Kiln" };
  if (lower.includes("medicine bag")) return { slug: "alchemy", label: "Alchemy" };
  if (lower.includes("toolbox") || lower.includes("tool box")) return { slug: "tinkering", label: "Tinkering" };
  if (lower.includes("mortar") || lower.includes("pestle") || lower.includes("component mortar")) {
    return { slug: "poisoncrafting", label: "Poisoncrafting" };
  }

  return undefined;
}

function resolveRecipeStationRequirements(
  tradeskill: number | null | undefined,
  containers: Array<{ name: string }>
): RecipeStationRequirement[] {
  const requirements = new Map<string, RecipeStationRequirement>();

  for (const container of containers) {
    const resolved = resolveRecipeStationRequirementFromContainerName(container.name);
    if (resolved) {
      requirements.set(resolved.slug, resolved);
    }
  }

  if (requirements.size === 0) {
    const fallback = tradeskill !== null && tradeskill !== undefined ? recipeStationFallbackByTradeskill[tradeskill] : undefined;
    if (fallback) {
      requirements.set(fallback.slug, fallback);
    }
  }

  return [...requirements.values()];
}

function spellClassesFromRow(row: Record<string, unknown>) {
  return classNames
    .map((klass, index) => ({ klass, level: Number(row[`classes${index + 1}`] ?? 255) }))
    .filter((entry) => entry.level > 0 && entry.level < 255);
}

function discoveredItemClause(columnRef: string) {
  return sql`exists (
    select 1
    from discovered_items di
    where di.item_id = ${sql.ref(columnRef)}
  )`;
}

function requireDatabaseConnection() {
  if (!databaseEnabled || !db) {
    throw new Error("Database connection is required. Mock data fallback has been disabled.");
  }
}

function includesFolded(value: string, query?: string) {
  if (!query) return true;
  return foldApostrophes(value).toLowerCase().includes(foldApostrophes(query).toLowerCase());
}

function numberFromLevelRange(level: string) {
  const digits = level.match(/\d+/g);
  return digits ? Number(digits[0]) : 0;
}

function buildZoneLevelBandDefinitions(maximumLevel = zoneLevelBandMaximum) {
  const totalBands = Math.ceil(maximumLevel / zoneLevelBandSize);
  return Array.from({ length: totalBands }, (_, index) => {
    const minLevel = index * zoneLevelBandSize + 1;
    const maxLevel = Math.min((index + 1) * zoneLevelBandSize, maximumLevel);
    return {
      index,
      minLevel,
      maxLevel,
      label: `${minLevel} - ${maxLevel}`
    };
  });
}

function roundToZoneLevelBand(level: number, maximumLevel = zoneLevelBandMaximum) {
  const safeLevel = Math.max(1, Math.min(maximumLevel, Math.round(level)));
  const bandIndex = Math.floor((safeLevel - 1) / zoneLevelBandSize);
  const minLevel = bandIndex * zoneLevelBandSize + 1;
  const maxLevel = Math.min((bandIndex + 1) * zoneLevelBandSize, maximumLevel);
  return `${minLevel} - ${maxLevel}`;
}

function createZoneLevelBands(
  bucketCounts: Map<number, number>,
  maximumLevel = zoneLevelBandMaximum
): ZoneLevelBand[] {
  return buildZoneLevelBandDefinitions(maximumLevel).map((band) => {
    const npcCount = bucketCounts.get(band.index) ?? 0;
    return {
      label: band.label,
      minLevel: band.minLevel,
      maxLevel: band.maxLevel,
      npcCount,
      isSignificant: npcCount >= zoneLevelBandSignificanceFloor
    };
  });
}

function calculateSuggestedZoneLevel(bands: ZoneLevelBand[]) {
  const significantBands = bands.filter((band) => band.isSignificant);

  if (significantBands.length === 0) {
    const fallbackBand = bands.find((band) => band.npcCount > 0);
    return fallbackBand ? fallbackBand.label : "Unknown";
  }

  const totalWeight = significantBands.reduce((sum, band) => sum + band.npcCount, 0);
  const weightedMidpoint = significantBands.reduce(
    (sum, band) => sum + ((band.minLevel + band.maxLevel) / 2) * band.npcCount,
    0
  );

  return roundToZoneLevelBand(weightedMidpoint / Math.max(totalWeight, 1));
}

function sortValueForZoneLevelBands(bands: ZoneLevelBand[]) {
  const significantBands = bands.filter((band) => band.isSignificant);
  const sortableBands = significantBands.length > 0 ? significantBands : bands.filter((band) => band.npcCount > 0);

  if (sortableBands.length === 0) {
    return Number.POSITIVE_INFINITY;
  }

  const totalWeight = sortableBands.reduce((sum, band) => sum + band.npcCount, 0);
  return sortableBands.reduce((sum, band) => sum + band.maxLevel * band.npcCount, 0) / Math.max(totalWeight, 1);
}

function formatSeconds(seconds: number) {
  if (seconds <= 0) {
    return "Instant";
  }

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds - hours * 3600) / 60);
  const remainingSeconds = seconds - hours * 3600 - minutes * 60;

  const parts: string[] = [];
  if (hours > 0) parts.push(hours === 1 ? "1 hour" : `${hours} hours`);
  if (minutes > 0) parts.push(`${minutes} min`);
  if (remainingSeconds > 0) parts.push(`${remainingSeconds} sec`);

  return parts.join(" ");
}

function formatMilliseconds(value: number | null | undefined) {
  const milliseconds = Number(value ?? 0);
  const seconds = milliseconds / 1000;
  if (seconds <= 0) {
    return "0 sec";
  }

  if (milliseconds < 100) {
    return `${milliseconds} ms`;
  }

  return Number.isInteger(seconds) ? `${seconds} sec` : `${seconds.toFixed(1)} sec`;
}

function formatCompactNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, "");
}

function calculateBuffDuration(level: number, formula: number, duration: number) {
  let calculatedDuration: number;

  switch (formula) {
    case 0:
      return 0;
    case 1:
      calculatedDuration = level > 3 ? Math.floor(level / 2) : 1;
      break;
    case 2:
      calculatedDuration = level > 3 ? Math.floor(level / 2) + 5 : 6;
      break;
    case 3:
      calculatedDuration = level * 30;
      break;
    case 4:
      calculatedDuration = 50;
      break;
    case 5:
      calculatedDuration = 2;
      break;
    case 6:
      calculatedDuration = Math.floor(level / 2) + 2;
      break;
    case 7:
      calculatedDuration = level;
      break;
    case 8:
      calculatedDuration = level + 10;
      break;
    case 9:
      calculatedDuration = level * 2 + 10;
      break;
    case 10:
      calculatedDuration = level * 3 + 10;
      break;
    case 11:
      calculatedDuration = 30 * (level + 3);
      break;
    case 12:
      calculatedDuration = level > 7 ? Math.floor(level / 4) : 1;
      break;
    case 13:
      calculatedDuration = 4 * level + 10;
      break;
    case 14:
      calculatedDuration = 5 * (level + 2);
      break;
    case 15:
      calculatedDuration = 10 * (level + 10);
      break;
    case 50:
      return -1;
    case 51:
      return -4;
    default:
      if (formula < 200) {
        return 0;
      }
      calculatedDuration = formula;
      break;
  }

  return duration > 0 && duration < calculatedDuration ? duration : calculatedDuration;
}

function formatSpellDuration(row: Record<string, unknown>, minimumLevel: number) {
  const duration = calculateBuffDuration(
    minimumLevel,
    Number(row.buffdurationformula ?? 0),
    Number(row.buffduration ?? 0)
  );

  if (duration === 0) {
    return "Instant";
  }

  if (duration === -1) {
    return "Permanent";
  }

  if (duration === -4) {
    return "Permanent (while in aura range)";
  }

  return `${formatSeconds(duration * 6)} (${duration} ticks)`;
}

function formatNumericEffectLabel(label: string, value: number, effectId?: number) {
  if (value === 0) {
    return label;
  }

  const nextLabel = resolveSpellEffectDirection(label, value, effectId);

  return `${nextLabel} by ${Math.abs(value)}`;
}

function formatNumericEffectLevelRangeLabel(
  label: string,
  minimumValue: number,
  maximumValue: number,
  effectId?: number
) {
  if (minimumValue === maximumValue) {
    return formatNumericEffectLabel(label, maximumValue, effectId);
  }

  const nextLabel = resolveSpellEffectDirection(label, maximumValue, effectId);

  return `${nextLabel} by ${Math.abs(minimumValue)} (lvl 1) to ${Math.abs(maximumValue)} (lvl 60)`;
}

function formatInverseSignedEffectLevelRangeLabel(noun: string, minimumValue: number, maximumValue: number) {
  const minimumDirection = minimumValue < 0 ? "Increase" : "Reduce";
  const maximumDirection = maximumValue < 0 ? "Increase" : "Reduce";

  if (minimumValue === maximumValue) {
    return `${maximumDirection} ${noun} by ${Math.abs(maximumValue)}`;
  }

  if (minimumDirection === maximumDirection) {
    return `${maximumDirection} ${noun} by ${Math.abs(minimumValue)} (lvl 1) to ${Math.abs(maximumValue)} (lvl 60)`;
  }

  return `${minimumDirection} ${noun} by ${Math.abs(minimumValue)} (lvl 1), then ${maximumDirection} ${noun} by ${Math.abs(maximumValue)} (lvl 60)`;
}

function formatPercentEffectLevelRangeLabel(
  label: string,
  minimumValue: number,
  maximumValue: number,
  effectId?: number
) {
  const nextLabel = resolveSpellEffectDirection(label, maximumValue, effectId);

  if (minimumValue === maximumValue) {
    return `${nextLabel} by ${Math.abs(maximumValue)}%`;
  }

  return `${nextLabel} by ${Math.abs(minimumValue)}% (lvl 1) to ${Math.abs(maximumValue)}% (lvl 60)`;
}

function formatLegacyPercentDeltaEffect(label: string, storedValue: number, effectId: number) {
  const nextLabel = resolveSpellEffectDirection(label, storedValue, effectId);
  const amount = Math.abs(storedValue - 100);

  return amount > 0 ? `${nextLabel} by ${amount}%` : nextLabel;
}

function formatLegacyPercentDeltaEffectLevelRange(
  label: string,
  minimumStoredValue: number,
  maximumStoredValue: number,
  effectId: number
) {
  if (minimumStoredValue === maximumStoredValue) {
    return formatLegacyPercentDeltaEffect(label, maximumStoredValue, effectId);
  }

  const nextLabel = resolveSpellEffectDirection(label, maximumStoredValue, effectId);
  const minimumAmount = Math.abs(minimumStoredValue - 100);
  const maximumAmount = Math.abs(maximumStoredValue - 100);

  return `${nextLabel} by ${minimumAmount}% (lvl 1) to ${maximumAmount}% (lvl 60)`;
}

function normalizeStoredPercentModifier(value: number) {
  const normalized = Math.abs(value);
  return normalized >= 1000 && normalized % 100 === 0 ? normalized / 100 : normalized;
}

type SpellEffectReferenceMaps = {
  spellNames: Map<number, string>;
  itemNames: Map<number, string>;
  spellGroupNames: Map<number, string>;
};

type PercentEffectMetadata = {
  invert?: boolean;
  name: string;
};

const percentEffectMetadataById: Record<number, PercentEffectMetadata> = {
  124: { name: "Spell Damage" },
  125: { name: "Spell Healing" },
  126: { invert: true, name: "Spell Resist Rate" },
  127: { name: "Spell Haste" },
  128: { name: "Spell Duration" },
  129: { name: "Spell Range" },
  130: { name: "Spell and Bash Hate" },
  131: { invert: true, name: "Chance of Using Reagent" },
  132: { invert: true, name: "Spell Mana Cost" },
  133: { name: "Spell Stun Duration" },
  296: { name: "Incoming Spell Damage" },
  393: { name: "Healing Received" },
  395: { name: "Healing Received" },
  461: { name: "Spell Damage" },
  483: { name: "Spell Damage Taken" },
  500: { name: "Spell Haste" },
  507: { name: "Spell Power" }
};

const labelOnlySpellEffectIds = new Set([
  14, 18, 20, 34, 40, 41, 43, 52, 53, 54, 56, 61, 65, 66, 67, 68, 73, 75, 76, 77, 82, 90, 93, 94,
  95, 96, 99, 102, 103, 105, 115, 117, 123, 146, 164, 165, 191, 202, 203, 207, 307, 308, 312, 338,
  332, 342, 351, 354, 355, 359, 366, 376, 381, 388, 425, 436, 437, 438
]);

const simplePercentSpellEffectIds = new Set([
  63, 74, 114, 118, 119, 155, 170, 171, 172, 173, 174, 175, 176, 177, 178, 180, 181, 188, 195,
  196, 200, 213, 221, 222, 224, 233, 243, 244, 246, 250, 258, 270, 271, 273, 275, 279, 280, 292, 298,
  320, 331, 335, 337, 343, 357, 364, 375, 399
]);

const spellEffectDisplayMinimumLevel = 1;
const spellEffectDisplayMaximumLevel = 60;

function isPlaceholderSpellEffect(effectId: number, base: number, formula: number) {
  return effectId === 10 && base === 0 && formula === 100;
}

function formatPercentRangeEffect(effectId: number, base: number, limit: number) {
  const metadata = percentEffectMetadataById[effectId];
  if (!metadata) {
    return undefined;
  }

  const normalizeValue = (value: number) => (metadata.invert ? -value : value);

  if (limit === 0) {
    const value = normalizeValue(base);
    const direction = value < 0 ? "Decrease" : "Increase";
    return `${direction} ${metadata.name} by ${Math.abs(value)}%`;
  }

  let minimum = normalizeValue(base);
  let maximum = normalizeValue(limit);

  if ((minimum < 0 && minimum < maximum) || (minimum > 0 && minimum > maximum)) {
    [minimum, maximum] = [maximum, minimum];
  }

  const direction = maximum < 0 ? "Decrease" : "Increase";

  if (minimum === maximum || maximum === 0) {
    return `${direction} ${metadata.name} by ${Math.abs(minimum)}%`;
  }

  return `${direction} ${metadata.name} by ${Math.abs(minimum)}% to ${Math.abs(maximum)}%`;
}

function calculateSpellEffectValue(formula: number, base: number, max: number, tick: number, level: number) {
  if (formula === 0) {
    return base;
  }

  if (formula === 100) {
    if (max > 0 && base > max) {
      return max;
    }
    return base;
  }

  let change = 0;

  switch (formula) {
    case 60:
    case 70:
      return Math.trunc(base / 100);
    case 101:
      change = level / 2;
      break;
    case 102:
      change = level;
      break;
    case 103:
      change = level * 2;
      break;
    case 104:
      change = level * 3;
      break;
    case 105:
      change = level * 4;
      break;
    case 106:
      change = level * 5;
      break;
    case 107:
      change = -tick;
      break;
    case 108:
      change = -2 * tick;
      break;
    case 109:
      change = level / 4;
      break;
    case 110:
      change = level / 6;
      break;
    case 111:
      if (level > 16) change = (level - 16) * 6;
      break;
    case 112:
      if (level > 24) change = (level - 24) * 8;
      break;
    case 113:
      if (level > 34) change = (level - 34) * 10;
      break;
    case 114:
      if (level > 44) change = (level - 44) * 15;
      break;
    case 115:
      if (level > 15) change = (level - 15) * 7;
      break;
    case 116:
      if (level > 24) change = (level - 24) * 10;
      break;
    case 117:
      if (level > 34) change = (level - 34) * 13;
      break;
    case 118:
      if (level > 44) change = (level - 44) * 20;
      break;
    case 119:
      change = level / 8;
      break;
    case 120:
      change = -5 * tick;
      break;
    case 121:
      change = level / 3;
      break;
    case 122:
      change = -12 * tick;
      break;
    case 123:
      change = (Math.abs(max) - Math.abs(base)) / 2;
      break;
    case 124:
      if (level > 50) change = level - 50;
      break;
    case 125:
      if (level > 50) change = (level - 50) * 2;
      break;
    case 126:
      if (level > 50) change = (level - 50) * 3;
      break;
    case 127:
      if (level > 50) change = (level - 50) * 4;
      break;
    case 128:
      if (level > 50) change = (level - 50) * 5;
      break;
    case 129:
      if (level > 50) change = (level - 50) * 10;
      break;
    case 130:
      if (level > 50) change = (level - 50) * 15;
      break;
    case 131:
      if (level > 50) change = (level - 50) * 20;
      break;
    case 132:
      if (level > 50) change = (level - 50) * 25;
      break;
    case 139:
      if (level > 30) change = (level - 30) / 2;
      break;
    case 140:
      if (level > 30) change = level - 30;
      break;
    case 141:
      if (level > 30) change = (3 * (level - 30)) / 2;
      break;
    case 142:
      if (level > 30) change = 2 * level - 60;
      break;
    case 143:
      change = (3 * level) / 4;
      break;
    case 144:
      change = level * 10 + (level - 40) * 20;
      break;
    case 201:
    case 203:
      return max;
    case 3000:
      return base;
    default:
      if (formula > 0 && formula < 100) {
        change = level * formula;
      }

      if (formula > 1000 && formula < 1999) {
        change = tick * (formula - 1000) * -1;
      }

      if (formula >= 2000 && formula <= 2650) {
        const value = Math.abs(base) * (level * (formula - 2000) + 1);
        return base < 0 ? -value : value;
      }

      if (formula >= 4000 && formula < 5000) {
        change = -tick * (formula - 4000);
      }
      break;
  }

  let value = Math.abs(base) + change;

  if (max !== 0 && value > Math.abs(max)) {
    value = Math.abs(max);
  }

  if (base < 0) {
    value = -value;
  }

  return Math.trunc(value);
}

function spellEffectValueRange(row: Record<string, unknown>, slot: number) {
  const base = Number(row[`effect_base_value${slot}`] ?? 0);
  const max = Number(row[`max${slot}`] ?? 0);
  const formula = Number(row[`formula${slot}`] ?? 100);
  const minimumValue = calculateSpellEffectValue(formula, base, max, 1, spellEffectDisplayMinimumLevel);
  const maximumValue = calculateSpellEffectValue(formula, base, max, 1, spellEffectDisplayMaximumLevel);

  return {
    maximumValue,
    minimumValue
  };
}

function spellEffectTickProgression(row: Record<string, unknown>, slot: number) {
  const formula = Number(row[`formula${slot}`] ?? 100);
  if (![107, 108, 120, 122].includes(formula) && !(formula > 1000 && formula < 1999)) {
    return undefined;
  }

  const classes = spellClassesFromRow(row);
  const castingLevel = classes.length > 0 ? Math.min(...classes.map((entry) => entry.level)) : 70;
  const tickCount = calculateBuffDuration(
    castingLevel,
    Number(row.buffdurationformula ?? 0),
    Number(row.buffduration ?? 0)
  );
  if (tickCount <= 1) {
    return undefined;
  }

  const base = Number(row[`effect_base_value${slot}`] ?? 0);
  const max = Number(row[`max${slot}`] ?? 0);
  return {
    finalValue: calculateSpellEffectValue(formula, base, max, tickCount, castingLevel),
    initialValue: calculateSpellEffectValue(formula, base, max, 1, castingLevel)
  };
}

function formatNumericTickProgression(label: string, initialValue: number, finalValue: number, effectId: number) {
  const initialLabel = resolveSpellEffectDirection(label, initialValue, effectId);
  const finalLabel = resolveSpellEffectDirection(label, finalValue, effectId);

  if (finalValue === 0) {
    return `${initialLabel} by ${Math.abs(initialValue)} on first tick, fading to 0 on final tick`;
  }

  if (initialValue === 0) {
    return `No effect on first tick, then ${finalLabel} by ${Math.abs(finalValue)} on final tick`;
  }

  if (initialLabel === finalLabel) {
    return `${initialLabel} by ${Math.abs(initialValue)} on first tick to ${Math.abs(finalValue)} on final tick`;
  }

  return `${initialLabel} by ${Math.abs(initialValue)} on first tick, then ${finalLabel} by ${Math.abs(finalValue)} on final tick`;
}

function formatLegacyPercentTickProgression(label: string, initialValue: number, finalValue: number, effectId: number) {
  const initialLabel = resolveSpellEffectDirection(label, initialValue, effectId);
  const finalLabel = resolveSpellEffectDirection(label, finalValue, effectId);
  const initialAmount = Math.abs(initialValue - 100);
  const finalAmount = Math.abs(finalValue - 100);

  if (finalAmount === 0) {
    return `${initialLabel} by ${initialAmount}% on first tick, fading to 0% on final tick`;
  }

  if (initialAmount === 0) {
    return `No modifier on first tick, then ${finalLabel} by ${finalAmount}% on final tick`;
  }

  if (initialLabel === finalLabel) {
    return `${initialLabel} by ${initialAmount}% on first tick to ${finalAmount}% on final tick`;
  }

  return `${initialLabel} by ${initialAmount}% on first tick, then ${finalLabel} by ${finalAmount}% on final tick`;
}

function formatScaledNumericSpellEffectLabel(row: Record<string, unknown>, slot: number, label: string, effectId?: number) {
  const formula = Number(row[`formula${slot}`] ?? 100);
  const base = Number(row[`effect_base_value${slot}`] ?? 0);
  const max = Number(row[`max${slot}`] ?? 0);
  const tickProgression = spellEffectTickProgression(row, slot);
  if (tickProgression && effectId !== undefined) {
    return formatNumericTickProgression(label, tickProgression.initialValue, tickProgression.finalValue, effectId);
  }
  if (formula === 123 && max !== 0) {
    return `${resolveSpellEffectDirection(label, base, effectId)} by ${Math.abs(base)} to ${Math.abs(max)}`;
  }

  const { minimumValue, maximumValue } = spellEffectValueRange(row, slot);

  return formatNumericEffectLevelRangeLabel(label, minimumValue, maximumValue, effectId);
}

function formatScaledPercentSpellEffectLabel(row: Record<string, unknown>, slot: number, label: string, effectId?: number) {
  const formula = Number(row[`formula${slot}`] ?? 100);
  const base = Number(row[`effect_base_value${slot}`] ?? 0);
  const max = Number(row[`max${slot}`] ?? 0);
  if (formula === 137) {
    return `${resolveSpellEffectDirection(label, base, effectId)} by up to ${Math.abs(base)}% as HP decreases`;
  }
  if (formula === 123 && max !== 0) {
    return `${resolveSpellEffectDirection(label, base, effectId)} by ${Math.abs(base)}% to ${Math.abs(max)}%`;
  }

  const { minimumValue, maximumValue } = spellEffectValueRange(row, slot);

  return formatPercentEffectLevelRangeLabel(label, minimumValue, maximumValue, effectId);
}

function formatSimplePercentSpellEffectLabel(row: Record<string, unknown>, slot: number, label: string, effectId: number) {
  const formula = Number(row[`formula${slot}`] ?? 100);
  const base = Number(row[`effect_base_value${slot}`] ?? 0);

  if (formula === 100) {
    return formatPercentEffectLevelRangeLabel(label, base, base, effectId);
  }

  return formatScaledPercentSpellEffectLabel(row, slot, label, effectId);
}

function effectSpellIdFromValues(effectId: number, base: number, limit: number) {
  switch (effectId) {
    case 85:
    case 139:
    case 201:
    case 289:
    case 323:
    case 333:
    case 373:
    case 377:
    case 386:
    case 387:
    case 406:
    case 407:
    case 419:
    case 427:
    case 429:
    case 442:
    case 443:
    case 453:
    case 454:
      return Math.abs(base);
    case 339:
    case 340:
    case 360:
    case 361:
    case 365:
    case 374:
    case 383:
    case 232:
    case 475:
    case 476:
    case 481:
      return Math.abs(limit);
    default:
      return 0;
  }
}

function effectItemIdFromValues(effectId: number, base: number) {
  switch (effectId) {
    case 32:
    case 109:
      return Math.abs(base);
    default:
      return 0;
  }
}

function effectSpellGroupIdFromValues(effectId: number, base: number) {
  switch (effectId) {
    case 385:
      return Math.abs(base);
    default:
      return 0;
  }
}

function formatReferencedSpell(spellId: number, spellNames: Map<number, string>) {
  if (spellId <= 0) {
    return "";
  }

  return spellNames.get(spellId) ?? `Spell ${spellId}`;
}

function formatReferencedItem(itemId: number, itemNames: Map<number, string>) {
  if (itemId <= 0) {
    return "";
  }

  return itemNames.get(itemId) ?? `Item ${itemId}`;
}

function formatReferencedItemLinkLabel(itemId: number, itemNames: Map<number, string>) {
  return formatReferencedItem(itemId, itemNames).replace(/^Summoned:\s*/i, "");
}

function describeSpellEffectLink(
  effectId: number,
  itemId: number,
  references: Partial<SpellEffectReferenceMaps> = {}
): SpellEffect["link"] | undefined {
  if (itemId <= 0) {
    return undefined;
  }

  switch (effectId) {
    case 32:
    case 109:
      return {
        href: `/items/${itemId}`,
        label: formatReferencedItemLinkLabel(itemId, references.itemNames ?? new Map())
      };
    default:
      return undefined;
  }
}

function formatReferencedSpellGroup(spellGroupId: number, spellGroupNames: Map<number, string>) {
  if (spellGroupId <= 0) {
    return "";
  }

  return spellGroupNames.get(spellGroupId) ?? `Spell Group ${spellGroupId}`;
}

function stackingCheckSlot(limit: number, formula: number) {
  const explicitSlot = Math.abs(limit);
  if (explicitSlot > 0) {
    return explicitSlot;
  }

  const derivedSlot = Math.abs(formula) % 100;
  return derivedSlot > 0 ? derivedSlot : undefined;
}

function describeSpellEffectSlot(row: Record<string, unknown>, slot: number, references: Partial<SpellEffectReferenceMaps> = {}) {
  const effectId = Number(row[`effectid${slot}`] ?? 254);
  if (!Number.isFinite(effectId) || effectId < 0 || effectId === 254) {
    return undefined;
  }

  const label = getSpellEffectName(effectId);
  const base = Number(row[`effect_base_value${slot}`] ?? 0);
  const limit = Number(row[`effect_limit_value${slot}`] ?? 0);
  const max = Number(row[`max${slot}`] ?? 0);
  const formula = Number(row[`formula${slot}`] ?? 100);
  if (isPlaceholderSpellEffect(effectId, base, formula)) {
    return undefined;
  }

  const teleportZone = normalizeText(String(row.teleport_zone ?? "")) ?? "";
  const spellId = effectSpellIdFromValues(effectId, base, limit);
  const itemId = effectItemIdFromValues(effectId, base);
  const spellGroupId = effectSpellGroupIdFromValues(effectId, base);
  const referencedSpell = formatReferencedSpell(spellId, references.spellNames ?? new Map());
  const referencedItem = formatReferencedItem(itemId, references.itemNames ?? new Map());
  const referencedSpellGroup = formatReferencedSpellGroup(spellGroupId, references.spellGroupNames ?? new Map());
  const slotSkillName = formatEffectSkillName(limit);
  const spellSkillName = formatEffectSkillName(Number(row.skill ?? 0));
  const percentRangeText = formatPercentRangeEffect(effectId, base, limit);
  const aoeRange = Number(row.aoerange ?? 0);

  if (labelOnlySpellEffectIds.has(effectId)) {
    return label;
  }

  if (simplePercentSpellEffectIds.has(effectId)) {
    return formatSimplePercentSpellEffectLabel(row, slot, label, effectId);
  }

  switch (effectId) {
    case 0:
    case 79:
    case 100: {
      const text = formatScaledNumericSpellEffectLabel(row, slot, label, effectId);
      return limit !== 0 ? `${text} (${formatTarget(Math.abs(limit))} only)` : text;
    }
    case 11:
    case 89: {
      const tickProgression = spellEffectTickProgression(row, slot);
      if (tickProgression) {
        return formatLegacyPercentTickProgression(label, tickProgression.initialValue, tickProgression.finalValue, effectId);
      }
      const { minimumValue, maximumValue } = spellEffectValueRange(row, slot);
      return formatLegacyPercentDeltaEffectLevelRange(label, minimumValue, maximumValue, effectId);
    }
    case 98: {
      const tickProgression = spellEffectTickProgression(row, slot);
      if (tickProgression) {
        return formatLegacyPercentTickProgression(label, tickProgression.initialValue, tickProgression.finalValue, effectId);
      }
      const { minimumValue, maximumValue } = spellEffectValueRange(row, slot);
      return formatLegacyPercentDeltaEffectLevelRange(label, minimumValue, maximumValue, effectId);
    }
    case 12:
    case 13:
    case 28:
    case 29:
    case 314:
    case 315:
      return Math.abs(base) > 0 ? `${label} (Level ${Math.abs(base)})` : label;
    case 21: {
      const minimumDuration = calculateSpellEffectValue(formula, base, 0, 1, spellEffectDisplayMinimumLevel);
      const maximumDuration = calculateSpellEffectValue(formula, base, 0, 1, spellEffectDisplayMaximumLevel);
      const duration = minimumDuration === maximumDuration
        ? formatMilliseconds(Math.abs(maximumDuration))
        : `${formatMilliseconds(Math.abs(minimumDuration))} (lvl 1) to ${formatMilliseconds(Math.abs(maximumDuration))} (lvl 60)`;
      return `Stun for ${duration}${limit > 0 ? ` (PvP: ${formatMilliseconds(Math.abs(limit))})` : ""}${max > 0 ? ` up to level ${Math.abs(max)}` : ""}`;
    }
    case 22:
    case 23:
    case 31:
      return max > 0 ? `${label} up to level ${max}` : label;
    case 25:
      return Math.abs(base) > 0 ? `Bind Affinity (Bind Point ${Math.abs(base)})` : label;
    case 26:
      return `Gate${base > 0 ? ` (${Math.abs(base)}% success chance)` : ""}${limit > 0 ? ` to Bind Point ${Math.abs(limit)}` : ""}`;
    case 24: {
      const { minimumValue, maximumValue } = spellEffectValueRange(row, slot);
      return formatInverseSignedEffectLevelRangeLabel("Endurance Upkeep", minimumValue, maximumValue);
    }
    case 30:
      return formatScaledNumericSpellEffectLabel(row, slot, "Increase Frenzy Radius", effectId);
    case 27:
      return `Cancel Magic${base !== 0 ? ` (Level Modifier ${Math.abs(base)})` : ""}`;
    case 42:
      return `Shadowstep${base !== 0 ? ` (Distance ${Math.abs(base)})` : ""}`;
    case 44:
      return `Delayed Heal / Lycanthropy Marker${base !== 0 ? ` (Value ${Math.abs(base)})` : ""}`;
    case 32:
    case 109:
      return itemId > 0 ? `${label} ${referencedItem}${max > 1 ? ` (Stacks: ${max})` : ""}` : label;
    case 33:
    case 71:
    case 106:
    case 108:
    case 113:
      return teleportZone ? `${label} ${teleportZone}` : label;
    case 58:
      return base !== 0
        ? `${label} ${formatRace(Math.abs(base))}${limit > 0 ? ` (Texture ${Math.abs(limit)})` : ""}${max > 0 ? ` (Helmet ${Math.abs(max)})` : ""}`
        : label;
    case 57:
      return limit === 1 ? "Levitate While Moving" : label;
    case 55:
      return formatScaledNumericSpellEffectLabel(row, slot, "Absorb Melee Damage", effectId);
    case 78:
      return formatScaledNumericSpellEffectLabel(row, slot, "Absorb Spell Damage", effectId);
    case 64:
      return `Spin Stun for ${formatMilliseconds(Math.abs(base))}${limit > 0 ? ` (PvP: ${formatMilliseconds(Math.abs(limit))})` : ""}${max > 0 ? ` up to level ${Math.abs(max)}` : ""}`;
    case 86:
      return `Set Reaction Radius to ${Math.abs(base)}${max > 0 ? ` up to level ${Math.abs(max)}` : ""}`;
    case 81:
      return base !== 0 ? `${label} and restore ${Math.abs(base)}% experience` : label;
    case 84:
      return base !== 0 ? `Gravity Flux by ${Math.abs(base)} Distance` : label;
    case 83:
    case 88:
    case 145:
      return teleportZone ? `${label} ${teleportZone}` : label;
    case 85:
    case 289:
    case 323:
      return spellId > 0
        ? `${label} ${referencedSpell}${limit !== 0 ? ` (rate modifier ${Math.abs(limit)})` : ""}`
        : label;
    case 201:
      return spellId > 0 ? `Add Range Proc ${referencedSpell}${limit !== 0 ? ` with ${Math.abs(limit)}% Rate Mod` : ""}` : label;
    case 124:
    case 125:
    case 126:
    case 127:
    case 128:
    case 129:
    case 130:
    case 131:
    case 132:
    case 133:
    case 296:
    case 393:
    case 395:
    case 461:
    case 483:
    case 500:
    case 507:
      return percentRangeText ?? label;
    case 120:
      return `${base < 0 ? "Decrease" : "Increase"} Healing Effectiveness by ${Math.abs(base)}%`;
    case 121:
      return base < 0
        ? formatScaledNumericSpellEffectLabel(row, slot, "Damage Attacker with Reverse Damage Shield", effectId)
        : formatScaledNumericSpellEffectLabel(row, slot, label, effectId);
    case 122:
      return `Reduce ${formatEffectSkillName(base) ?? `Skill ${Math.abs(base)}`} Skill by ${Math.min(Math.abs(formula), 100)}%`;
    case 101: {
      const { minimumValue, maximumValue } = spellEffectValueRange(row, slot);
      const minimumHeal = Math.abs(minimumValue) * 7500;
      const maximumHeal = Math.abs(maximumValue) * 7500;
      return minimumHeal === maximumHeal
        ? `Complete Heal for ${minimumHeal}`
        : `Complete Heal for ${minimumHeal} (lvl 1) to ${maximumHeal} (lvl 60)`;
    }
    case 104:
      return teleportZone
        ? `Translocate Target to ${teleportZone}`
        : `Translocate Target to Bind Point${base > 0 ? ` ${Math.abs(base)}` : ""}`;
    case 134:
      return `Limit: Max Level ${Math.abs(base)}${Math.abs(limit) > 0 ? ` (lose ${Math.abs(limit)}% per level)` : ""}`;
    case 135:
      return `Limit: Resist (${base < 0 ? "Exclude " : ""}${formatResist(Math.abs(base))})`;
    case 333:
      return spellId > 0 ? `${label} ${referencedSpell}` : label;
    case 334: {
      return `${formatScaledNumericSpellEffectLabel(row, slot, "Increase Current HP", effectId)} (If Target Not Moving)`;
    }
    case 137:
      return `Limit: Effect (${base < 0 ? "Exclude " : ""}${getReferenceSpellEffectName(Math.abs(base))})`;
    case 138:
      return `Limit: Spell Type (${base ? "Beneficial" : "Detrimental"})`;
    case 339:
    case 340:
    case 360:
    case 361:
    case 365:
    case 374:
      return spellId > 0
        ? `${label} (${Math.abs(base)}% chance to cast ${referencedSpell}${max > 0 ? `, min target level ${Math.abs(max)}` : ""})`
        : label;
    case 373:
    case 377:
    case 386:
    case 387:
      return spellId > 0 ? `${label} ${referencedSpell}` : label;
    case 383:
      return spellId > 0
        ? `${label} ${referencedSpell}${base !== 0 ? ` (proc rate modifier ${Math.abs(base)})` : ""}`
        : label;
    case 91:
      return Math.abs(base || max) > 0 ? `${label} (max level ${Math.abs(base || max)})` : label;
    case 136: {
      const targetId = Math.abs(base || limit || max);
      return targetId > 0 ? `${label} (${base < 0 ? "Exclude " : ""}${formatTarget(targetId)})` : label;
    }
    case 142:
      return Math.abs(base) > 0 ? `Limit: Min Level ${Math.abs(base)}` : "Limit: Min Level";
    case 139:
      return spellId > 0 ? `${label} (${base < 0 ? "Exclude " : ""}${referencedSpell})` : label;
    case 140:
      return Math.abs(base) > 0 ? `${label} (${Math.abs(base) * 6} sec)` : label;
    case 141:
      return `Limit: Duration Type (${base ? "Instant spells only" : "Duration spells only"})`;
    case 143:
      return `Limit: Min Casting Time ${formatMilliseconds(Math.abs(base))}`;
    case 144:
      return Math.abs(base) > 0 ? `Limit: Max Casting Time ${formatMilliseconds(Math.abs(base))}` : label;
    case 147:
      return `${base < 0 ? "Damage" : "Heal"} for ${Math.abs(base)}% of Max HP${max > 0 ? `, up to ${Math.abs(max)}` : ""}`;
    case 150: {
      const restoredHp = max > 0 ? Math.abs(max) : base === 1 ? 300 : base === 2 ? 8000 : 0;
      return `Death Save${restoredHp > 0 ? `: Restore ${restoredHp} HP` : ""}${limit > 0 ? ` (minimum target level ${Math.abs(limit)})` : ""}`;
    }
    case 151:
      return `Suspend Pet${base !== 0 ? ` (Save Type ${Math.abs(base)})` : ""}`;
    case 153:
      return `Balance Party Health${base !== 0 ? ` by ${Math.abs(base)}%` : ""}${limit > 0 ? `, Max Transfer ${Math.abs(limit)}` : ""}`;
    case 154:
      return `Remove Detrimental (${formatCompactNumber(Math.abs(base) / 10)}% chance)`;
    case 158:
      return `Reflect Spell: ${Math.abs(base)}% chance${limit !== 0 ? `, Resist Modifier ${limit}` : ""}${max > 0 ? `, ${Math.abs(max)}% Damage` : ""}`;
    case 156:
      return `Illusion Target${base !== 0 ? ` (Mode ${Math.abs(base)})` : ""}`;
    case 152:
      return `Summon ${Math.abs(base)} ${Math.abs(base) === 1 ? "Pet" : "Pets"}${teleportZone ? `: ${teleportZone}` : ""}${max > 0 ? ` for ${Math.abs(max)} sec` : ""}`;
    case 160:
      return `Intoxicate if Tolerance under ${Math.abs(base)}`;
    case 161:
      return `Mitigate Spell Damage by ${Math.abs(base)}%${limit > 0 ? `, Max Per Hit ${Math.abs(limit)}` : ""}${max > 0 ? `, Total ${Math.abs(max)}` : ""}`;
    case 162:
      return `Mitigate Melee Damage by ${Math.abs(base)}%${limit > 0 ? `, Max Per Hit ${Math.abs(limit)}` : ""}${max > 0 ? `, Total ${Math.abs(max)}` : ""}`;
    case 163:
      return `Absorb ${Math.abs(base)} ${Math.abs(base) === 1 ? "Hit or Spell" : "Hits or Spells"}${max > 0 ? `, Max Per Hit ${Math.abs(max)}` : ""}`;
    case 157:
      return formatScaledNumericSpellEffectLabel(row, slot, "Damage Spell Caster", effectId);
    case 168:
      return `${base < 0 ? "Increase" : "Decrease"} Melee Mitigation by ${Math.abs(base)}%`;
    case 182:
      return `${base < 0 ? "Decrease" : "Increase"} Weapon Delay by ${Math.abs(base)} (Hundred Hands Effect)`;
    case 179:
      return `${base < 0 ? "Decrease" : "Increase"} Instrument Modifier by ${Math.abs(base)}%`;
    case 183:
      return `Increase ${formatEffectSkillName(limit) ?? "Skill"} Skill Check Chance by ${Math.abs(base)}%`;
    case 187:
      return `Balance Party Mana${base !== 0 ? ` by ${Math.abs(base)}%` : ""}${limit > 0 ? `, Max Transfer ${Math.abs(limit)}` : ""}`;
    case 199:
      return `Taunt with ${Math.abs(base)}% Success Chance${limit !== 0 ? ` and ${Math.abs(limit)} Added Hate` : ""}`;
    case 204:
      return base > 0 ? `Group Fear Immunity for ${formatSeconds(Math.abs(base) * 10)}` : label;
    case 209:
      return `Dispel Beneficial (${formatCompactNumber(Math.abs(base) / 10)}% chance)`;
    case 219:
      return `Slay Undead: ${formatCompactNumber(Math.abs(limit) / 100)}% Chance, ${Math.abs(base)}% Damage`;
    case 232:
      return `Divine Save: ${Math.abs(base)}% Chance${spellId > 0 ? ` to Cast ${referencedSpell}` : ""}`;
    case 198:
      return formatScaledNumericSpellEffectLabel(row, slot, "Increase Instant Endurance", effectId);
    case 210:
      return `Pet Shielding for ${Math.abs(base) * 12} sec${limit !== 0 ? ` (Owner Mitigation: ${Math.abs(limit)}%)` : ""}${max !== 0 ? ` (Pet Mitigation: ${Math.abs(max)}%)` : ""}`;
    case 214:
      return `${base < 0 ? "Decrease" : "Increase"} Max HP by ${formatCompactNumber(Math.abs(base) / 100)}%`;
    case 169:
    case 184:
      return slotSkillName
        ? `${formatSimplePercentSpellEffectLabel(row, slot, label, effectId)} with ${slotSkillName}`
        : formatSimplePercentSpellEffectLabel(row, slot, label, effectId);
    case 216:
      return slotSkillName
        ? `${formatScaledNumericSpellEffectLabel(row, slot, label, effectId)} with ${slotSkillName}`
        : formatScaledNumericSpellEffectLabel(row, slot, label, effectId);
    case 185:
      return slotSkillName
        ? `${formatSimplePercentSpellEffectLabel(row, slot, label, effectId)} for ${slotSkillName}`
        : formatSimplePercentSpellEffectLabel(row, slot, label, effectId);
    case 197:
      return `${base < 0 ? "Decrease" : "Increase"} ${slotSkillName ?? "All Skills"} Damage Taken by ${Math.abs(base)}%`;
    case 220:
      return slotSkillName
        ? `${formatScaledNumericSpellEffectLabel(row, slot, label, effectId)} for ${slotSkillName}`
        : formatScaledNumericSpellEffectLabel(row, slot, label, effectId);
    case 186:
      return slotSkillName
        ? `${formatSimplePercentSpellEffectLabel(row, slot, label, effectId)} for ${slotSkillName}`
        : formatSimplePercentSpellEffectLabel(row, slot, label, effectId);
    case 225:
      return `${formatScaledPercentSpellEffectLabel(row, slot, label, effectId)} (Additive)`;
    case 193:
      if (spellSkillName && base !== 0 && limit !== 0) {
        return `${spellSkillName} Attack for ${Math.abs(base)} with ${normalizeStoredPercentModifier(limit)}% Accuracy Mod`;
      }
      if (spellSkillName && base !== 0) {
        return `${spellSkillName} Attack for ${Math.abs(base)}`;
      }
      if (spellSkillName && limit !== 0) {
        return `${spellSkillName} Attack with ${normalizeStoredPercentModifier(limit)}% Accuracy Mod`;
      }
      return spellSkillName ? `${spellSkillName} Attack` : label;
    case 227:
      return slotSkillName ? `${label} for ${slotSkillName} by ${formatSeconds(Math.abs(base))}` : `${label} by ${formatSeconds(Math.abs(base))}`;
    case 194:
      return `Fade: ${Math.abs(base)}% Success Chance${Math.abs(limit || max) > 0 ? ` up to level ${Math.abs(limit || max)}` : ""}`;
    case 205:
      return `Rampage for ${Math.abs(base)} Attack ${Math.abs(base) === 1 ? "Round" : "Rounds"}${limit > 0 ? ` against ${Math.abs(limit)} Targets per Round` : ""} within ${Math.abs(aoeRange || max || 40)} Range`;
    case 206:
      return `Area Taunt with ${Math.abs(base)} Added Hate within ${Math.abs(max || 40)} Range`;
    case 247:
      return slotSkillName
        ? `${formatScaledNumericSpellEffectLabel(row, slot, label, effectId)} for ${slotSkillName}`
        : formatScaledNumericSpellEffectLabel(row, slot, label, effectId);
    case 262:
      return formatScaledNumericSpellEffectLabel(row, slot, `Increase ${formatStatCapName(limit)} Cap`, effectId);
    case 260:
      return `${base < 0 ? "Decrease" : "Increase"} ${itemTypeNameFromId(Math.abs(limit))} Instrument Modifier by ${Math.abs(base)}%`;
    case 264:
      return `Reduce AA ${Math.abs(limit)} Timer by ${formatSeconds(Math.abs(base))}`;
    case 266:
      return `Increase Attack Chance by ${Math.abs(base)}%${limit > 0 ? ` for ${Math.abs(limit)} Additional ${Math.abs(limit) === 1 ? "Attack" : "Attacks"}` : ""}`;
    case 268:
      return slotSkillName
        ? `${formatScaledNumericSpellEffectLabel(row, slot, label, effectId)} for ${slotSkillName}`
        : formatScaledNumericSpellEffectLabel(row, slot, label, effectId);
    case 259:
      return `${base < 0 ? "Decrease" : "Increase"} AC Soft Cap by ${Math.abs(base)}%`;
    case 265:
      return base > 0 ? `No Fizzle for Spells Below Level ${Math.abs(base)}` : label;
    case 272:
      return formatScaledNumericSpellEffectLabel(row, slot, label, effectId);
    case 278:
      return `Finishing Blow: ${formatCompactNumber(Math.abs(base) / 10)}% Chance${limit > 0 ? ` for ${Math.abs(limit)} Damage` : ""}`;
    case 287:
      return `Focus: Increase Buff Duration by ${Math.abs(base)} ${Math.abs(base) === 1 ? "Tick" : "Ticks"}`;
    case 274:
    case 319:
      return formatScaledPercentSpellEffectLabel(row, slot, label, effectId);
    case 300:
      return `Summon ${Math.abs(base)} ${Math.abs(base) === 1 ? "Doppelganger" : "Doppelgangers"}${teleportZone ? `: ${teleportZone}` : ""}${max > 0 ? ` for ${Math.abs(max)} sec` : ""}`;
    case 299:
      return `Wake the Dead${teleportZone ? `: ${teleportZone}` : ""}${max > 0 ? ` for ${Math.abs(max)} sec` : ""}`;
    case 309:
      return "Gate to Caster Bind Point";
    case 291:
      return `Purify ${Math.abs(base)} ${Math.abs(base) === 1 ? "Spell" : "Spells"}`;
    case 294:
      return `Increase Spell Critical Chance by ${Math.abs(base)}%${limit !== 0 ? ` and Critical Damage by ${Math.abs(limit)}%` : ""}`;
    case 302:
      return limit !== 0 && limit !== base
        ? `${base < 0 ? "Decrease" : "Increase"} Spell Damage Before Critical by ${Math.abs(base)}% to ${Math.abs(limit)}%`
        : `${base < 0 ? "Decrease" : "Increase"} Spell Damage Before Critical by ${Math.abs(base)}%`;
    case 286:
    case 303:
      return formatScaledNumericSpellEffectLabel(row, slot, "Increase Spell Damage", effectId);
    case 297:
      return formatScaledNumericSpellEffectLabel(row, slot, "Increase Incoming Spell Damage", effectId);
    case 305:
      return `${base < 0 && max <= 0 ? "Decrease" : "Increase"} Offhand Damage Shield Mitigation by ${Math.abs(base < 0 && max > 0 ? max : base)}%`;
    case 321: {
      const { minimumValue, maximumValue } = spellEffectValueRange(row, slot);
      return formatInverseSignedEffectLevelRangeLabel("Target Hate", minimumValue, maximumValue);
    }
    case 306:
      return teleportZone
        ? `Wake the Dead: ${teleportZone} x ${Math.abs(base)}${max > 0 ? ` for ${Math.abs(max)} sec` : ""}`
        : `Wake the Dead x ${Math.abs(base)}${max > 0 ? ` for ${Math.abs(max)} sec` : ""}`;
    case 328:
      return `${base < 0 ? "Decrease" : "Increase"} ${label} by ${Math.abs(base)}`;
    case 311:
      return `Limit: Combat Skills (${base === 1 ? "Allowed only" : "Not allowed"})`;
    case 310:
      return `Reduce Reuse Timer by ${formatMilliseconds(Math.abs(base))}`;
    case 329:
      return `Absorb Damage using Mana: ${Math.abs(base)}%`;
    case 324:
      return `Use HP Instead of Mana at ${Math.abs(base)}% Conversion Rate`;
    case 330:
      return `${base < 0 ? "Decrease" : "Increase"} Critical Damage for ${formatEffectSkillName(limit) ?? "All Skills"} by ${Math.abs(base)}%`;
    case 348:
      return `Limit: Min Mana Cost ${Math.abs(base)}`;
    case 350:
      return `Manaburn: Consumes up to ${Math.abs(base)} mana to deal ${Math.abs(limit)}% of that mana as direct damage`;
    case 353:
      return `${base < 0 ? "Decrease" : "Increase"} Aura Count by ${Math.abs(base)}`;
    case 358:
      return formatScaledNumericSpellEffectLabel(row, slot, "Increase Mana Once", effectId);
    case 367:
      return `Modify Body Type to ${formatBaneBodyType(Math.abs(base))}`;
    case 368:
      return `Modify Faction ${Math.abs(base)}${limit !== 0 ? ` by ${Math.abs(limit)}` : ""}`;
    case 371:
      return `Inhibit Melee by ${Math.abs(base)}%`;
    case 378:
      return `Increase Resist Chance against ${getReferenceSpellEffectName(Math.abs(limit))} by ${Math.abs(base)}%`;
    case 379:
      return `Directional Shadowstep ${Math.abs(base)} Distance${limit !== 0 ? ` at ${limit} Degrees` : ""}`;
    case 382:
      return `Negate Spell Effect (${getReferenceSpellEffectName(Math.abs(limit))})${base !== 0 ? `, Type ${Math.abs(base)}` : ""}`;
    case 384:
      return base !== 0 ? `Fling Caster to Target by ${Math.abs(base)} Distance` : label;
    case 380:
      return `Knockback${base !== 0 ? ` Up ${Math.abs(base)}` : ""}${limit !== 0 ? ` Back ${Math.abs(limit)}` : ""}`;
    case 385:
      return spellGroupId > 0 ? `Limit: Spell Group (${base < 0 ? "Exclude " : ""}${referencedSpellGroup})` : label;
    case 391:
      return `Limit: Max Mana Cost ${Math.abs(base)}`;
    case 390:
      return `Focus: Spell Gem Lockout for ${formatMilliseconds(Math.abs(base))}`;
    case 389:
      return "Focus: Refresh Spell Gems";
    case 398:
      return `Focus: Swarm Pet Duration by ${formatMilliseconds(Math.abs(base))}`;
    case 392:
    case 396:
      return formatScaledNumericSpellEffectLabel(row, slot, "Increase Healing Amount", effectId);
    case 394:
      return formatScaledNumericSpellEffectLabel(row, slot, "Increase Incoming Healing Amount", effectId);
    case 400: {
      const hpPerMana = Math.abs(limit) / 10;
      const normalizedHpPerMana = Number.isInteger(hpPerMana) ? String(hpPerMana) : hpPerMana.toFixed(1);
      return `Increase Group Current HP by up to ${Math.abs(Math.floor((base * limit) / 10))} (${normalizedHpPerMana} HP per 1 Mana Drained)`;
    }
    case 401: {
      const hpPerMana = Math.abs(limit) / 10;
      const normalizedHpPerMana = Number.isInteger(hpPerMana) ? String(hpPerMana) : hpPerMana.toFixed(1);
      return `Decrease Current HP by up to ${Math.abs(Math.floor((base * limit) / 10))} and Drain up to ${Math.abs(base)} mana (${normalizedHpPerMana} HP per 1 Target Mana Drained)`;
    }
    case 402: {
      const hpPerEndurance = Math.abs(limit) / 10;
      const normalizedHpPerEndurance = Number.isInteger(hpPerEndurance) ? String(hpPerEndurance) : hpPerEndurance.toFixed(1);
      return `Decrease Current HP by up to ${Math.abs(Math.floor((base * limit) / 10))} and Drain up to ${Math.abs(base)} endurance (${normalizedHpPerEndurance} HP per 1 Target Endurance Drained)`;
    }
    case 403:
      return `Limit: Spell Class (${base < 0 ? "Exclude " : ""}ID ${Math.abs(base)})`;
    case 404:
      return `Limit: Spell Subclass (${base < 0 ? "Exclude " : ""}ID ${Math.abs(base)})`;
    case 406:
      return spellId > 0 ? `Cast ${referencedSpell} if Max Hits Used` : label;
    case 407:
      return spellId > 0 ? `Cast ${referencedSpell} on Focus Limit Match` : label;
    case 408:
      return `Heal up to ${Math.abs(base)}% HP${limit > 0 ? `, Max ${Math.abs(limit)} HP` : ""}`;
    case 409:
      return `Restore Mana up to ${Math.abs(base)}%${limit > 0 ? `, Max ${Math.abs(limit)} Mana` : ""}`;
    case 410:
      return `Restore Endurance up to ${Math.abs(base)}%${limit > 0 ? `, Max ${Math.abs(limit)} Endurance` : ""}`;
    case 411: {
      const classMask = formatSpellClassMask(base);
      return classMask ? `Limit: Class (${base < 0 ? "Exclude " : ""}${classMask})` : label;
    }
    case 413:
      return `${base < 0 ? "Decrease" : "Increase"} Base Spell Value by ${Math.abs(base)}%`;
    case 414:
      return `Limit: Casting Skill (${formatEffectSkillName(base) ?? `Skill ${Math.abs(base)}`})`;
    case 417:
      return formatScaledNumericSpellEffectLabel(row, slot, "Increase Mana Regeneration", effectId);
    case 418:
      return `${slotSkillName ? `Increase ${slotSkillName} Damage Bonus` : "Increase Damage Bonus"} by ${Math.abs(base)}`;
    case 419:
      return spellId > 0 ? `Add Melee Proc ${referencedSpell}${limit !== 0 ? ` with ${Math.abs(limit)}% Rate Mod` : ""}` : label;
    case 424:
      return `Gravitate with ${Math.abs(base)} Force${limit !== 0 ? ` over ${Math.abs(limit)} Distance` : ""}`;
    case 427:
      return spellId > 0 ? `Add Skill Proc ${referencedSpell}${limit !== 0 ? ` with ${Math.abs(limit)}% Rate Mod` : ""}` : label;
    case 428:
      return `Limit: Skill (${formatEffectSkillName(base) ?? `Skill ${Math.abs(base)}`})`;
    case 429:
      return spellId > 0 ? `Add Skill Proc on Successful Hit ${referencedSpell}${limit !== 0 ? ` with ${Math.abs(limit)}% Rate Mod` : ""}` : label;
    case 430:
      return `Alter Vision: Base1=${base} Base2=${limit} Max=${max}`;
    case 431:
      if (base < 0) {
        return `Tint Vision: Red=${(base >>> 16) & 0xff} Green=${(base >>> 8) & 0xff} Blue=${base & 0xff}`;
      }
      return `Alter Vision: Base1=${base} Base2=${limit} Max=${max}`;
    case 441:
      return `Remove Buff beyond ${Math.abs(base)} Distance`;
    case 446:
    case 447:
    case 448:
    case 449:
      return `${label}${base !== 0 ? ` (Stacking Value ${Math.abs(base)})` : ""}`;
    case 442:
      return spellId > 0 ? `Cast ${referencedSpell} once if target is ${formatTarget(Math.abs(limit))}` : label;
    case 443:
      return spellId > 0 ? `Cast ${referencedSpell} once if caster is ${formatTarget(Math.abs(limit))}` : label;
    case 444:
      return `Lock Aggro on Caster and ${limit < 100 ? "Decrease" : "Increase"} Other Aggro by ${Math.abs(limit - 100)}%${base > 0 ? ` up to level ${Math.abs(base)}` : ""}`;
    case 445:
      return `Add ${Math.abs(base)} Mercenary ${Math.abs(base) === 1 ? "Slot" : "Slots"}`;
    case 450:
      return `Absorb DoT Damage: ${Math.abs(base)}%${limit > 0 ? ` Max Per Hit ${Math.abs(limit)}` : ""}${max > 0 ? ` Total ${Math.abs(max)}` : ""}`;
    case 455:
      return `${base < 0 ? "Decrease" : "Increase"} Hate by ${Math.abs(base)}%`;
    case 456:
      return `${base < 0 ? "Decrease" : "Increase"} Hate Over Time by ${Math.abs(base)}%`;
    case 458:
      return `${base < 0 ? "Decrease" : "Increase"} Faction by ${Math.abs(base)}%`;
    case 451:
      return `Mitigate Melee Damage by ${Math.abs(base)}% when a hit exceeds ${Math.abs(limit)}${max > 0 ? `, Total ${Math.abs(max)}` : ""}`;
    case 452:
      return `Mitigate Spell Damage by ${Math.abs(base)}% when a hit exceeds ${Math.abs(limit)}${max > 0 ? `, Total ${Math.abs(max)}` : ""}`;
    case 453:
      return spellId > 0 ? `Cast ${referencedSpell} if ${Math.abs(limit)} melee damage is taken in a single hit` : label;
    case 454:
      return spellId > 0 ? `Cast ${referencedSpell} if ${Math.abs(limit)} spell damage is taken in a single hit` : label;
    case 457: {
      const resourceName = limit === 1 ? "Mana" : limit === 2 ? "Endurance" : "HP";
      const percentReturned = Math.abs(base) / 10;
      return `Return ${percentReturned}% of Spell Damage as ${resourceName}${max > 0 ? ` (max per hit ${Math.abs(max)})` : ""}`;
    }
    case 459:
      return `${base < 0 ? "Decrease" : "Increase"} ${formatEffectSkillName(limit) ?? "All Skills"} Damage by ${Math.abs(base)}%`;
    case 370:
      return formatScaledNumericSpellEffectLabel(row, slot, label, effectId);
    case 476:
      return spellId > 0
        ? `Weapon Stance: Apply ${referencedSpell} when using ${base === 0 ? "2H weapons" : base === 1 ? "shields" : base === 2 ? "dual wield" : `stance ${base}`}`
        : label;
    case 523:
      return `${base < 0 ? "Decrease" : "Increase"} Current Endurance by ${formatCompactNumber(Math.abs(base) / 100)}%${max > 0 ? ` up to ${Math.abs(max)}` : ""}`;
    case 526:
      return `${base < 0 ? "Decrease" : "Increase"} Current Endurance by ${formatCompactNumber(Math.abs(base) / 100)}%${max > 0 ? ` up to ${Math.abs(max)}` : ""}`;
    case 148:
    case 149: {
      const checkedSlot = stackingCheckSlot(limit, formula);
      const checkedEffect = getReferenceSpellEffectName(Math.abs(base));

      if (!checkedSlot) {
        return label;
      }

      return `${label} if slot ${checkedSlot} is ${checkedEffect}${max !== 0 ? ` and less than ${Math.abs(max)}` : ""}`;
    }
    case 211:
      return base !== 0 ? `${label} for ${formatSeconds(Math.abs(base) * 10)}` : label;
    default:
      if (base !== 0) {
        return formatScaledNumericSpellEffectLabel(row, slot, label, effectId);
      }
      if (limit !== 0) {
        return `${label} (${limit})`;
      }
      if (max !== 0) {
        return `${label} (${max})`;
      }
      return label;
  }
}

function describeSpellEffects(row: Record<string, unknown>, references: Partial<SpellEffectReferenceMaps> = {}) {
  const effects: SpellEffect[] = [];
  const dedupedByText = new Map<string, SpellEffect>();

  for (let slot = 1; slot <= 12; slot += 1) {
    const effectId = Number(row[`effectid${slot}`] ?? 254);
    const text = describeSpellEffectSlot(row, slot, references);
    if (text) {
      const itemId = effectItemIdFromValues(effectId, Number(row[`effect_base_value${slot}`] ?? 0));
      const link = describeSpellEffectLink(effectId, itemId, references);
      const existing = dedupedByText.get(text);
      if (existing) {
        existing.slots.push(slot);
        existing.link ??= link;
      } else {
        const effect = { slots: [slot], text, ...(link ? { link } : {}) };
        dedupedByText.set(text, effect);
        effects.push(effect);
      }
    }
  }

  return effects;
}

function formatNpcSpellType(type: number | null | undefined) {
  return spellTypeNames[type ?? -1] ?? `Type ${type ?? 0}`;
}

function formatCoinString(price: number | null | undefined) {
  const parts = formatCoinValue(price);
  const formatted = [
    parts.pp > 0 ? `${parts.pp}p` : "",
    parts.gp > 0 ? `${parts.gp}g` : "",
    parts.sp > 0 ? `${parts.sp}s` : "",
    parts.cp > 0 ? `${parts.cp}c` : ""
  ].filter(Boolean);

  return formatted.join(" ") || "0c";
}

type ZoneLink = {
  shortName: string;
  longName: string;
  href: string;
};

function mergeZoneLinks(...zoneGroups: ZoneLink[][]) {
  const merged = new Map<string, ZoneLink>();

  for (const zoneGroup of zoneGroups) {
    for (const zone of zoneGroup) {
      const normalizedShortName = zone.shortName.trim().toLowerCase();
      if (!normalizedShortName || merged.has(normalizedShortName)) {
        continue;
      }

      merged.set(normalizedShortName, zone);
    }
  }

  return [...merged.values()].sort((left, right) => left.longName.localeCompare(right.longName));
}

function summarizeZoneNames(zones: Array<{ longName: string }>) {
  const names = [...new Set(zones.map((zone) => zone.longName).filter(Boolean))];
  return names.length > 0 ? names.join(", ") : "Unknown";
}

/** Zone text for a result row. NPCs that roam many zones get a count, not a paragraph. */
function summarizeZonesForList(zones: ZoneLink[], zoneFilter?: string) {
  const names = [...new Set(zones.map((zone) => zone.longName))];
  if (zoneFilter) {
    names.sort((left, right) => Number(includesFolded(right, zoneFilter)) - Number(includesFolded(left, zoneFilter)));
  }

  return names.length > 3 ? `${names.slice(0, 2).join(", ")} +${names.length - 2} more` : names.join(", ");
}

/**
 * Which NPCs spawn in which public zones. Joining the spawn tables inside every
 * NPC search made broad filters take the better part of a minute; the pairs are
 * small and rarely change, so they are read once and reused.
 */
async function getNpcLiveZoneIndex() {
  const { pairs, zones } = await cacheGetOrResolve("npc-live-zones", detailCacheTtlSeconds, async () => {
    const rows = await sql<{ npc_id: number; short_name: string; long_name: string }>`
      select distinct se.npcID as npc_id, ps.zone as short_name, ps.long_name
      from ${publicEnabledSpawnSubquery("ps")}
      join spawnentry se on se.spawngroupID = ps.spawngroupID
      join spawngroup sg on sg.id = se.spawngroupID
    `.execute(db!);

    return {
      pairs: rows.rows.map((row) => [Number(row.npc_id), row.short_name] as [number, string]),
      zones: Object.fromEntries(rows.rows.map((row) => [row.short_name, row.long_name ?? row.short_name]))
    };
  });

  const links = new Map<string, ZoneLink>();
  const index = new Map<number, ZoneLink[]>();

  for (const [npcId, shortName] of pairs) {
    let link = links.get(shortName);
    if (!link) {
      link = { shortName, longName: zones[shortName] ?? shortName, href: `/zones/${shortName}` };
      links.set(shortName, link);
    }

    const existing = index.get(npcId);
    if (existing) existing.push(link);
    else index.set(npcId, [link]);
  }

  return index;
}

function zoneMatchesFilter(zone: ZoneLink, filter: string) {
  return includesFolded(zone.longName, filter) || zone.shortName.toLowerCase() === filter.trim().toLowerCase();
}

/** Race ids whose display name matches, including the "Race 123" fallback. */
function raceIdsMatchingFilter(filter: string) {
  const ids = Object.keys(raceNames).map(Number).filter((id) => includesFolded(formatRace(id), filter));
  const fallbackId = filter.trim().match(/^race (\d+)$/i)?.[1];
  return fallbackId ? [...ids, Number(fallbackId)] : ids;
}

function npcSummaryMatchesFilters(npc: NpcSummary, filters: NpcFilters) {
  if (filters.race && !includesFolded(npc.race, filters.race)) return false;
  if (filters.className && !includesFolded(npc.klass, filters.className)) return false;
  if (filters.bodyType && !includesFolded(npc.bodyType ?? "", filters.bodyType)) return false;
  if (typeof filters.named === "boolean" && npc.named !== filters.named) return false;
  if (typeof filters.merchant === "boolean" && npc.merchant !== filters.merchant) return false;
  const min = numberFromLevelRange(npc.level);
  if (filters.minLevel && min < filters.minLevel) return false;
  if (filters.maxLevel && min > filters.maxLevel) return false;
  if (filters.minHp !== undefined && (npc.hp ?? 0) < filters.minHp) return false;
  if (filters.maxHp !== undefined && (npc.hp ?? 0) > filters.maxHp) return false;
  return true;
}

const normalizedNpcNameSql = sql.raw(
  "lower(trim(replace(replace(replace(replace(nt.name, '_', ' '), '#', ''), '!', ''), '~', '')))"
);

/**
 * Orders exact names, then names starting with the query, ahead of incidental
 * matches. Results are capped, so without this a common word fills the page with
 * whatever else contains it and the NPC actually typed never appears.
 */
function npcNameRelevance(npcSearchPatterns: string[]) {
  if (npcSearchPatterns.length === 0) return sql``;

  const terms = npcSearchPatterns.map((pattern) => pattern.slice(1, -1));
  const matches = (suffix: string) =>
    sql.join(terms.map((term) => sql`${normalizedNpcNameSql} like ${`${term}${suffix}`}`), sql` or `);

  return sql`case when ${matches("")} then 0 when ${matches("%")} then 1 else 2 end,`;
}

/** Same ranking for tables whose names need no normalisation. */
function nameRelevance(query?: string) {
  if (!query) return sql``;
  return sql`case when name like ${escapeLikePattern(query)} then 0 when name like ${likePrefix(query)} then 1 else 2 end,`;
}

async function fetchCatalogNpcCandidateRows(query: string, npcSearchPatterns: string[], limit: number, offset: number) {
  const exactQueryId = parseExactNumericQueryId(query);

  return sql<{ id: number; name: string; race: number; level: number }>`
    select nt.id, nt.name, nt.race, nt.level
    from npc_types nt
    where (
      nt.name like ${like(query)}
      ${exactQueryId !== undefined ? sql`or nt.id = ${exactQueryId}` : sql``}
      ${npcSearchPatterns.length > 0
        ? sql`or ${sql.join(
            npcSearchPatterns.map(
              (pattern) =>
                sql`${normalizedNpcNameSql} like ${pattern}`
            ),
            sql` or `
          )}`
        : sql``}
    )
      and ${sql.raw(trackableNpcCondition("nt"))}
    order by ${exactQueryId !== undefined ? sql`case when nt.id = ${exactQueryId} then 0 else 1 end,` : sql``} ${npcNameRelevance(npcSearchPatterns)} nt.name asc, nt.id asc
    limit ${limit}
    offset ${offset}
  `.execute(db!);
}

async function collectCatalogNpcHits(query: string, npcSearchPatterns: string[]) {
  const hits: SearchHit[] = [];
  const batchSize = npcCandidateBatchSize;
  let offset = 0;
  const liveZones = await getNpcLiveZoneIndex();

  while (hits.length < catalogSearchTypeLimit) {
    const rowResult = await fetchCatalogNpcCandidateRows(query, npcSearchPatterns, batchSize, offset);
    if (rowResult.rows.length === 0) {
      break;
    }

    const [manualZoneLinksByNpcId, lootChestZoneLinksByNpcId] = await Promise.all([
      getManualNpcZoneLinksByNpcId(rowResult.rows.map((row) => row.id)),
      getLootChestZoneLinksBySourceNpcId(rowResult.rows.map((row) => row.id))
    ]);

    for (const row of rowResult.rows) {
      const zones = mergeZoneLinks(
        liveZones.get(row.id) ?? [],
        manualZoneLinksByNpcId.get(row.id) ?? [],
        lootChestZoneLinksByNpcId.get(row.id) ?? []
      );
      if (zones.length === 0) {
        continue;
      }

      hits.push({
        id: String(row.id),
        type: "npc",
        title: formatNpcName(row.name),
        href: `/npcs/${row.id}`,
        subtitle: `${formatRace(row.race)} • ${row.level}`,
        tags: [summarizeZonesForList(zones), isNamedNpcName(row.name) ? "Named" : "Common"]
      });

      if (hits.length >= catalogSearchTypeLimit) {
        break;
      }
    }

    if (rowResult.rows.length < batchSize) {
      break;
    }

    offset += rowResult.rows.length;
  }

  return hits;
}

async function fetchNpcListCandidateRows(
  filters: NpcFilters,
  npcSearchPatterns: string[],
  zoneNpcIds: number[] | null,
  limit: number,
  offset: number
) {
  const clauses = [sql.raw(trackableNpcCondition("nt"))];
  const exactQueryId = parseExactNumericQueryId(filters.q);

  if (filters.q) {
    clauses.push(sql`(
      nt.name like ${like(filters.q)}
      ${exactQueryId !== undefined ? sql`or nt.id = ${exactQueryId}` : sql``}
      ${npcSearchPatterns.length > 0
        ? sql`or ${sql.join(
            npcSearchPatterns.map(
              (pattern) =>
                sql`${normalizedNpcNameSql} like ${pattern}`
            ),
            sql` or `
          )}`
        : sql``}
    )`);
  }

  if (filters.minLevel !== undefined) clauses.push(sql`nt.level >= ${filters.minLevel}`);
  if (filters.maxLevel !== undefined) clauses.push(sql`nt.level <= ${filters.maxLevel}`);
  if (filters.minHp !== undefined) clauses.push(sql`coalesce(nt.hp, 0) >= ${filters.minHp}`);
  if (filters.maxHp !== undefined) clauses.push(sql`coalesce(nt.hp, 0) <= ${filters.maxHp}`);

  if (filters.className) {
    const classId = Object.entries(npcClassNames).find(([, name]) => name.toLowerCase() === filters.className?.toLowerCase())?.[0];
    if (classId) clauses.push(sql`nt.class = ${Number(classId)}`);
  }

  if (filters.bodyType) {
    const bodyTypeId = Object.entries(bodyTypeNameMap).find(([, name]) => name.toLowerCase() === filters.bodyType?.toLowerCase())?.[0];
    if (bodyTypeId) clauses.push(sql`nt.bodytype = ${Number(bodyTypeId)}`);
  }

  if (filters.race) {
    const raceIds = raceIdsMatchingFilter(filters.race);
    clauses.push(raceIds.length > 0 ? sql`nt.race in (${sql.join(raceIds)})` : sql`false`);
  }

  if (zoneNpcIds) {
    clauses.push(zoneNpcIds.length > 0 ? sql`nt.id in (${sql.join(zoneNpcIds)})` : sql`false`);
  }

  if (typeof filters.merchant === "boolean") {
    clauses.push(filters.merchant ? sql`coalesce(nt.merchant_id, 0) > 0` : sql`coalesce(nt.merchant_id, 0) = 0`);
  }

  return sql<{
    id: number;
    name: string;
    race: number;
    level: number;
    class: number;
    bodytype: number;
    merchant_id: number;
    hp: number;
  }>`
    select nt.id, nt.name, nt.race, nt.level, nt.class, nt.bodytype, nt.merchant_id, nt.hp
    from npc_types nt
    where ${sql.join(clauses, sql` and `)}
    order by ${exactQueryId !== undefined ? sql`case when nt.id = ${exactQueryId} then 0 else 1 end,` : sql``}
             ${npcNameRelevance(npcSearchPatterns)} nt.level desc, nt.name asc, nt.id asc
    limit ${limit}
    offset ${offset}
  `.execute(db!);
}

async function collectNpcSummaries(filters: NpcFilters, npcSearchPatterns: string[]) {
  const summaries: NpcSummary[] = [];
  const batchSize = npcCandidateBatchSize;
  let offset = 0;
  const liveZones = await getNpcLiveZoneIndex();
  const zoneFilter = filters.zone;
  const zoneNpcIds = zoneFilter
    ? [
        ...new Set([
          ...[...liveZones].filter(([, zones]) => zones.some((zone) => zoneMatchesFilter(zone, zoneFilter))).map(([npcId]) => npcId),
          // Their zones come from data files, so they are checked again below.
          ...listManualZoneNpcIds(),
          ...listLootChestSourceNpcIds()
        ])
      ]
    : null;

  while (summaries.length < npcSummaryLimit) {
    const rowResult = await fetchNpcListCandidateRows(filters, npcSearchPatterns, zoneNpcIds, batchSize, offset);
    if (rowResult.rows.length === 0) {
      break;
    }

    const [manualZoneLinksByNpcId, lootChestZoneLinksByNpcId] = await Promise.all([
      getManualNpcZoneLinksByNpcId(rowResult.rows.map((row) => row.id)),
      getLootChestZoneLinksBySourceNpcId(rowResult.rows.map((row) => row.id))
    ]);

    for (const row of rowResult.rows) {
      const zones = mergeZoneLinks(
        liveZones.get(row.id) ?? [],
        manualZoneLinksByNpcId.get(row.id) ?? [],
        lootChestZoneLinksByNpcId.get(row.id) ?? []
      );
      if (zones.length === 0 || (zoneFilter && !zones.some((zone) => zoneMatchesFilter(zone, zoneFilter)))) {
        continue;
      }

      const npc = {
        id: row.id,
        name: formatNpcName(row.name),
        race: formatRace(row.race),
        klass: formatNpcClass(row.class),
        level: String(row.level),
        zone: summarizeZonesForList(zones, zoneFilter),
        named: isNamedNpcName(row.name),
        bodyType: bodyTypeNameMap[row.bodytype] ?? `Body type ${row.bodytype}`,
        merchant: Number(row.merchant_id ?? 0) > 0,
        hp: Number(row.hp ?? 0)
      };

      if (!npcSummaryMatchesFilters(npc, filters)) {
        continue;
      }

      summaries.push(npc);
      if (summaries.length >= npcSummaryLimit) {
        break;
      }
    }

    if (rowResult.rows.length < batchSize) {
      break;
    }

    offset += rowResult.rows.length;
  }

  return summaries;
}

async function getZoneLinksByShortNames(shortNames: string[]) {
  const normalizedShortNames = [...new Set(shortNames.map((value) => value.trim().toLowerCase()).filter(Boolean))];
  if (!db || normalizedShortNames.length === 0) {
    return new Map<string, ZoneLink>();
  }

  const rows = await sql<{ short_name: string; long_name: string }>`
    select lower(short_name) as short_name, min(long_name) as long_name
    from zone
    where lower(short_name) in (${sql.join(normalizedShortNames.map((value) => sql`${value}`), sql`, `)})
      and version = 0
      and coalesce(min_status, 0) <= ${publicZoneStatusCeiling}
    group by lower(short_name)
  `.execute(db);

  const zoneLinksByShortName = new Map<string, ZoneLink>();

  for (const row of rows.rows) {
    zoneLinksByShortName.set(row.short_name, {
      shortName: row.short_name,
      longName: row.long_name ?? row.short_name,
      href: `/zones/${row.short_name}`
    });
  }

  for (const shortName of normalizedShortNames) {
    if (!zoneLinksByShortName.has(shortName)) {
      zoneLinksByShortName.set(shortName, {
        shortName,
        longName: shortName,
        href: `/zones/${shortName}`
      });
    }
  }

  return zoneLinksByShortName;
}

async function getLootChestZoneLinksBySourceNpcId(sourceNpcIds: number[]) {
  const zoneShortNamesBySourceNpcId = getLootChestZoneShortNamesBySourceNpcId(sourceNpcIds);
  const zoneLinksByShortName = await getZoneLinksByShortNames(
    [...new Set([...zoneShortNamesBySourceNpcId.values()].flatMap((value) => value))]
  );
  const zoneLinksBySourceNpcId = new Map<number, ZoneLink[]>();

  for (const [sourceNpcId, zoneShortNames] of zoneShortNamesBySourceNpcId.entries()) {
    zoneLinksBySourceNpcId.set(
      sourceNpcId,
      zoneShortNames
        .map((shortName) => zoneLinksByShortName.get(shortName))
        .filter((zone): zone is ZoneLink => Boolean(zone))
    );
  }

  return zoneLinksBySourceNpcId;
}

async function getNpcDisplayMetadataById(npcIds: number[]) {
  const normalizedNpcIds = [...new Set(npcIds.map((value) => Number(value)).filter((value) => value > 0))];
  if (!db || normalizedNpcIds.length === 0) {
    return new Map<number, { name: string; zones: ZoneLink[] }>();
  }

  const [nameRows, liveZoneRows, manualZoneLinksByNpcId, lootChestZoneLinksByNpcId] = await Promise.all([
    sql<{ id: number; name: string }>`
      select id, name
      from npc_types
      where id in (${sql.join(normalizedNpcIds.map((value) => sql`${value}`), sql`, `)})
    `.execute(db),
    sql<{ id: number; short_name: string; long_name: string }>`
      select distinct nt.id, ps.zone as short_name, ps.long_name
      from npc_types nt
      left join spawnentry se on se.npcID = nt.id
      left join spawngroup sg on sg.id = se.spawngroupID
      left join ${publicEnabledSpawnSubquery("ps")} on ps.spawngroupID = sg.id
      where nt.id in (${sql.join(normalizedNpcIds.map((value) => sql`${value}`), sql`, `)})
      order by ps.long_name asc
    `.execute(db),
    getManualNpcZoneLinksByNpcId(normalizedNpcIds),
    getLootChestZoneLinksBySourceNpcId(normalizedNpcIds)
  ]);

  const liveZoneLinksByNpcId = new Map<number, ZoneLink[]>();

  for (const row of liveZoneRows.rows) {
    if (!row.short_name || !row.long_name) {
      continue;
    }

    if (!liveZoneLinksByNpcId.has(row.id)) {
      liveZoneLinksByNpcId.set(row.id, []);
    }

    liveZoneLinksByNpcId.get(row.id)?.push({
      shortName: row.short_name,
      longName: row.long_name,
      href: `/zones/${row.short_name}`
    });
  }

  const metadataByNpcId = new Map<number, { name: string; zones: ZoneLink[] }>();

  for (const row of nameRows.rows) {
    metadataByNpcId.set(row.id, {
      name: row.name,
      zones: mergeZoneLinks(
        liveZoneLinksByNpcId.get(row.id) ?? [],
        manualZoneLinksByNpcId.get(row.id) ?? [],
        lootChestZoneLinksByNpcId.get(row.id) ?? []
      )
    });
  }

  return metadataByNpcId;
}

function decodeNpcSpecialAttacks(raw: string | null | undefined) {
  const names: Record<string, string> = {
    A: "Immune to melee",
    B: "Immune to magic",
    C: "Uncharmable",
    D: "Unfearable",
    E: "Enrage",
    F: "Flurry",
    f: "Immune to fleeing",
    I: "Unsnarable",
    M: "Unmezzable",
    N: "Unstunable",
    O: "Immune to melee except bane",
    Q: "Quadruple Attack",
    R: "Rampage",
    S: "Summon",
    T: "Triple Attack",
    U: "Unslowable",
    W: "Immune to melee except magical"
  };

  return [...new Set(String(raw ?? "").split("").map((flag) => names[flag]).filter(Boolean))];
}

async function spellNamesById(ids: number[]) {
  if (!db || ids.length === 0) {
    return new Map<number, string>();
  }

  const uniqueIds = [...new Set(ids.filter((id) => id > 0 && id < 65535))];
  if (uniqueIds.length === 0) {
    return new Map<number, string>();
  }

  const rows = await sql<{ id: number; name: string }>`
    select id, name
    from spells_new
    where id in (${sql.join(uniqueIds)})
  `.execute(db);

  return new Map(rows.rows.map((row) => [row.id, row.name]));
}

async function itemNamesById(ids: number[]) {
  if (!db || ids.length === 0) {
    return new Map<number, string>();
  }

  const uniqueIds = [...new Set(ids.filter((id) => id > 0))];
  if (uniqueIds.length === 0) {
    return new Map<number, string>();
  }

  const rows = await sql<{ id: number; name: string }>`
    select id, Name as name
    from items
    where id in (${sql.join(uniqueIds)})
  `.execute(db);

  return new Map(rows.rows.map((row) => [row.id, row.name]));
}

async function spellGroupNamesById(ids: number[]) {
  if (!db || ids.length === 0) {
    return new Map<number, string>();
  }

  const uniqueIds = [...new Set(ids.filter((id) => id > 0))];
  if (uniqueIds.length === 0) {
    return new Map<number, string>();
  }

  const rows = await sql<{ spellgroup: number; name: string }>`
    select s.spellgroup, s.name
    from spells_new s
    join (
      select spellgroup, min(id) as id
      from spells_new
      where spellgroup in (${sql.join(uniqueIds)})
      group by spellgroup
    ) first_spell on first_spell.spellgroup = s.spellgroup and first_spell.id = s.id
  `.execute(db);

  return new Map(rows.rows.map((row) => [row.spellgroup, row.name]));
}

function mapItemRowToSummary(row: ItemSearchRow): ItemSummary {
  return {
    id: row.id,
    name: row.name,
    icon: String(row.icon ?? 0),
    type: formatItemType(row.itemclass, row.itemtype, row.damage),
    slot: formatSlotMask(row.slots, row.itemclass),
    classes: decodeClassMask(row.classes),
    races: decodePlayableRaceMask(row.races),
    tradeable: isTradeableItem(row.nodrop),
    levelRequired: Number(row.reqlevel ?? 0),
    zone: row.source?.trim() || "Various",
    ac: Number(row.ac ?? 0),
    hp: Number(row.hp ?? 0),
    mana: Number(row.mana ?? 0),
    damage: Number(row.damage ?? 0),
    delay: Number(row.delay ?? 0)
  };
}

function buildItemFilterClauses(filters: ItemFilters) {
  const clauses = [sql`1 = 1`];
  const effectiveRequiredLevelClause = sql`greatest(coalesce(reqlevel, 0), 1)`;

  if (typeof filters.tradeable === "boolean") {
    clauses.push(filters.tradeable ? sql`coalesce(nodrop, 0) <> 0` : sql`coalesce(nodrop, 0) = 0`);
  }

  if (filters.minLevel) {
    clauses.push(sql`${effectiveRequiredLevelClause} >= ${filters.minLevel}`);
  }

  if (filters.maxLevel) {
    clauses.push(sql`${effectiveRequiredLevelClause} <= ${filters.maxLevel}`);
  }

  const classMask = classMaskForFilter(filters.classNames);
  if (classMask) {
    clauses.push(sql`(classes <= 0 or classes >= 65535 or (classes & ${classMask}) <> 0)`);
  }

  const raceMask = raceMaskForFilter(filters.races);
  if (raceMask) {
    clauses.push(sql`(races <= 0 or races >= 65535 or (races & ${raceMask}) <> 0)`);
  }

  if (filters.slots?.length) {
    const includesInventory = filters.slots.some((slot) => slot.toLowerCase() === "inventory");
    const wornSlots = filters.slots.filter((slot) => slot.toLowerCase() !== "inventory");
    const slotMask = slotMaskForFilter(wornSlots);

    if (includesInventory && slotMask) {
      clauses.push(sql`((itemclass <> 0 or slots = 0) or (itemclass = 0 and (slots & ${slotMask}) <> 0))`);
    } else if (includesInventory) {
      clauses.push(sql`(itemclass <> 0 or slots = 0)`);
    } else if (slotMask) {
      clauses.push(sql`itemclass = 0 and (slots & ${slotMask}) <> 0`);
    }
  }

  const typeClause = typeClauseForFilter(filters.type);
  if (typeClause) {
    clauses.push(typeClause);
  }

  if (filters.source) {
    clauses.push(sql`coalesce(source, '') like ${like(filters.source)}`);
  }

  if (filters.minAc !== undefined) {
    clauses.push(sql`coalesce(ac, 0) >= ${filters.minAc}`);
  }

  if (filters.minHp !== undefined) {
    clauses.push(sql`coalesce(hp, 0) >= ${filters.minHp}`);
  }

  if (filters.minMana !== undefined) {
    clauses.push(sql`coalesce(mana, 0) >= ${filters.minMana}`);
  }

  if (filters.minDamage !== undefined) {
    clauses.push(sql`coalesce(damage, 0) >= ${filters.minDamage}`);
  }

  if (filters.maxDelay !== undefined) {
    clauses.push(sql`coalesce(delay, 0) <= ${filters.maxDelay}`);
  }

  if (filters.minStr !== undefined) clauses.push(sql`coalesce(astr, 0) >= ${filters.minStr}`);
  if (filters.minSta !== undefined) clauses.push(sql`coalesce(asta, 0) >= ${filters.minSta}`);
  if (filters.minAgi !== undefined) clauses.push(sql`coalesce(aagi, 0) >= ${filters.minAgi}`);
  if (filters.minDex !== undefined) clauses.push(sql`coalesce(adex, 0) >= ${filters.minDex}`);
  if (filters.minInt !== undefined) clauses.push(sql`coalesce(aint, 0) >= ${filters.minInt}`);
  if (filters.minWis !== undefined) clauses.push(sql`coalesce(awis, 0) >= ${filters.minWis}`);
  if (filters.minCha !== undefined) clauses.push(sql`coalesce(acha, 0) >= ${filters.minCha}`);
  if (filters.minMr !== undefined) clauses.push(sql`coalesce(mr, 0) >= ${filters.minMr}`);
  if (filters.minFr !== undefined) clauses.push(sql`coalesce(fr, 0) >= ${filters.minFr}`);
  if (filters.minCr !== undefined) clauses.push(sql`coalesce(cr, 0) >= ${filters.minCr}`);
  if (filters.minDr !== undefined) clauses.push(sql`coalesce(dr, 0) >= ${filters.minDr}`);
  if (filters.minPr !== undefined) clauses.push(sql`coalesce(pr, 0) >= ${filters.minPr}`);
  if (filters.minCorruption !== undefined) clauses.push(sql`coalesce(svcorruption, 0) >= ${filters.minCorruption}`);
  if (filters.minAttack !== undefined) clauses.push(sql`coalesce(attack, 0) >= ${filters.minAttack}`);
  if (filters.minHaste !== undefined) clauses.push(sql`coalesce(haste, 0) >= ${filters.minHaste}`);
  if (filters.minAccuracy !== undefined) clauses.push(sql`coalesce(accuracy, 0) >= ${filters.minAccuracy}`);
  if (filters.minSpellDamage !== undefined) clauses.push(sql`coalesce(spelldmg, 0) >= ${filters.minSpellDamage}`);
  if (filters.minHealAmount !== undefined) clauses.push(sql`coalesce(healamt, 0) >= ${filters.minHealAmount}`);

  return clauses;
}

async function fetchItemCandidateIds(filters: ItemFilters, limit: number) {
  if (!db) {
    return [];
  }

  const clauses = [...buildItemFilterClauses(filters)];
  const exactQueryId = parseExactNumericQueryId(filters.q);

  if (filters.q) {
    clauses.push(exactQueryId !== undefined ? sql`(Name like ${like(filters.q)} or i.id = ${exactQueryId})` : sql`Name like ${like(filters.q)}`);
  }

  const orderByClauses = filters.q
    ? [
        ...(exactQueryId !== undefined ? [sql`case when i.id = ${exactQueryId} then 0 else 1 end`] : []),
        sql`
          case
            when lower(Name) = ${filters.q.toLowerCase()} then 0
            when lower(Name) like ${likePrefix(filters.q.toLowerCase())} then 1
            else 2
          end
        `,
        sql`Name asc`
      ]
    : [sql`i.id asc`];

  const result = await sql<{ id: number }>`
    select i.id
    from items i
    where ${discoveredItemClause("i.id")}
      and ${sql.join(clauses, sql` and `)}
    order by ${sql.join(orderByClauses, sql`, `)}
    limit ${limit}
  `.execute(db);

  return result.rows.map((row) => row.id);
}

async function fetchItemsByIds(ids: number[]) {
  if (!db || ids.length === 0) {
    return [];
  }

  const rows = await sql<ItemSearchRow>`
    select i.id, i.Name as name, i.itemclass, i.itemtype, i.slots, i.classes, i.races, i.nodrop, i.reqlevel, i.damage, i.delay, i.source, i.ac, i.hp, i.mana,
           i.astr, i.asta, i.aagi, i.adex, i.aint, i.awis, i.acha, i.mr, i.fr, i.cr, i.dr, i.pr, i.svcorruption, i.attack, i.haste, i.accuracy, i.spelldmg, i.healamt, i.icon
    from items i
    where ${discoveredItemClause("i.id")}
      and i.id in (${sql.join(ids)})
  `.execute(db);

  const byId = new Map(rows.rows.map((row) => [row.id, mapItemRowToSummary(row)]));
  return ids.map((id) => byId.get(id)).filter((item): item is ItemSummary => Boolean(item));
}

function rankItemSearchResults(items: ItemSummary[], query?: string) {
  if (!query) {
    return items;
  }

  const loweredQuery = query.toLowerCase();
  const exactQueryId = parseExactNumericQueryId(query);

  const ranked = [...items];
  ranked.sort((left, right) => {
    if (exactQueryId !== undefined) {
      const leftIdScore = left.id === exactQueryId ? 0 : 1;
      const rightIdScore = right.id === exactQueryId ? 0 : 1;

      if (leftIdScore !== rightIdScore) {
        return leftIdScore - rightIdScore;
      }
    }

    const leftName = left.name.toLowerCase();
    const rightName = right.name.toLowerCase();
    const leftScore = leftName === loweredQuery ? 0 : leftName.startsWith(loweredQuery) ? 1 : 2;
    const rightScore = rightName === loweredQuery ? 0 : rightName.startsWith(loweredQuery) ? 1 : 2;

    if (leftScore !== rightScore) {
      return leftScore - rightScore;
    }

    return left.name.localeCompare(right.name);
  });

  return ranked;
}

function scoreSpellName(name: string, query: string) {
  const folded = foldApostrophes(name.toLowerCase());
  if (folded === query) return 0;
  if (folded.startsWith(query)) return 1;
  return folded.includes(query) ? 2 : 3;
}

function sortSpellResults(results: SpellSummary[], filters: SpellFilters) {
  const sorted = [...results];
  const nameQuery = foldApostrophes(filters.q?.trim().toLowerCase() ?? "");
  const exactQueryId = parseExactNumericQueryId(filters.q);

  sorted.sort((left, right) => {
    if (exactQueryId !== undefined) {
      const leftIdScore = left.id === exactQueryId ? 0 : 1;
      const rightIdScore = right.id === exactQueryId ? 0 : 1;

      if (leftIdScore !== rightIdScore) {
        return leftIdScore - rightIdScore;
      }
    }

    if (filters.className && left.level !== right.level) {
      return left.level - right.level;
    }

    // Casting messages are searched too, so list spells matched by name first.
    if (nameQuery) {
      const relevance = scoreSpellName(left.name, nameQuery) - scoreSpellName(right.name, nameQuery);
      if (relevance !== 0) return relevance;
    }

    return left.name.localeCompare(right.name);
  });

  return sorted;
}

export function getSourceMode() {
  return sourceMode;
}

export async function getCatalogStats(): Promise<CatalogStats> {
  requireDatabaseConnection();

  const result = await sql<{
    items: number;
    spells: number;
    npcs: number;
    zones: number;
    factions: number;
    recipes: number;
    pets: number;
  }>`
    select
      (select count(*) from items i where ${discoveredItemClause("i.id")}) as items,
      (select count(*) from spells_new) as spells,
      (
        select count(distinct nt.id)
        from npc_types nt
        join spawnentry se on se.npcID = nt.id
        join spawngroup sg on sg.id = se.spawngroupID
        join ${publicEnabledSpawnSubquery("ps")} on ps.spawngroupID = sg.id
        where ${sql.raw(trackableNpcCondition("nt"))}
      ) as npcs,
      (select count(*) from zone z where coalesce(z.version, 0) = 0 and coalesce(z.min_status, 0) <= ${publicZoneStatusCeiling}) as zones,
      (select count(*) from faction_list) as factions,
      (select count(*) from tradeskill_recipe where ${sql.raw(enabledRecipeCondition("tradeskill_recipe"))}) as recipes,
      (select count(*) from pets) as pets
  `.execute(db!);

  const row = result.rows[0];

  return {
    items: Number(row.items),
    spells: Number(row.spells),
    npcs: Number(row.npcs),
    zones: Number(row.zones),
    factions: Number(row.factions),
    recipes: Number(row.recipes),
    pets: Number(row.pets),
    tasks: 0
  };
}

export async function searchCatalog(query: string): Promise<SearchHit[]> {
  requireDatabaseConnection();
  const key = `search:${query.toLowerCase()}`;
  const loweredQuery = query.toLowerCase();
  const exactQueryId = parseExactNumericQueryId(query);
  const npcSearchPatterns = npcSearchTerms(query).map((term) => like(term));

  return cacheGetOrResolve(key, 60, async () => {
    const [itemRows, spellRows, npcHits, zoneRows, factionRows, recipeRows] = await Promise.all([
      sql<{ id: number; name: string; icon: number; itemclass: number; itemtype: number; slots: number; damage: number }>`
        select id, Name as name, icon, itemclass, itemtype, slots, damage
        from items i
        where ${discoveredItemClause("i.id")}
          and ${exactQueryId !== undefined ? sql`(Name like ${like(query)} or id = ${exactQueryId})` : sql`Name like ${like(query)}`}
        order by
          ${exactQueryId !== undefined ? sql`case when id = ${exactQueryId} then 0 else 1 end,` : sql``}
          case
            when lower(Name) = ${loweredQuery} then 0
            when lower(Name) like ${likePrefix(loweredQuery)} then 1
            else 2
          end,
          Name asc
        limit ${catalogSearchTypeLimit}
      `.execute(db!),
      sql<Record<string, unknown>>`
        select id, name, new_icon, skill, cast_on_you, classes1, classes2, classes3, classes4, classes5, classes6, classes7, classes8,
               classes9, classes10, classes11, classes12, classes13, classes14, classes15, classes16
        from spells_new
        where ${exactQueryId !== undefined ? sql`(name like ${like(query)} or id = ${exactQueryId})` : sql`name like ${like(query)}`}
        order by
          ${exactQueryId !== undefined ? sql`case when id = ${exactQueryId} then 0 else 1 end,` : sql``}
          case
            when lower(name) = ${loweredQuery} then 0
            when lower(name) like ${likePrefix(loweredQuery)} then 1
            else 2
          end,
          name asc
        limit ${catalogSearchTypeLimit}
      `.execute(db!),
      collectCatalogNpcHits(query, npcSearchPatterns),
      sql<{ zoneidnumber: number; short_name: string; long_name: string; expansion: number; min_level: number; max_level: number }>`
        select zoneidnumber, short_name, long_name, expansion, min_level, max_level
        from zone
        where coalesce(version, 0) = 0
          and coalesce(min_status, 0) <= ${publicZoneStatusCeiling}
          and (short_name like ${like(query)} or long_name like ${like(query)} ${exactQueryId !== undefined ? sql`or zoneidnumber = ${exactQueryId}` : sql``})
        order by ${exactQueryId !== undefined ? sql`case when zoneidnumber = ${exactQueryId} then 0 else 1 end,` : sql``} long_name asc
        limit ${catalogSearchTypeLimit}
      `.execute(db!),
      sql<{ id: number; name: string }>`
        select id, name
        from faction_list
        where name like ${like(query)} ${exactQueryId !== undefined ? sql`or id = ${exactQueryId}` : sql``}
        order by ${exactQueryId !== undefined ? sql`case when id = ${exactQueryId} then 0 else 1 end,` : sql``} ${nameRelevance(query)} name asc
        limit ${catalogSearchTypeLimit}
      `.execute(db!),
      sql<{ id: number; name: string; tradeskill: number; trivial: number }>`
        select id, name, tradeskill, trivial
        from tradeskill_recipe
        where (name like ${like(query)} ${exactQueryId !== undefined ? sql`or id = ${exactQueryId}` : sql``})
          and ${sql.raw(enabledRecipeCondition("tradeskill_recipe"))}
        order by ${exactQueryId !== undefined ? sql`case when id = ${exactQueryId} then 0 else 1 end,` : sql``} ${nameRelevance(query)} name asc
        limit ${catalogSearchTypeLimit}
      `.execute(db!)
    ]);
    const dbHits: SearchHit[] = [];
    const suggestedZoneLevels = zoneRows.rows.length > 0 ? await getSuggestedZoneLevels() : new Map<string, string>();

    for (const row of itemRows.rows) {
      dbHits.push({
        id: String(row.id),
        type: "item",
        title: row.name,
        href: `/items/${row.id}`,
        subtitle: `${formatItemType(row.itemclass, row.itemtype, row.damage)} • ${formatSlotMask(row.slots, row.itemclass)}`,
        tags: [],
        icon: String(row.icon ?? 0)
      });
    }

    for (const row of spellRows.rows) {
      const classes = spellClassesFromRow(row);
      const primaryClass = classes[0];
      dbHits.push({
        id: String(row.id),
        type: "spell",
        title: String(row.name),
        href: `/spells/${row.id}`,
        subtitle: String(row.cast_on_you || `${formatSpellSkill(Number(row.skill ?? 0))} spell`),
        tags: primaryClass ? [`${primaryClass.klass} ${primaryClass.level}`] : ["NPC only"],
        icon: String(row.new_icon ?? 0)
      });
    }

    dbHits.push(...npcHits);

    for (const row of zoneRows.rows) {
      dbHits.push({
        id: row.short_name,
        recordId: String(row.zoneidnumber),
        type: "zone",
        title: row.long_name,
        href: `/zones/${row.short_name}`,
        subtitle: `${formatZoneEra(row.short_name, row.expansion)} • Levels ${resolveZoneLevelRange(row.short_name, row.min_level, row.max_level, suggestedZoneLevels)}`,
        tags: []
      });
    }

    for (const row of factionRows.rows) {
      dbHits.push({
        id: String(row.id),
        type: "faction",
        title: row.name,
        href: `/factions/${row.id}`,
        subtitle: `Faction ${row.id}`,
        tags: []
      });
    }

    for (const row of recipeRows.rows) {
      dbHits.push({
        id: String(row.id),
        type: "recipe",
        title: row.name,
        href: `/recipes/${row.id}`,
        subtitle: `${formatTradeskill(row.tradeskill)} • Trivial ${row.trivial}`,
        tags: []
      });
    }

    return dbHits;
  });
}

export async function listItems(filters: ItemFilters = {}) {
  requireDatabaseConnection();
  const normalizedFilters = normalizeItemFilters(filters);
  const key = createItemSearchCacheKey(normalizedFilters);

  return cacheGetOrResolve(key, itemSearchCacheTtlSeconds, async () => {
    const candidateIds = await fetchItemCandidateIds(normalizedFilters, itemSearchLimit);
    const hydrated = await fetchItemsByIds(candidateIds);
    return rankItemSearchResults(
      hydrated.filter((item) => itemMatchesFilters(item, normalizedFilters)),
      normalizedFilters.q
    );
  });
}

export async function getItemAvailability(id: number): Promise<ItemAvailability> {
  requireDatabaseConnection();

  const result = await sql<{ item_exists: number; is_discovered: number }>`
    select
      exists(select 1 from items where id = ${id}) as item_exists,
      exists(
        select 1
        from items i
        where i.id = ${id}
          and ${discoveredItemClause("i.id")}
      ) as is_discovered
  `.execute(db!);

  const row = result.rows[0];

  if (!row || Number(row.item_exists ?? 0) === 0) {
    return "missing";
  }

  return Number(row.is_discovered ?? 0) !== 0 ? "available" : "undiscovered";
}

export async function getItemDetail(id: number): Promise<ItemDetail | undefined> {
  requireDatabaseConnection();

  return cacheGetOrResolve(`item-detail:${id}`, detailCacheTtlSeconds, async () => {
    const result = await sql<{
      id: number;
      name: string;
      itemclass: number;
      itemtype: number;
      slots: number;
      classes: number;
      races: number;
      nodrop: number;
      norent: number;
      attuneable: number;
      magic: number;
      artifactflag: number;
      summonedflag: number;
      questitemflag: number;
      tradeskills: number;
      nopet: number;
      potionbelt: number;
      evoitem: number;
      reqlevel: number;
      reclevel: number;
      damage: number;
      delay: number;
      item_range: number;
      attack: number;
      haste: number;
      hp: number;
      mana: number;
      endur: number;
      damageshield: number;
      dsmitigation: number;
      regen: number;
      manaregen: number;
      enduranceregen: number;
      spellshield: number;
      shielding: number;
      avoidance: number;
      accuracy: number;
      strikethrough: number;
      stunresist: number;
      dotshielding: number;
      ac: number;
      astr: number;
      asta: number;
      aagi: number;
      adex: number;
      aint: number;
      awis: number;
      acha: number;
      mr: number;
      fr: number;
      cr: number;
      dr: number;
      pr: number;
      svcorruption: number;
      heroic_str: number;
      heroic_sta: number;
      heroic_agi: number;
      heroic_dex: number;
      heroic_int: number;
      heroic_wis: number;
      heroic_cha: number;
      heroic_mr: number;
      heroic_fr: number;
      heroic_cr: number;
      heroic_dr: number;
      heroic_pr: number;
      heroic_svcorrup: number;
      healamt: number;
      spelldmg: number;
      clairvoyance: number;
      backstabdmg: number;
      elemdmgtype: number;
      elemdmgamt: number;
      banedmgamt: number;
      banedmgbody: number;
      banedmgraceamt: number;
      banedmgrace: number;
      skillmodtype: number;
      skillmodvalue: number;
      skillmodmax: number;
      extradmgskill: number;
      extradmgamt: number;
      bardtype: number;
      bardvalue: number;
      augslot1type: number;
      augslot1visible: number;
      augslot2type: number;
      augslot2visible: number;
      augslot3type: number;
      augslot3visible: number;
      augslot4type: number;
      augslot4visible: number;
      augslot5type: number;
      augslot5visible: number;
      augslot6type: number;
      augslot6visible: number;
      proceffect: number;
      proclevel2: number;
      procrate: number;
      worneffect: number;
      wornlevel: number;
      focuseffect: number;
      focuslevel: number;
      clickeffect: number;
      clicklevel2: number;
      clicktype: number;
      scrolleffect: number;
      loregroup: number;
      lore: string | null;
      source: string | null;
      size: number;
      weight: number;
      light: number;
      price: number;
      icon: number;
      }>`
      select id, Name as name, itemclass, itemtype, slots, classes, races, nodrop, norent, attuneable, magic,
             artifactflag, summonedflag, questitemflag, tradeskills, nopet, potionbelt, evoitem, reqlevel, reclevel,
             damage, delay, ${sql.raw("`range`")} as item_range, attack, haste, hp, mana, endur, damageshield, dsmitigation, regen, manaregen, enduranceregen,
             spellshield, shielding, avoidance, accuracy, strikethrough, stunresist, dotshielding, ac,
             astr, asta, aagi, adex, aint, awis, acha, mr, fr, cr, dr, pr, svcorruption,
             heroic_str, heroic_sta, heroic_agi, heroic_dex, heroic_int, heroic_wis, heroic_cha,
             heroic_mr, heroic_fr, heroic_cr, heroic_dr, heroic_pr, heroic_svcorrup,
             healamt, spelldmg, clairvoyance, backstabdmg,
             elemdmgtype, elemdmgamt, banedmgamt, banedmgbody, banedmgraceamt, banedmgrace,
             skillmodtype, skillmodvalue, skillmodmax, extradmgskill, extradmgamt, bardtype, bardvalue,
             augslot1type, augslot1visible, augslot2type, augslot2visible, augslot3type, augslot3visible,
             augslot4type, augslot4visible, augslot5type, augslot5visible, augslot6type, augslot6visible,
             proceffect, proclevel2, procrate, worneffect, wornlevel, focuseffect, focuslevel, clickeffect, clicklevel2, clicktype, scrolleffect,
             loregroup, lore, source, size, weight, light, price, icon
      from items i
      where i.id = ${id}
        and ${discoveredItemClause("i.id")}
    `.execute(db!);

    const row = result.rows[0];

    if (!row) return undefined;
    const mappedLootChestNpcIds = getLootChestNpcIds();

    const droppedByCandidateRowsPromise = sql<{
      id: number;
      name: string;
      multiplier: number;
      probability: number;
      chance: number;
    }>`
      select distinct nt.id, nt.name, lte.multiplier, lte.probability, lde.chance
      from lootdrop_entries lde
      join loottable_entries lte on lte.lootdrop_id = lde.lootdrop_id
      join npc_types nt on nt.loottable_id = lte.loottable_id
      where lde.item_id = ${id}
        and (
          ${sql.raw(trackableNpcCondition("nt"))}
          ${mappedLootChestNpcIds.length > 0
            ? sql`or nt.id in (${sql.join(mappedLootChestNpcIds.map((value) => sql`${value}`), sql`, `)})`
            : sql``}
        )
      order by nt.name asc
      limit 160
    `.execute(db!);

    const soldByRowsPromise = sql<{
      id: number;
      name: string;
      short_name: string;
      long_name: string;
    }>`
      select distinct
        nt.id,
        nt.name,
        ps.zone as short_name,
        ps.long_name
      from merchantlist ml
      join npc_types nt on nt.merchant_id = ml.merchantid
      join spawnentry se on se.npcID = nt.id
      join spawngroup sg on sg.id = se.spawngroupID
      join ${publicEnabledSpawnSubquery("ps")} on ps.spawngroupID = sg.id
      where ml.item = ${id}
        and ${sql.raw(trackableNpcCondition("nt"))}
        and ${sql.raw(merchantAvailabilityCondition("ml"))}
      order by ps.long_name asc, nt.name asc
      limit 160
    `.execute(db!);

    const recipeRowsPromise = sql<{ id: number; name: string }>`
      select distinct tr.id, tr.name
      from tradeskill_recipe_entries tre
      join tradeskill_recipe tr on tr.id = tre.recipe_id
      where tre.item_id = ${id}
        and ${sql.raw(enabledRecipeCondition("tr"))}
        and coalesce(tre.iscontainer, 0) = 0
        and coalesce(tre.successcount, 0) = 0
        and coalesce(tre.componentcount, 0) > 0
      order by tr.name asc
      limit 40
    `.execute(db!);

    const createdByRecipeRowsPromise = sql<{ id: number; name: string }>`
      select distinct tr.id, tr.name
      from tradeskill_recipe_entries tre
      join tradeskill_recipe tr on tr.id = tre.recipe_id
      where tre.item_id = ${id}
        and ${sql.raw(enabledRecipeCondition("tr"))}
        and coalesce(tre.iscontainer, 0) = 0
        and coalesce(tre.successcount, 0) > 0
      order by tr.name asc
      limit 40
    `.execute(db!);

    const effectNameMapPromise = spellNamesById([row.proceffect, row.worneffect, row.focuseffect, row.clickeffect, row.scrolleffect].map(Number));
    const craftedSpellRecipeRefsPromise = getCraftedSpellRecipeRefsForItem(id);
    const globalLootRowsPromise = sql<{ id: number }>`
      select distinct gl.id
      from global_loot gl
      join loottable_entries lte on lte.loottable_id = gl.loottable_id
      join lootdrop_entries lde on lde.lootdrop_id = lte.lootdrop_id
      where lde.item_id = ${id}
        and coalesce(gl.enabled, 1) = 1
        and ${sql.raw(enabledContentFlagsCondition("gl"))}
      limit 1
    `.execute(db!);

    const [droppedByCandidateRows, soldByRows, recipeRows, createdByRecipeRows, effectNameMap, craftedSpellRecipeRefs, globalLootRows] = await Promise.all([
      droppedByCandidateRowsPromise,
      soldByRowsPromise,
      recipeRowsPromise,
      createdByRecipeRowsPromise,
      effectNameMapPromise,
      craftedSpellRecipeRefsPromise,
      globalLootRowsPromise
    ]);
    const lootChestSourceNpcIdsByChestNpcId = getLootChestSourceNpcIdsByChestNpcId(droppedByCandidateRows.rows.map((entry) => entry.id));
    const effectiveLootOwnerIds = [
      ...new Set(
        droppedByCandidateRows.rows.flatMap((entry) => lootChestSourceNpcIdsByChestNpcId.get(entry.id) ?? [entry.id])
      )
    ];
    const npcDisplayMetadataByNpcId = await getNpcDisplayMetadataById(effectiveLootOwnerIds);

    const soldByEntries = Array.from(
      new Map(soldByRows.rows.map((entry) => [`${entry.id}:${entry.short_name}`, entry] as const)).values()
    );

    const droppedByEntries = new Map<
      string,
      {
        id: number;
        name: string;
        href: string;
        dropChance: number;
        multiplier: number;
        zone: ZoneLink;
      }
    >();

    for (const entry of droppedByCandidateRows.rows) {
      const effectiveNpcIds = lootChestSourceNpcIdsByChestNpcId.get(entry.id) ?? [entry.id];

      for (const effectiveNpcId of effectiveNpcIds) {
        const metadata = npcDisplayMetadataByNpcId.get(effectiveNpcId);
        const zones = metadata?.zones?.length
          ? metadata.zones
          : effectiveNpcId !== entry.id
            ? [{ shortName: "unknown", longName: "Unknown", href: "/zones" }]
            : [];

        for (const zone of zones) {
          const key = `${effectiveNpcId}:${zone.shortName}`;
          if (!droppedByEntries.has(key)) {
            droppedByEntries.set(key, {
              id: effectiveNpcId,
              name: formatNpcName(metadata?.name ?? entry.name),
              href: `/npcs/${effectiveNpcId}`,
              dropChance: (Number(entry.chance ?? 0) * Number(entry.probability ?? 0)) / 100,
              multiplier: Number(entry.multiplier ?? 1),
              zone
            });
          }
        }
      }
    }

    const droppedInZones = mergeZoneLinks(
      [...new Set([...droppedByEntries.values()].map((entry) => entry.zone.shortName))].map((shortName) => {
        const zone = [...droppedByEntries.values()].find((entry) => entry.zone.shortName === shortName)?.zone;
        return zone ?? { shortName, longName: shortName, href: `/zones/${shortName}` };
      })
    );

    const statDefinitions: Array<{
      label: string;
      section: ItemDetailStatSection;
      value: string | number | null | undefined;
      show?: boolean;
    }> = [
      { label: "AC", section: "primary", value: row.ac },
      { label: "HP", section: "primary", value: row.hp },
      { label: "Mana", section: "primary", value: row.mana },
      { label: "End", section: "primary", value: row.endur },
      { label: "Strength", section: "attributes", value: row.astr },
      { label: "Stamina", section: "attributes", value: row.asta },
      { label: "Agility", section: "attributes", value: row.aagi },
      { label: "Dexterity", section: "attributes", value: row.adex },
      { label: "Intelligence", section: "attributes", value: row.aint },
      { label: "Wisdom", section: "attributes", value: row.awis },
      { label: "Charisma", section: "attributes", value: row.acha },
      { label: "Magic Resist", section: "resists", value: row.mr },
      { label: "Fire Resist", section: "resists", value: row.fr },
      { label: "Cold Resist", section: "resists", value: row.cr },
      { label: "Disease Resist", section: "resists", value: row.dr },
      { label: "Poison Resist", section: "resists", value: row.pr },
      { label: "Corruption Resist", section: "resists", value: row.svcorruption },
      { label: "Heroic Strength", section: "heroics", value: row.heroic_str },
      { label: "Heroic Stamina", section: "heroics", value: row.heroic_sta },
      { label: "Heroic Agility", section: "heroics", value: row.heroic_agi },
      { label: "Heroic Dexterity", section: "heroics", value: row.heroic_dex },
      { label: "Heroic Intelligence", section: "heroics", value: row.heroic_int },
      { label: "Heroic Wisdom", section: "heroics", value: row.heroic_wis },
      { label: "Heroic Charisma", section: "heroics", value: row.heroic_cha },
      { label: "Heroic Magic Resist", section: "heroics", value: row.heroic_mr },
      { label: "Heroic Fire Resist", section: "heroics", value: row.heroic_fr },
      { label: "Heroic Cold Resist", section: "heroics", value: row.heroic_cr },
      { label: "Heroic Disease Resist", section: "heroics", value: row.heroic_dr },
      { label: "Heroic Poison Resist", section: "heroics", value: row.heroic_pr },
      { label: "Heroic Corruption Resist", section: "heroics", value: row.heroic_svcorrup },
      { label: "Attack", section: "offense", value: row.attack },
      { label: "Haste", section: "offense", value: row.haste ? `${row.haste}%` : 0 },
      { label: "Accuracy", section: "offense", value: row.accuracy },
      { label: "Strike Through", section: "offense", value: row.strikethrough ? `${row.strikethrough}%` : 0 },
      { label: "Backstab Damage", section: "offense", value: row.backstabdmg },
      {
        label: formatItemElementDamageLabel(row.elemdmgtype),
        section: "offense",
        value: Number(row.elemdmgamt ?? 0) !== 0 ? `${Number(row.elemdmgamt)}` : 0
      },
      {
        label: "Bane Damage",
        section: "offense",
        value:
          Number(row.banedmgamt ?? 0) !== 0
            ? `${Number(row.banedmgamt)}${formatBaneBodyType(row.banedmgbody) ? ` (${formatBaneBodyType(row.banedmgbody)})` : ""}`
            : 0
      },
      {
        label: "Bane Damage (Race)",
        section: "offense",
        value:
          Number(row.banedmgraceamt ?? 0) !== 0
            ? `${Number(row.banedmgraceamt)}${formatBaneRace(row.banedmgrace) ? ` (${formatBaneRace(row.banedmgrace)})` : ""}`
            : 0
      },
      {
        label: formatExtraDamageSkillType(row.extradmgskill) ? `${formatExtraDamageSkillType(row.extradmgskill)} Damage` : "Extra Damage",
        section: "offense",
        value: Number(row.extradmgamt ?? 0) !== 0 ? `+${Number(row.extradmgamt)}` : 0
      },
      { label: "Damage Shield", section: "defense", value: row.damageshield },
      { label: "Damage Shield Mitigation", section: "defense", value: row.dsmitigation },
      { label: "Shielding", section: "defense", value: row.shielding ? `${row.shielding}%` : 0 },
      { label: "Spell Shield", section: "defense", value: row.spellshield ? `${row.spellshield}%` : 0 },
      { label: "Avoidance", section: "defense", value: row.avoidance ? `${row.avoidance}%` : 0 },
      { label: "Stun Resist", section: "defense", value: row.stunresist ? `${row.stunresist}%` : 0 },
      { label: "DoT Shielding", section: "defense", value: row.dotshielding ? `${row.dotshielding}%` : 0 },
      { label: "HP Regen", section: "utility", value: row.regen },
      { label: "Mana Regen", section: "utility", value: row.manaregen },
      { label: "End Regen", section: "utility", value: row.enduranceregen },
      { label: "Heal Amount", section: "utility", value: row.healamt },
      { label: "Spell Damage", section: "utility", value: row.spelldmg },
      { label: "Clairvoyance", section: "utility", value: row.clairvoyance },
      {
        label: "Skill Mod",
        section: "utility",
        value: formatSkillModifierValue(row.skillmodvalue, row.skillmodtype) ?? 0
      },
      {
        label: "Bard Modifier",
        section: "utility",
        value:
          Number(row.bardvalue ?? 0) !== 0
            ? `${formatBardModifierType(row.bardtype) ?? "Instrument"}: ${Number(row.bardvalue)}`
            : 0
      }
    ];

    const stats: ItemDetailStat[] = statDefinitions
      .filter((definition) => definition.show !== false)
      .filter((definition) => {
        if (typeof definition.value === "string") {
          return definition.value.trim().length > 0 && definition.value !== "0";
        }

        return Number(definition.value) !== 0;
      })
      .map((definition) => ({
        label: definition.label,
        value: String(definition.value),
        section: definition.section
      }));

    const flags = formatItemFlags(row);

    const augmentSlots = Array.from({ length: 6 }, (_, index) => index + 1)
      .map((slot) => ({
        slot,
        type: Number(row[`augslot${slot}type` as keyof typeof row] ?? 0),
        visible: Number(row[`augslot${slot}visible` as keyof typeof row] ?? 0)
      }))
      .filter((entry) => entry.visible > 0 && entry.type > 0)
      .map(({ slot, type }) => ({ slot, type }));

    const buildEffect = (
      effectId: number | null | undefined,
      labelLevel: number | null | undefined,
      extra?: { chanceModifier?: number; castType?: string }
    ) => {
      const normalizedId = Number(effectId ?? 0);
      if (normalizedId <= 0 || normalizedId >= 65535) {
        return undefined;
      }

      return {
        id: normalizedId,
        name: effectNameMap.get(normalizedId) ?? `Spell ${normalizedId}`,
        href: `/spells/${normalizedId}`,
        level: Number(labelLevel ?? 0) > 0 ? Number(labelLevel) : undefined,
        chanceModifier: extra?.chanceModifier,
        castType: extra?.castType
      };
    };

    const coinValue = formatCoinValue(row.price);

    const usedInRecipes = [
      ...recipeRows.rows.map((entry) => ({ id: entry.id, name: entry.name, href: `/recipes/${entry.id}` })),
      ...craftedSpellRecipeRefs
    ].filter(
      (entry, index, entries) => entries.findIndex((candidate) => candidate.href === entry.href && candidate.name === entry.name) === index
    )
      .sort((left, right) => left.name.localeCompare(right.name) || left.href.localeCompare(right.href));

    const createdByRecipes = createdByRecipeRows.rows
      .map((entry) => ({ id: entry.id, name: entry.name, href: `/recipes/${entry.id}` }))
      .filter(
        (entry, index, entries) => entries.findIndex((candidate) => candidate.href === entry.href && candidate.name === entry.name) === index
      )
      .sort((left, right) => left.name.localeCompare(right.name) || left.id - right.id);

    const detail: ItemDetail = {
      id: row.id,
      name: row.name,
      icon: String(row.icon ?? 0),
      type: formatItemType(row.itemclass, row.itemtype, row.damage),
      slot: formatSlotMask(row.slots, row.itemclass),
      classes: decodeClassMask(row.classes),
      flags,
      globalDrop: globalLootRows.rows.length > 0,
      classDisplay: formatClassMask(row.classes),
      raceDisplay: formatRaceMask(row.races),
      slotDisplay: formatSlotList(row.slots, row.itemclass),
      size: formatSize(row.size),
      weight: formatWeight(row.weight),
      skill: formatSkill(row.itemtype, row.damage, row.itemclass),
      itemTypeLabel: formatItemTypeLabel(row.itemtype, row.damage, row.itemclass, row.light),
      tradeable: isTradeableItem(row.nodrop),
      levelRequired: Number(row.reqlevel ?? 0),
      recommendedLevel: Number(row.reclevel ?? 0),
      range: Number(row.item_range ?? 0),
      attack: Number(row.attack ?? 0),
      haste: Number(row.haste ?? 0),
      endurance: Number(row.endur ?? 0),
      hpRegen: Number(row.regen ?? 0),
      manaRegen: Number(row.manaregen ?? 0),
      enduranceRegen: Number(row.enduranceregen ?? 0),
      damageBonus: calculateDamageBonus(row.itemtype, row.damage, row.delay),
      coinValue,
      zone: droppedInZones[0]?.longName ?? (row.source?.trim() || "Various"),
      ac: Number(row.ac ?? 0),
      hp: Number(row.hp ?? 0),
      mana: Number(row.mana ?? 0),
      damage: Number(row.damage ?? 0),
      delay: Number(row.delay ?? 0),
      lore: row.lore?.trim() || "No lore text available.",
      augmentSlots,
      droppedInZones,
      combatEffect: buildEffect(row.proceffect, row.proclevel2, { chanceModifier: 100 + Number(row.procrate ?? 0) }),
      wornEffect: buildEffect(row.worneffect, row.wornlevel),
      focusEffect: buildEffect(row.focuseffect, row.focuslevel),
      clickEffect: buildEffect(row.clickeffect, row.clicklevel2, { castType: effectCastTypes[Number(row.clicktype ?? 0)] }),
      spellScrollEffect: buildEffect(row.scrolleffect, null),
      stats,
      droppedBy: [...droppedByEntries.values()].sort((left, right) => {
        const zoneSort = left.zone.longName.localeCompare(right.zone.longName);
        if (zoneSort !== 0) return zoneSort;
        return left.name.localeCompare(right.name);
      }),
      soldBy: soldByEntries.map((entry) => ({
        id: entry.id,
        name: entry.name,
        href: `/npcs/${entry.id}`,
        zone: {
          shortName: entry.short_name,
          longName: entry.long_name,
          href: `/zones/${entry.short_name}`
        }
      })),
      createdByRecipes,
      usedInRecipes
    };
    return detail;
  });
}

export async function listSpells(filters: SpellFilters = {}) {
  requireDatabaseConnection();

  return cacheGetOrResolve(listCacheKey("spells", filters), listCacheTtlSeconds, async () => {
    const clauses = [];
    const classId = classIdFromName(filters.className);
    const exactQueryId = parseExactNumericQueryId(filters.q);

    if (filters.q) {
      clauses.push(sql`
        (
          name like ${like(filters.q)}
          or cast_on_you like ${like(filters.q)}
          or cast_on_other like ${like(filters.q)}
          or you_cast like ${like(filters.q)}
          or spell_fades like ${like(filters.q)}
          ${exactQueryId !== undefined ? sql`or id = ${exactQueryId}` : sql``}
        )
      `);
    }

    if (classId > 0) {
      const classColumn = sql.raw(`classes${classId}`);
      clauses.push(sql`${classColumn} > 0 and ${classColumn} < 255 and ${classColumn} <= ${spellSearchLevelCap}`);

      if (filters.level) {
        if (filters.levelMode === "min") clauses.push(sql`${classColumn} >= ${filters.level}`);
        else if (filters.levelMode === "max") clauses.push(sql`${classColumn} <= ${filters.level}`);
        else clauses.push(sql`${classColumn} = ${filters.level}`);
      }
    } else if (filters.level) {
      const levelClauses = classNames.map((_, index) => {
        const classColumn = sql.raw(`classes${index + 1}`);
        if (filters.levelMode === "min") return sql`(${classColumn} >= ${filters.level} and ${classColumn} < 255 and ${classColumn} <= ${spellSearchLevelCap})`;
        if (filters.levelMode === "max") return sql`(${classColumn} > 0 and ${classColumn} <= ${filters.level} and ${classColumn} <= ${spellSearchLevelCap})`;
        return sql`(${classColumn} = ${filters.level} and ${classColumn} <= ${spellSearchLevelCap})`;
      });

      clauses.push(sql`(${sql.join(levelClauses, sql` or `)})`);
    } else if (!filters.q) {
      const publicLevelClauses = classNames.map((_, index) => {
        const classColumn = sql.raw(`classes${index + 1}`);
        return sql`(${classColumn} > 0 and ${classColumn} < 255 and ${classColumn} <= ${spellSearchLevelCap})`;
      });

      clauses.push(sql`(${sql.join(publicLevelClauses, sql` or `)})`);
    }

    const whereClause = clauses.length > 0 ? sql`where ${sql.join(clauses, sql` and `)}` : sql``;
    const orderByClauses = [
      ...(exactQueryId !== undefined ? [sql`case when id = ${exactQueryId} then 0 else 1 end`] : []),
      ...(classId > 0 ? [sql`${sql.raw(`classes${classId}`)} asc`] : []),
      ...(filters.q
        ? [
            sql`
              case
                when lower(name) = ${filters.q.toLowerCase()} then 0
                when lower(name) like ${likePrefix(filters.q.toLowerCase())} then 1
                when lower(name) like ${like(filters.q.toLowerCase())} then 2
                else 3
              end
            `
          ]
        : []),
      sql`name asc`
    ];
    const orderByClause = sql`order by ${sql.join(orderByClauses, sql`, `)}`;

    const rows = await sql<Record<string, unknown>>`
      select id, name, new_icon, skill, effectid1, effectid2, effectid3, effectid4, effectid5, effectid6, effectid7, effectid8, effectid9, effectid10, effectid11, effectid12,
             effect_base_value1, effect_base_value2, effect_base_value3, effect_base_value4, effect_base_value5, effect_base_value6,
             effect_base_value7, effect_base_value8, effect_base_value9, effect_base_value10, effect_base_value11, effect_base_value12,
             cast_on_you, cast_on_other, you_cast, spell_fades, mana, targettype, classes1, classes2, classes3, classes4, classes5, classes6, classes7, classes8,
             classes9, classes10, classes11, classes12, classes13, classes14, classes15, classes16
      from spells_new
      ${whereClause}
      ${orderByClause}
      limit ${resultLimits.spells}
    `.execute(db!);

    const results = rows.rows
      .map((row) => {
        const classes = spellClassesFromRow(row);
        const searchableClasses = classes.filter((entry) => entry.level <= spellSearchLevelCap);
        const enforcePublicLevelCap = !filters.q || Boolean(filters.className || filters.level);
        const visibleClasses = enforcePublicLevelCap ? searchableClasses : classes;
        const requestedLevel = filters.level;
        const matchesRequestedLevel = (level: number) =>
          !requestedLevel ||
          (filters.levelMode === "min" ? level >= requestedLevel : filters.levelMode === "max" ? level <= requestedLevel : level === requestedLevel);
        const primaryClass =
          visibleClasses.find(
            (entry) =>
              (!filters.className || includesFolded(entry.klass, filters.className)) && matchesRequestedLevel(entry.level)
          ) ?? visibleClasses[0];
        const noPlayerClasses = classes.length === 0;
        return {
          id: Number(row.id),
          name: String(row.name),
          icon: String(row.new_icon ?? 0),
          classes: visibleClasses.map((entry) => entry.klass),
          className: primaryClass?.klass ?? (noPlayerClasses ? "NPC only" : "Unknown"),
          classLevel: primaryClass ? `${primaryClass.klass} ${primaryClass.level}` : noPlayerClasses ? "NPC only" : "Unknown",
          level: primaryClass?.level ?? 0,
          skill: formatSpellSkill(Number(row.skill ?? 0)),
          effect: summarizeSpellEffects(row),
          mana: Number(row.mana ?? 0),
          target: formatTarget(Number(row.targettype ?? 0)),
          _allClassCount: classes.length,
          _visibleClassCount: visibleClasses.length,
          _enforcePublicLevelCap: enforcePublicLevelCap
        };
      })
      .filter((spell) => {
        if (spell._enforcePublicLevelCap) {
          if (spell._visibleClassCount === 0) return false;
          if (spell.level > spellSearchLevelCap) return false;
        }

        if (filters.className && !spell.classes.some((klass) => includesFolded(klass, filters.className))) return false;
        if (filters.level) {
          if (filters.levelMode === "min" && spell.level < filters.level) return false;
          else if (filters.levelMode === "max" && spell.level > filters.level) return false;
          else if ((!filters.levelMode || filters.levelMode === "exact") && spell.level !== filters.level) return false;
        }
        return true;
      })
      .map(({ _allClassCount: _discardedClassCount, _visibleClassCount: _discardedVisibleClassCount, _enforcePublicLevelCap: _discardedCapFlag, ...spell }) => spell);
    return sortSpellResults(results, filters);
  });
}

export async function getSpellDetail(id: number): Promise<SpellDetail | undefined> {
  requireDatabaseConnection();

  return cacheGetOrResolve(`spell-detail:${id}`, detailCacheTtlSeconds, async () => {
    const result = await sql<Record<string, unknown>>`
      select id, name, new_icon, skill, teleport_zone, mana, targettype, resisttype, cast_on_you, cast_on_other, you_cast, other_casts, spell_fades,
             cast_time, recovery_time, recast_time, \`range\`, aoerange, aemaxtargets, AEDuration, buffdurationformula, buffduration,
             uninterruptable, ResistDiff, HateAdded, bonushate,
             components1, component_counts1, components2, component_counts2, components3, component_counts3, components4, component_counts4,
             effectid1, effectid2, effectid3, effectid4, effectid5, effectid6, effectid7, effectid8, effectid9, effectid10, effectid11, effectid12,
             effect_base_value1, effect_base_value2, effect_base_value3, effect_base_value4, effect_base_value5, effect_base_value6,
             effect_base_value7, effect_base_value8, effect_base_value9, effect_base_value10, effect_base_value11, effect_base_value12,
             effect_limit_value1, effect_limit_value2, effect_limit_value3, effect_limit_value4, effect_limit_value5, effect_limit_value6,
             effect_limit_value7, effect_limit_value8, effect_limit_value9, effect_limit_value10, effect_limit_value11, effect_limit_value12,
             max1, max2, max3, max4, max5, max6, max7, max8, max9, max10, max11, max12,
             formula1, formula2, formula3, formula4, formula5, formula6, formula7, formula8, formula9, formula10, formula11, formula12,
             classes1, classes2, classes3, classes4, classes5, classes6, classes7, classes8,
             classes9, classes10, classes11, classes12, classes13, classes14, classes15, classes16
      from spells_new
      where id = ${id}
    `.execute(db!);

    const row = result.rows[0];

    if (!row) return undefined;

    const classes = spellClassesFromRow(row);
    const minimumLevel = classes.length > 0 ? Math.min(...classes.map((entry) => entry.level)) : 70;
    const componentIds = Array.from(
      new Set(
        Array.from({ length: 4 }, (_, index) => Number(row[`components${index + 1}`] ?? 0)).filter((componentId) => componentId > 0)
      )
    );
    const referencedSpellIds = Array.from(
      new Set(
        Array.from({ length: 12 }, (_, index) => {
          const slot = index + 1;
          const effectId = Number(row[`effectid${slot}`] ?? 0);
          const base = Number(row[`effect_base_value${slot}`] ?? 0);
          const limit = Number(row[`effect_limit_value${slot}`] ?? 0);
          return effectSpellIdFromValues(effectId, base, limit);
        }).filter((spellId) => spellId > 0)
      )
    );
    const referencedItemIds = Array.from(
      new Set(
        Array.from({ length: 12 }, (_, index) => {
          const slot = index + 1;
          const effectId = Number(row[`effectid${slot}`] ?? 0);
          const base = Number(row[`effect_base_value${slot}`] ?? 0);
          return effectItemIdFromValues(effectId, base);
        }).filter((itemId) => itemId > 0)
      )
    );
    const referencedSpellGroupIds = Array.from(
      new Set(
        Array.from({ length: 12 }, (_, index) => {
          const slot = index + 1;
          const effectId = Number(row[`effectid${slot}`] ?? 0);
          const base = Number(row[`effect_base_value${slot}`] ?? 0);
          return effectSpellGroupIdFromValues(effectId, base);
        }).filter((spellGroupId) => spellGroupId > 0)
      )
    );
    const [componentResult, itemSourceResult, referencedSpellNames, referencedItemNames, referencedSpellGroupNames] = await Promise.all([
      componentIds.length > 0
        ? sql<{ id: number; name: string }>`
            select i.id, i.Name as name
            from items i
            where ${discoveredItemClause("i.id")}
              and i.id in (${sql.join(componentIds)})
          `.execute(db!)
        : Promise.resolve({ rows: [] as Array<{ id: number; name: string }> }),
      sql<{ id: number; name: string; icon: number }>`
        select i.id, i.Name as name, i.icon
        from items i
        where ${discoveredItemClause("i.id")}
          and i.scrolleffect = ${id}
        order by i.Name asc
      `.execute(db!),
      spellNamesById(referencedSpellIds),
      itemNamesById(referencedItemIds),
      spellGroupNamesById(referencedSpellGroupIds)
    ]);

    const componentNames = new Map(componentResult.rows.map((entry) => [entry.id, entry.name]));
    const messages = [
      { label: "When you cast", text: normalizeText(String(row.you_cast ?? "")) },
      { label: "When others cast", text: normalizeText(String(row.other_casts ?? "")) },
      { label: "When cast on you", text: normalizeText(String(row.cast_on_you ?? "")) },
      { label: "When cast on other", text: normalizeText(String(row.cast_on_other ?? "")) },
      { label: "When fading", text: normalizeText(String(row.spell_fades ?? "")) }
    ].filter((entry): entry is { label: string; text: string } => Boolean(entry.text));

    return {
      id: Number(row.id),
      name: String(row.name),
      icon: String(row.new_icon ?? 0),
      classes: classes.map((entry) => entry.klass),
      className: classes[0]?.klass ?? "NPC",
      classLevel: classes[0] ? `${classes[0].klass} ${classes[0].level}` : "NPC only",
      level: classes.length > 0 ? Math.min(...classes.map((entry) => entry.level)) : 0,
      skill: formatSpellSkill(Number(row.skill ?? 0)),
      effect: summarizeSpellEffects(row),
      mana: Number(row.mana ?? 0),
      target: formatTarget(Number(row.targettype ?? 0)),
      description: messages[0]?.text ?? `${formatSpellSkill(Number(row.skill ?? 0))} spell`,
      classLevels: classes.map((entry) => ({ className: entry.klass, level: entry.level })),
      messages,
      castTime: formatMilliseconds(Number(row.cast_time ?? 0)),
      recoveryTime: formatMilliseconds(Number(row.recovery_time ?? 0)),
      recastTime: formatMilliseconds(Number(row.recast_time ?? 0)),
      range: Number(row.range ?? 0) > 0 ? String(row.range) : "0",
      duration: formatSpellDuration(row, minimumLevel),
      resist: formatResist(Number(row.resisttype ?? 255)),
      resistAdjust: Number(row.ResistDiff ?? 0),
      interruptible: Number(row.uninterruptable ?? 0) === 0,
      hateGenerated: Number(row.HateAdded ?? 0) + Number(row.bonushate ?? 0),
      aoeRange: Number(row.aoerange ?? 0),
      aoeMaxTargets: Number(row.aemaxtargets ?? 0),
      aoeDuration: Number(row.AEDuration ?? 0) >= 1000 ? formatMilliseconds(Number(row.AEDuration ?? 0)) : "Instant",
      reagents: Array.from({ length: 4 }, (_, index) => {
        const reagentId = Number(row[`components${index + 1}`] ?? 0);
        if (reagentId <= 0) {
          return undefined;
        }

        const reagentName = componentNames.get(reagentId);
        if (!reagentName) {
          return undefined;
        }

        return {
          id: reagentId,
          name: reagentName,
          count: Number(row[`component_counts${index + 1}`] ?? 1),
          href: `/items/${reagentId}`
        };
      }).filter((entry): entry is { id: number; name: string; count: number; href: string } => Boolean(entry)),
      effects: describeSpellEffects(row, {
        spellNames: referencedSpellNames,
        itemNames: referencedItemNames,
        spellGroupNames: referencedSpellGroupNames
      }),
      itemSources: itemSourceResult.rows.map((entry) => ({
        id: entry.id,
        name: entry.name,
        href: `/items/${entry.id}`,
        icon: String(entry.icon ?? 0)
      }))
    };
  });
}

export async function listNpcs(filters: NpcFilters = {}) {
  requireDatabaseConnection();

  return cacheGetOrResolve(listCacheKey("npcs", filters), listCacheTtlSeconds, async () => {
    const normalizedFilters: NpcFilters = {
      q: normalizeText(filters.q),
      zone: normalizeText(filters.zone),
      minLevel: normalizeNumber(filters.minLevel),
      maxLevel: normalizeNumber(filters.maxLevel),
      minHp: normalizeNumber(filters.minHp),
      maxHp: normalizeNumber(filters.maxHp),
      race: normalizeText(filters.race),
      className: normalizeText(filters.className),
      bodyType: normalizeText(filters.bodyType),
      named: typeof filters.named === "boolean" ? filters.named : undefined,
      merchant: typeof filters.merchant === "boolean" ? filters.merchant : undefined
    };
    const npcSearchPatterns = npcSearchTerms(normalizedFilters.q).map((term) => like(term));
    return collectNpcSummaries(normalizedFilters, npcSearchPatterns);
  });
}

export async function getNpcDetail(id: number): Promise<NpcDetail | undefined> {
  requireDatabaseConnection();

  return cacheGetOrResolve(`npc-detail:${id}`, detailCacheTtlSeconds, async () => {
    const result = await sql<{
      id: number;
      name: string;
      lastname: string | null;
      race: number;
      gender: number | null;
      texture: number | null;
      helmtexture: number | null;
      level: number;
      class: number;
      hp: number;
      mana: number;
      mindmg: number;
      maxdmg: number;
      npc_faction_id: number | null;
      npc_spells_id: number | null;
      loottable_id: number | null;
      merchant_id: number | null;
      npcspecialattks: string | null;
      attack_delay: number | null;
      zone_name: string | null;
      primary_faction_id: number | null;
      primary_faction_name: string | null;
    }>`
      select nt.id, nt.name, nt.lastname, nt.race, nt.gender, nt.texture, nt.helmtexture, nt.level, nt.class, nt.hp, nt.mana, nt.mindmg, nt.maxdmg,
             nt.npc_faction_id, nt.npc_spells_id, nt.loottable_id, nt.merchant_id, nt.npcspecialattks, nt.attack_delay,
             min(ps.long_name) as zone_name, fl.id as primary_faction_id, fl.name as primary_faction_name
      from npc_types nt
      left join npc_faction nf on nf.id = nt.npc_faction_id
      left join faction_list fl on fl.id = nf.primaryfaction
      left join spawnentry se on se.npcID = nt.id
      left join spawngroup sg on sg.id = se.spawngroupID
      left join ${publicEnabledSpawnSubquery("ps")} on ps.spawngroupID = sg.id
      where nt.id = ${id}
        and ${sql.raw(trackableNpcCondition("nt"))}
      group by nt.id, nt.name, nt.lastname, nt.race, nt.gender, nt.texture, nt.helmtexture, nt.level, nt.class, nt.hp, nt.mana, nt.mindmg, nt.maxdmg,
               nt.npc_faction_id, nt.npc_spells_id, nt.loottable_id, nt.merchant_id, nt.npcspecialattks, nt.attack_delay,
               fl.id, fl.name
    `.execute(db!);

    const row = result.rows[0];

    if (!row) return undefined;
    const attributedLootChestNpcIds = getLootChestNpcIdsForSourceNpcId(id);
    const attributedLootOwnerNpcIds = [...new Set([id, ...attributedLootChestNpcIds])];

    const [spellRows, attributedLootOwnerRows, sellRows, spawnZoneRows, factionRows, manualZoneLinksByNpcId, lootChestZoneLinksByNpcId] = await Promise.all([
      row.npc_spells_id
        ? sql<{ spellid: number; type: number; name: string; new_icon: number }>`
            select nse.spellid, nse.type, s.name, s.new_icon
            from npc_spells_entries nse
            join spells_new s on s.id = nse.spellid
            where nse.npc_spells_id = ${row.npc_spells_id}
              and nse.minlevel <= ${row.level}
              and nse.maxlevel >= ${row.level}
            order by nse.priority desc, s.name asc
          `.execute(db!)
        : Promise.resolve({ rows: [] as Array<{ spellid: number; type: number; name: string; new_icon: number }> }),
      attributedLootOwnerNpcIds.length > 0
        ? sql<{ id: number; loottable_id: number | null }>`
            select id, loottable_id
            from npc_types
            where id in (${sql.join(attributedLootOwnerNpcIds.map((value) => sql`${value}`), sql`, `)})
          `.execute(db!)
        : Promise.resolve({ rows: [] as Array<{ id: number; loottable_id: number | null }> }),
      row.merchant_id
        ? sql<{
            id: number;
            name: string;
            icon: number;
            price: number;
            ldonprice: number;
            is_discovered: number;
          }>`
            select i.id,
                   i.Name as name,
                   i.icon,
                   i.price,
                   i.ldonprice,
                   exists (
                     select 1
                     from discovered_items di
                     where di.item_id = i.id
                   ) as is_discovered
            from merchantlist ml
            join items i on i.id = ml.item
            where ml.merchantid = ${row.merchant_id}
              and ${sql.raw(merchantAvailabilityCondition("ml"))}
            order by ml.slot asc
          `.execute(db!)
        : Promise.resolve({
          rows: [] as Array<{
            id: number;
            name: string;
            icon: number;
            price: number;
            ldonprice: number;
            is_discovered: number;
          }>
        }),
      sql<{ short_name: string; long_name: string | null }>`
        select distinct ps.zone as short_name, ps.long_name
        from spawnentry se
        join spawngroup sg on sg.id = se.spawngroupID
        join ${publicEnabledSpawnSubquery("ps")} on ps.spawngroupID = sg.id
        where se.npcID = ${id}
        order by short_name asc
      `.execute(db!),
      row.npc_faction_id
        ? sql<{ id: number; name: string; value: number }>`
            select fl.id, fl.name, nfe.value
            from npc_faction_entries nfe
            join faction_list fl on fl.id = nfe.faction_id
            where nfe.npc_faction_id = ${row.npc_faction_id}
            order by nfe.value desc, fl.name asc
          `.execute(db!)
        : Promise.resolve({ rows: [] as Array<{ id: number; name: string; value: number }> }),
      getManualNpcZoneLinksByNpcId([id]),
      getLootChestZoneLinksBySourceNpcId([id])
    ]);

    const attributedLoottableIds = attributedLootOwnerRows.rows
      .map((entry) => Number(entry.loottable_id ?? 0))
      .filter((value) => value > 0);

    const dropRows = attributedLoottableIds.length > 0
      ? await sql<{
          lootdrop_id: number;
          probability: number;
          multiplier: number;
          mindrop: number;
          droplimit: number;
          item_id: number;
          chance: number;
          name: string;
          itemtype: number;
          icon: number;
        }>`
          select lte.lootdrop_id, lte.probability, lte.multiplier, lte.mindrop, lte.droplimit, lde.item_id, lde.chance,
                 i.Name as name, i.itemtype, i.icon
          from loottable_entries lte
          join lootdrop_entries lde on lde.lootdrop_id = lte.lootdrop_id
          join items i on i.id = lde.item_id
          where lte.loottable_id in (${sql.join(attributedLoottableIds.map((value) => sql`${value}`), sql`, `)})
            and ${discoveredItemClause("i.id")}
          order by lte.lootdrop_id asc, i.Name asc
        `.execute(db!)
      : {
          rows: [] as Array<{
            lootdrop_id: number;
            probability: number;
            multiplier: number;
            mindrop: number;
            droplimit: number;
            item_id: number;
            chance: number;
            name: string;
            itemtype: number;
            icon: number;
          }>
        };

    const spawnZones = mergeZoneLinks(
      spawnZoneRows.rows.map((entry) => ({
        shortName: entry.short_name,
        longName: entry.long_name ?? entry.short_name,
        href: `/zones/${entry.short_name}`
      })),
      manualZoneLinksByNpcId.get(id) ?? [],
      lootChestZoneLinksByNpcId.get(id) ?? []
    );

    if (spawnZones.length === 0) {
      return undefined;
    }

    const dropGroups = new Map<
      number,
      {
        lootdropId: number;
        probability: number;
        multiplier: number;
        minDrops: number;
        dropLimit: number;
        items: Array<{ id: number; name: string; href: string; type: string; icon: string; chance: number; globalChance: number }>;
      }
    >();

    for (const entry of dropRows.rows) {
      if (!dropGroups.has(entry.lootdrop_id)) {
        dropGroups.set(entry.lootdrop_id, {
          lootdropId: entry.lootdrop_id,
          probability: Number(entry.probability ?? 0),
          multiplier: Number(entry.multiplier ?? 1),
          minDrops: Number(entry.mindrop ?? 0),
          dropLimit: Number(entry.droplimit ?? 0),
          items: []
        });
      }

      dropGroups.get(entry.lootdrop_id)?.items.push({
        id: entry.item_id,
        name: entry.name,
        href: `/items/${entry.item_id}`,
        type: formatDetailedItemType(entry.itemtype),
        icon: String(entry.icon ?? 0),
        chance: Number(entry.chance ?? 0),
        globalChance: (Number(entry.chance ?? 0) * Number(entry.probability ?? 0)) / 100
      });
    }

    const detail: NpcDetail = {
      id: row.id,
      name: formatNpcName(row.name),
      fullName: [formatNpcName(row.name), normalizeText(row.lastname ?? "")].filter(Boolean).join(" "),
      appearance: {
        raceId: Number(row.race ?? 0),
        gender: Number(row.gender ?? 0),
        texture: Number(row.texture ?? 0),
        helmTexture: Number(row.helmtexture ?? 0)
      },
      race: formatRace(row.race),
      level: String(row.level),
      zone: summarizeZoneNames(spawnZones),
      named: isNamedNpcName(row.name),
      klass: formatNpcClass(row.class),
      hp: Number(row.hp ?? 0),
      mana: Number(row.mana ?? 0),
      damage: `${row.mindmg ?? 0} - ${row.maxdmg ?? 0}`,
      faction: row.primary_faction_name ?? "Unknown",
      mainFaction: row.primary_faction_id && row.primary_faction_name
        ? { id: row.primary_faction_id, name: row.primary_faction_name, href: `/factions/${row.primary_faction_id}` }
        : null,
      attackDelay: Number(row.attack_delay ?? 0),
      specialAttacks: decodeNpcSpecialAttacks(row.npcspecialattks),
      spells: spellRows.rows.map((entry) => ({
        id: entry.spellid,
        name: String(entry.name),
        href: `/spells/${entry.spellid}`,
        type: formatNpcSpellType(entry.type),
        icon: String(entry.new_icon ?? 0)
      })),
      drops: [...dropGroups.values()],
      sells: sellRows.rows.map((entry) => ({
        id: entry.id,
        name: entry.name,
        href: Number(entry.is_discovered ?? 0) !== 0 ? `/items/${entry.id}` : undefined,
        icon: String(entry.icon ?? 0),
        price: row.class === 61 ? `${entry.ldonprice ?? 0} points` : formatCoinString(entry.price),
        coinValue: row.class === 61 ? null : formatCoinValue(entry.price)
      })),
      spawnGroups: [],
      spawnZones,
      factionHits: {
        lowers: factionRows.rows
          .filter((entry) => Number(entry.value) < 0)
          .map((entry) => ({ id: entry.id, name: entry.name, href: `/factions/${entry.id}`, value: Number(entry.value) })),
        raises: factionRows.rows
          .filter((entry) => Number(entry.value) > 0)
          .map((entry) => ({ id: entry.id, name: entry.name, href: `/factions/${entry.id}`, value: Number(entry.value) }))
      }
    };
    return detail;
  });
}

/**
 * Most zone rows carry no level bounds, which formats as "All levels" and tells
 * the player nothing. Fall back to the band derived from the zone's own NPCs.
 */
function resolveZoneLevelRange(
  shortName: string,
  minLevel: number | null,
  maxLevel: number | null,
  suggestedLevels: Map<string, string>
) {
  const range = formatLevelRange(minLevel, maxLevel);
  return range === "All levels" ? suggestedLevels.get(shortName) ?? "—" : range;
}

async function getSuggestedZoneLevels() {
  const zones = await getZonesByLevel();
  return new Map(zones.filter((zone) => zone.suggestedLevel !== "Unknown").map((zone) => [zone.shortName, zone.suggestedLevel]));
}

export async function listZones(filters: ZoneFilters = {}) {
  requireDatabaseConnection();

  return cacheGetOrResolve(listCacheKey("zones", filters), detailCacheTtlSeconds, async () => {
    const rows = await sql<{ short_name: string; long_name: string; zoneidnumber: number; expansion: number; min_level: number; max_level: number; note: string | null; spawns: number }>`
      select z.short_name, z.long_name, z.zoneidnumber, z.expansion, z.min_level, z.max_level, z.note, count(s2.spawn2_id) as spawns
      from zone z
      left join ${publicEnabledSpawnSubquery("s2")} on s2.zone = z.short_name and s2.version = z.version
      where coalesce(z.version, 0) = 0
        and coalesce(z.min_status, 0) <= ${publicZoneStatusCeiling}
        and (z.short_name like ${like(filters.q)} or z.long_name like ${like(filters.q)})
      group by z.short_name, z.long_name, z.zoneidnumber, z.expansion, z.min_level, z.max_level, z.note
      order by z.long_name asc
    `.execute(db!);

    const suggestedLevels = await getSuggestedZoneLevels();

    return rows.rows
      .map((row) => ({
        id: row.zoneidnumber,
        shortName: row.short_name,
        longName: row.long_name,
        spawns: Number(row.spawns ?? 0),
        era: formatZoneEra(row.short_name, row.expansion),
        levelRange: resolveZoneLevelRange(row.short_name, row.min_level, row.max_level, suggestedLevels),
        population: row.note?.trim() || "Live zone data"
      }))
      .filter((zone) => matchesZoneEraFilter(zone, filters.era));
  });
}

export async function listZoneEras() {
  return getZoneEraLabels();
}

export async function listZoneEraBrowseDefinitions() {
  const zones = await listZones();

  return listZoneEraDefinitions()
    .map((definition, index) => {
      const zoneCount = zones.filter((zone) => matchesZoneEraFilter(zone, definition.label)).length;

      return {
        ...definition,
        enabled: zoneCount > 0,
        zoneCount,
        sortIndex: index
      };
    })
    .sort((left, right) => {
      if (left.enabled !== right.enabled) {
        return left.enabled ? -1 : 1;
      }

      return left.sortIndex - right.sortIndex;
    })
    .map(({ sortIndex: _sortIndex, ...definition }) => definition);
}

export async function getZonesByEra(era: string) {
  const all = await listZones();
  return all.filter((zone) => matchesZoneEraFilter(zone, era));
}

export async function getZonesByLevel() {
  requireDatabaseConnection();

  return cacheGetOrResolve("zones-by-level", detailCacheTtlSeconds, async () => {
    const rows = await sql<{
      zoneidnumber: number;
      short_name: string;
      long_name: string;
      expansion: number;
      hotzone: number;
      bucket: number | null;
      npc_count: number;
    }>`
      select
        z.zoneidnumber,
        z.short_name,
        z.long_name,
        z.expansion,
        z.hotzone,
        floor((nt.level - 1) / ${zoneLevelBandSize}) as bucket,
        count(distinct nt.id) as npc_count
      from zone z
      left join ${publicEnabledSpawnSubquery("s2")} on s2.zone = z.short_name and s2.version = z.version
      left join spawngroup sg on sg.id = s2.spawngroupID
      left join spawnentry se on se.spawngroupID = sg.id
      left join npc_types nt on nt.id = se.npcID
        and nt.level > 1
        and nt.level <= ${zoneLevelBandMaximum}
        and nt.race not in (127, 240)
        and ${sql.raw(trackableNpcCondition("nt"))}
      where coalesce(z.version, 0) = 0
        and coalesce(z.min_status, 0) <= ${publicZoneStatusCeiling}
      group by z.zoneidnumber, z.short_name, z.long_name, z.expansion, z.hotzone, bucket
      order by z.long_name asc, bucket asc
    `.execute(db!);

    const zonesById = new Map<number, ZoneByLevelSummary>();

    for (const row of rows.rows) {
      let zone = zonesById.get(row.zoneidnumber);
      if (!zone) {
        zone = {
          id: row.zoneidnumber,
          shortName: row.short_name,
          longName: row.long_name,
          era: formatZoneEra(row.short_name, row.expansion),
          hotzone: Number(row.hotzone ?? 0) > 0,
          suggestedLevel: "Unknown",
          bands: createZoneLevelBands(new Map())
        };
        zonesById.set(row.zoneidnumber, zone);
      }

      if (row.bucket === null) {
        continue;
      }

      const band = zone.bands[row.bucket];
      if (band) {
        band.npcCount = Number(row.npc_count ?? 0);
        band.isSignificant = band.npcCount >= zoneLevelBandSignificanceFloor;
      }
    }

    const zones = Array.from(zonesById.values()).map((zone) => ({
      ...zone,
      suggestedLevel: calculateSuggestedZoneLevel(zone.bands)
    }));

    zones.sort((left, right) => {
      const sortDelta = sortValueForZoneLevelBands(left.bands) - sortValueForZoneLevelBands(right.bands);
      if (sortDelta !== 0) return sortDelta;
      return left.longName.localeCompare(right.longName);
    });

    return zones;
  });
}

export async function getZoneDetail(shortName: string): Promise<ZoneDetail | undefined> {
  requireDatabaseConnection();

  return cacheGetOrResolve(`zone-detail:${shortName.toLowerCase()}`, detailCacheTtlSeconds, async () => {
    const result = await sql<{
      short_name: string;
      long_name: string;
      zoneidnumber: number;
      version: number;
      expansion: number;
      min_level: number;
      max_level: number;
      note: string | null;
      safe_x: number;
      safe_y: number;
      safe_z: number;
      hotzone: number;
      canbind: number;
      canlevitate: number;
      castoutdoor: number;
    }>`
      select short_name, long_name, zoneidnumber, version, expansion, min_level, max_level, note, safe_x, safe_y, safe_z,
             hotzone, canbind, canlevitate, castoutdoor
      from zone
      where short_name = ${shortName}
        and version = 0
        and coalesce(min_status, 0) <= ${publicZoneStatusCeiling}
      limit 1
    `.execute(db!);

    const zone = result.rows[0];

    if (!zone) return undefined;

    const spawnVersions = [...new Set([Number(zone.version ?? 0), -1])];
    const manualNpcIdsForZone = getManualNpcIdsForZone(shortName);
    const lootChestSourceNpcIdsForZone = getLootChestSourceNpcIdsForZoneShortName(shortName);

    const [bestiaryRows, itemRows, forageRows, spawnLocationRows, spawnEntryRows, craftingObjectRows, manualBestiaryRows, manualItemRows, lootChestZoneBestiaryRows] = await Promise.all([
      sql<{
        id: number;
        raw_name: string;
        min_level: number;
        max_level: number;
        race: number;
        class: number;
        variants: number;
      }>`
        select min(nt.id) as id,
               nt.name as raw_name,
               min(nt.level) as min_level,
               max(coalesce(nullif(nt.maxlevel, 0), nt.level)) as max_level,
               min(nt.race) as race,
               min(nt.class) as class,
               count(distinct nt.id) as variants
        from npc_types nt
        join spawnentry se on se.npcID = nt.id
        join spawngroup sg on sg.id = se.spawngroupID
        join ${publicEnabledSpawnSubquery("s2")} on s2.spawngroupID = sg.id
        where s2.zone = ${shortName}
          and s2.version in (${sql.join(spawnVersions.map((value) => sql`${value}`), sql`, `)})
          and ${sql.raw(trackableNpcCondition("nt"))}
          and nt.race not in (127, 240)
        group by nt.name
        order by nt.name asc
      `.execute(db!),
      sql<{
        id: number;
        name: string;
        icon: number;
        itemclass: number;
        itemtype: number;
        damage: number;
      }>`
        select distinct i.id, i.Name as name, i.icon, i.itemclass, i.itemtype, i.damage
        from items i
        join lootdrop_entries lde on lde.item_id = i.id
        join loottable_entries lte on lte.lootdrop_id = lde.lootdrop_id
        join npc_types nt on nt.loottable_id = lte.loottable_id
        join spawnentry se on se.npcID = nt.id
        join spawngroup sg on sg.id = se.spawngroupID
        join ${publicEnabledSpawnSubquery("s2")} on s2.spawngroupID = sg.id
        where s2.zone = ${shortName}
          and s2.version in (${sql.join(spawnVersions.map((value) => sql`${value}`), sql`, `)})
          and ${sql.raw(trackableNpcCondition("nt"))}
          and ${discoveredItemClause("i.id")}
          and nt.class not in (${sql.join(merchantNpcClasses.map((value) => sql`${value}`), sql`, `)})
        order by i.Name asc
      `.execute(db!),
      sql<{
        id: number;
        name: string;
        icon: number;
        level: number;
        chance: number;
      }>`
        select i.id,
               i.Name as name,
               i.icon,
               max(f.level) as level,
               max(f.chance) as chance
        from forage f
        join zone z on z.zoneidnumber = f.zoneid and z.version = 0
        join items i on i.id = f.Itemid
        where z.short_name = ${shortName}
          and coalesce(z.min_status, 0) <= ${publicZoneStatusCeiling}
          and ${discoveredItemClause("i.id")}
        group by i.id, i.Name, i.icon
        order by i.Name asc
      `.execute(db!),
      sql<{
        id: number;
        name: string;
        x: number;
        y: number;
        z: number;
        respawntime: number;
      }>`
        select sg.id, sg.name, s2.x, s2.y, s2.z, s2.respawntime
        from ${publicEnabledSpawnSubquery("s2")}
        join spawngroup sg on sg.id = s2.spawngroupID
        where s2.zone = ${shortName}
          and s2.version in (${sql.join(spawnVersions.map((value) => sql`${value}`), sql`, `)})
        order by sg.name asc, s2.spawn2_id asc
      `.execute(db!),
      sql<{
        spawngroupID: number;
        id: number;
        name: string;
        chance: number;
      }>`
        select distinct se.spawngroupID, nt.id, nt.name, se.chance
        from spawnentry se
        join npc_types nt on nt.id = se.npcID
        join ${publicEnabledSpawnSubquery("s2")} on s2.spawngroupID = se.spawngroupID
        where s2.zone = ${shortName}
          and s2.version in (${sql.join(spawnVersions.map((value) => sql`${value}`), sql`, `)})
          and ${sql.raw(trackableNpcCondition("nt"))}
        order by se.spawngroupID asc, nt.name asc
      `.execute(db!),
      sql<{
        id: number;
        type: number;
        version: number;
        display_name: string | null;
        objectname: string | null;
      }>`
        select o.id, o.type, o.version, o.display_name, o.objectname
        from object o
        where o.zoneid = ${zone.zoneidnumber}
          and ${sql.raw(enabledContentFlagsCondition("o"))}
          and o.type in (${sql.join(zoneCraftingObjectTypes.map((value) => sql`${value}`), sql`, `)})
        order by o.version asc, o.id asc
      `.execute(db!),
      manualNpcIdsForZone.length > 0
        ? sql<{
            id: number;
            raw_name: string;
            min_level: number;
            max_level: number;
            race: number;
            class: number;
            variants: number;
          }>`
            select nt.id,
                   nt.name as raw_name,
                   nt.level as min_level,
                   coalesce(nullif(nt.maxlevel, 0), nt.level) as max_level,
                   nt.race,
                   nt.class,
                   1 as variants
            from npc_types nt
            where nt.id in (${sql.join(manualNpcIdsForZone.map((value) => sql`${value}`), sql`, `)})
              and ${sql.raw(trackableNpcCondition("nt"))}
              and nt.race not in (127, 240)
            order by nt.name asc
          `.execute(db!)
        : Promise.resolve({
            rows: [] as Array<{
              id: number;
              raw_name: string;
              min_level: number;
              max_level: number;
              race: number;
              class: number;
              variants: number;
            }>
          }),
      manualNpcIdsForZone.length > 0
        ? sql<{
            id: number;
            name: string;
            icon: number;
            itemclass: number;
            itemtype: number;
            damage: number;
          }>`
            select distinct i.id, i.Name as name, i.icon, i.itemclass, i.itemtype, i.damage
            from items i
            join lootdrop_entries lde on lde.item_id = i.id
            join loottable_entries lte on lte.lootdrop_id = lde.lootdrop_id
            join npc_types nt on nt.loottable_id = lte.loottable_id
            where nt.id in (${sql.join(manualNpcIdsForZone.map((value) => sql`${value}`), sql`, `)})
              and ${sql.raw(trackableNpcCondition("nt"))}
              and ${discoveredItemClause("i.id")}
              and nt.class not in (${sql.join(merchantNpcClasses.map((value) => sql`${value}`), sql`, `)})
            order by i.Name asc
          `.execute(db!)
        : Promise.resolve({
            rows: [] as Array<{
              id: number;
              name: string;
              icon: number;
              itemclass: number;
              itemtype: number;
              damage: number;
            }>
          }),
      lootChestSourceNpcIdsForZone.length > 0
        ? sql<{
            id: number;
            raw_name: string;
            min_level: number;
            max_level: number;
            race: number;
            class: number;
            variants: number;
          }>`
            select nt.id,
                   nt.name as raw_name,
                   nt.level as min_level,
                   coalesce(nullif(nt.maxlevel, 0), nt.level) as max_level,
                   nt.race,
                   nt.class,
                   1 as variants
            from npc_types nt
            where nt.id in (${sql.join(lootChestSourceNpcIdsForZone.map((value) => sql`${value}`), sql`, `)})
              and ${sql.raw(trackableNpcCondition("nt"))}
              and nt.race not in (127, 240)
            order by nt.name asc
          `.execute(db!)
        : Promise.resolve({
            rows: [] as Array<{
              id: number;
              raw_name: string;
              min_level: number;
              max_level: number;
              race: number;
              class: number;
              variants: number;
            }>
          })
    ]);

    const bestiary = Array.from(
      new Map(
        [...bestiaryRows.rows, ...manualBestiaryRows.rows, ...lootChestZoneBestiaryRows.rows]
          .map((row) => {
            const name = formatNpcName(row.raw_name);

            return [
              `${row.id}:${name}`,
              {
                id: row.id,
                name,
                href: `/npcs/${row.id}`,
                levelRange: formatLevelRange(row.min_level, row.max_level),
                race: formatRace(row.race),
                klass: formatNpcClass(row.class),
                classification: formatNpcClassification(row.raw_name),
                named: isNamedNpcName(name),
                variants: Number(row.variants ?? 1)
              }
            ] as const;
          })
          .filter(([, entry]) => entry.name.length > 0)
      ).values()
    );

    const encounterLevels = [...bestiaryRows.rows, ...manualBestiaryRows.rows, ...lootChestZoneBestiaryRows.rows].flatMap((row) => {
      const levels = [Number(row.min_level ?? 0), Number(row.max_level ?? 0)].filter((value) => value > 0);
      return levels;
    });
    const encounterRange =
      encounterLevels.length > 0
        ? formatLevelRange(Math.min(...encounterLevels), Math.max(...encounterLevels))
        : formatLevelRange(zone.min_level, zone.max_level);

    const recommendedRange = formatLevelRange(zone.min_level, zone.max_level);
    const displayRange = recommendedRange === "All levels" ? encounterRange : recommendedRange;

    const activeNamedNpcNames = new Set(
      [
        ...spawnEntryRows.rows
          .filter((row) => Number(row.chance ?? 0) > 0)
          .map((row) => formatNpcName(row.name))
          .filter(Boolean),
        ...manualBestiaryRows.rows
          .map((row) => formatNpcName(row.raw_name))
          .filter((name) => Boolean(name) && isNamedNpcName(name)),
        ...lootChestZoneBestiaryRows.rows
          .map((row) => formatNpcName(row.raw_name))
          .filter((name) => Boolean(name) && isNamedNpcName(name))
      ]
    );

    const namedNpcs = bestiary
      .filter((entry) => entry.named && activeNamedNpcNames.has(entry.name))
      .map((entry) => ({ id: entry.id, name: entry.name, href: entry.href }));

    const attributedLootChestNpcIdsForZone = getLootChestNpcIdsForSourceNpcIds([
        ...new Set([
          ...spawnEntryRows.rows.map((row) => row.id),
          ...manualBestiaryRows.rows.map((row) => row.id),
          ...lootChestZoneBestiaryRows.rows.map((row) => row.id)
        ])
      ]);
    const attributedLootChestItemRows = attributedLootChestNpcIdsForZone.length > 0
      ? await sql<{
          id: number;
          name: string;
          icon: number;
          itemclass: number;
          itemtype: number;
          damage: number;
        }>`
          select distinct i.id, i.Name as name, i.icon, i.itemclass, i.itemtype, i.damage
          from items i
          join lootdrop_entries lde on lde.item_id = i.id
          join loottable_entries lte on lte.lootdrop_id = lde.lootdrop_id
          join npc_types nt on nt.loottable_id = lte.loottable_id
          where nt.id in (${sql.join(attributedLootChestNpcIdsForZone.map((value) => sql`${value}`), sql`, `)})
            and ${discoveredItemClause("i.id")}
            and nt.class not in (${sql.join(merchantNpcClasses.map((value) => sql`${value}`), sql`, `)})
          order by i.Name asc
        `.execute(db!)
      : {
          rows: [] as Array<{
            id: number;
            name: string;
            icon: number;
            itemclass: number;
            itemtype: number;
            damage: number;
          }>
        };

    const itemDrops = Array.from(
      new Map(
        [...itemRows.rows, ...manualItemRows.rows, ...attributedLootChestItemRows.rows].map((row) => [
          row.id,
          {
            id: row.id,
            name: row.name,
            href: `/items/${row.id}`,
            icon: String(row.icon ?? ""),
            type: formatDetailedItemType(row.itemtype ?? row.itemclass)
          }
        ])
      ).values()
    );

    const forage = forageRows.rows.map((row) => ({
      id: row.id,
      name: row.name,
      href: `/items/${row.id}`,
      icon: String(row.icon ?? ""),
      chance: Number(row.chance ?? 0),
      skill: Number(row.level ?? 0)
    }));

    const preferredCraftingObjectRows = craftingObjectRows.rows.filter((row) =>
      spawnVersions.includes(Number(row.version ?? 0))
    );
    const effectiveCraftingObjectRows =
      preferredCraftingObjectRows.length > 0 ? preferredCraftingObjectRows : craftingObjectRows.rows;

    const craftingServiceMap = new Map<string, ZoneCraftingService>();

    for (const row of effectiveCraftingObjectRows) {
      const service = resolveZoneCraftingService(row.type, row.display_name, row.objectname);
      if (!service) continue;

      const existing = craftingServiceMap.get(service.slug);
      if (existing) {
        existing.count += 1;
      } else {
        craftingServiceMap.set(service.slug, { ...service, count: 1 });
      }
    }

    const craftingServices = [...craftingServiceMap.values()].sort((left, right) => {
      const leftRank = zoneCraftingServiceRank.get(left.label) ?? Number.MAX_SAFE_INTEGER;
      const rightRank = zoneCraftingServiceRank.get(right.label) ?? Number.MAX_SAFE_INTEGER;
      if (leftRank !== rightRank) return leftRank - rightRank;
      return left.label.localeCompare(right.label);
    });

    const spawnGroupMap = new Map<number, SpawnGroupDetail>();

    for (const row of spawnLocationRows.rows) {
      if (!spawnGroupMap.has(row.id)) {
        spawnGroupMap.set(row.id, {
          id: row.id,
          name: row.name,
          zone: { shortName: zone.short_name, longName: zone.long_name, href: `/zones/${zone.short_name}` },
          respawn: formatSeconds(Number(row.respawntime ?? 0)),
          locations: [],
          entries: []
        });
      }

      const group = spawnGroupMap.get(row.id);
      const location = `${Math.round(Number(row.y ?? 0))} / ${Math.round(Number(row.x ?? 0))} / ${Math.round(Number(row.z ?? 0))}`;
      if (group && !group.locations.includes(location)) {
        group.locations.push(location);
      }
    }

    for (const row of spawnEntryRows.rows) {
      const group = spawnGroupMap.get(row.spawngroupID);
      if (!group) continue;

      if (!group.entries.some((entry) => entry.id === row.id)) {
        group.entries.push({
          id: row.id,
          name: formatNpcName(row.name),
          chance: `${Number(row.chance ?? 0)}%`,
          href: `/npcs/${row.id}`
        });
      }
    }

    const spawnGroups = [...spawnGroupMap.values()];
    const rules = [
      Number(zone.canbind ?? 0) > 0 ? "Binding allowed" : "No binding",
      Number(zone.canlevitate ?? 0) > 0 ? "Levitate allowed" : "Levitate blocked",
      Number(zone.castoutdoor ?? 0) > 0 ? "Outdoor casting" : "Indoor casting rules"
    ];
    if (Number(zone.hotzone ?? 0) > 0) {
      rules.unshift("Hotzone bonus");
    }

    const resources = [
      {
        label: "Bestiary",
        href: `/zones/${shortName}?mode=npcs`,
        count: bestiary.length,
        description: "Creature roster, level spread, and dispositions.",
        mode: "npcs" as const
      },
      ...(namedNpcs.length > 0
        ? [
            {
              label: "Named mobs",
              href: `/zones/${shortName}?mode=named`,
              count: namedNpcs.length,
              description: "Focused named encounter list.",
              mode: "named" as const
            }
          ]
        : []),
      ...(itemDrops.length > 0
        ? [
            {
              label: "Equipment",
              href: `/zones/${shortName}?mode=items`,
              count: itemDrops.length,
              description: "Distinct items dropped in the zone.",
              mode: "items" as const
            }
          ]
        : []),
      ...(forage.length > 0
        ? [
            {
              label: "Forage",
              href: `/zones/${shortName}?mode=forage`,
              count: forage.length,
              description: "Gatherables and forage table entries.",
              mode: "forage" as const
            }
          ]
        : [])
    ];

    const detail: ZoneDetail = {
      id: zone.zoneidnumber,
      shortName: zone.short_name,
      longName: zone.long_name,
      spawns: bestiary.length,
      hotzone: Number(zone.hotzone ?? 0) > 0,
      era: formatZoneEra(zone.short_name, zone.expansion),
      levelRange: displayRange,
      population: zone.note?.trim() || `${bestiary.length} creatures indexed across ${spawnLocationRows.rows.length} spawn points.`,
      // EverQuest's /loc order is Y, X, Z, which is what every other location here uses.
      safePoint: `${Math.floor(zone.safe_y ?? 0)} / ${Math.floor(zone.safe_x ?? 0)} / ${Math.floor(zone.safe_z ?? 0)}`,
      encounterRange,
      spawnPoints: spawnLocationRows.rows.length,
      craftingStations: effectiveCraftingObjectRows.length,
      craftingServices,
      rules,
      resources,
      bestiary,
      namedNpcs,
      itemDrops,
      forage,
      tasks: [],
      spawnGroups
    };
    return detail;
  });
}

type FactionRelationshipFilter = "raises" | "lowers" | "both" | "none";

export type FactionFilters = {
  q?: string;
  zone?: string;
  relationship?: FactionRelationshipFilter;
};

export async function listFactions(filters: FactionFilters = {}) {
  requireDatabaseConnection();

  return cacheGetOrResolve(listCacheKey("factions", filters), detailCacheTtlSeconds, async () => {
    const clauses = [sql`1 = 1`];
    const trimmedQuery = filters.q?.trim();
    const numericQuery = trimmedQuery && /^\d+$/.test(trimmedQuery) ? Number(trimmedQuery) : null;

    if (trimmedQuery) {
      clauses.push(
        numericQuery !== null
          ? sql`(fl.name like ${like(trimmedQuery)} or fl.id = ${numericQuery})`
          : sql`fl.name like ${like(trimmedQuery)}`
      );
    }

    if (filters.zone?.trim()) {
      clauses.push(sql`coalesce(zone_info.zone_name, '—') like ${like(filters.zone)}`);
    }

    if (filters.relationship === "raises") {
      clauses.push(sql`coalesce(relationship_info.raised_by_count, 0) > 0`);
    } else if (filters.relationship === "lowers") {
      clauses.push(sql`coalesce(relationship_info.lowered_by_count, 0) > 0`);
    } else if (filters.relationship === "both") {
      clauses.push(sql`coalesce(relationship_info.raised_by_count, 0) > 0 and coalesce(relationship_info.lowered_by_count, 0) > 0`);
    } else if (filters.relationship === "none") {
      clauses.push(sql`coalesce(relationship_info.raised_by_count, 0) = 0 and coalesce(relationship_info.lowered_by_count, 0) = 0`);
    }

    const rows = await sql<{
      id: number;
      name: string;
      aligned_zone: string | null;
      raised_by_count: number | string | null;
      lowered_by_count: number | string | null;
    }>`
      select fl.id,
             fl.name,
             zone_info.zone_name as aligned_zone,
             relationship_info.raised_by_count,
             relationship_info.lowered_by_count
      from faction_list fl
      left join (
        select nf.primaryfaction as faction_id,
               min(ps.long_name) as zone_name
        from npc_faction nf
        join npc_types nt on nt.npc_faction_id = nf.id
        join spawnentry se on se.npcID = nt.id
        join spawngroup sg on sg.id = se.spawngroupID
        join ${publicEnabledSpawnSubquery("ps")} on ps.spawngroupID = sg.id
        where ${sql.raw(trackableNpcCondition("nt"))}
        group by nf.primaryfaction
      ) zone_info on zone_info.faction_id = fl.id
      left join (
        select nfe.faction_id,
               count(distinct case when nfe.value > 0 then nt.id end) as raised_by_count,
               count(distinct case when nfe.value < 0 then nt.id end) as lowered_by_count
        from npc_faction_entries nfe
        join npc_faction nf on nf.id = nfe.npc_faction_id
        join npc_types nt on nt.npc_faction_id = nf.id
        join spawnentry se on se.npcID = nt.id
        join spawngroup sg on sg.id = se.spawngroupID
        join ${publicEnabledSpawnSubquery("ps")} on ps.spawngroupID = sg.id
        where ${sql.raw(trackableNpcCondition("nt"))}
        group by nfe.faction_id
      ) relationship_info on relationship_info.faction_id = fl.id
      where ${sql.join(clauses, sql` and `)}
      order by fl.name asc
    `.execute(db!);

    return rows.rows.map((row) => ({
      id: row.id,
      name: row.name,
      category: "Faction",
      alignedZone: row.aligned_zone ?? "—",
      raisedByCount: Number(row.raised_by_count ?? 0),
      loweredByCount: Number(row.lowered_by_count ?? 0)
    }));
  });
}

export async function getFactionDetail(id: number): Promise<FactionDetail | undefined> {
  requireDatabaseConnection();

  return cacheGetOrResolve(`faction-detail:${id}`, detailCacheTtlSeconds, async () => {
    const factionResult = await sql<{ id: number; name: string }>`
      select id, name
      from faction_list
      where id = ${id}
      limit 1
    `.execute(db!);

    const row = factionResult.rows[0];
    if (!row) {
      return undefined;
    }

    const [zoneRows, raisedRows, loweredRows] = await Promise.all([
      sql<{ zone_name: string | null }>`
        select min(ps.long_name) as zone_name
        from npc_faction nf
        join npc_types nt on nt.npc_faction_id = nf.id
        join spawnentry se on se.npcID = nt.id
        join spawngroup sg on sg.id = se.spawngroupID
        join ${publicEnabledSpawnSubquery("ps")} on ps.spawngroupID = sg.id
        where nf.primaryfaction = ${id}
          and ${sql.raw(trackableNpcCondition("nt"))}
      `.execute(db!),
      sql<{ id: number; name: string; level: number }>`
        select distinct nt.id, nt.name, nt.level
        from npc_faction_entries nfe
        join npc_faction nf on nf.id = nfe.npc_faction_id
        join npc_types nt on nt.npc_faction_id = nf.id
        join spawnentry se on se.npcID = nt.id
        join spawngroup sg on sg.id = se.spawngroupID
        join ${publicEnabledSpawnSubquery("ps")} on ps.spawngroupID = sg.id
        where nfe.faction_id = ${id}
          and nfe.value > 0
          and ${sql.raw(trackableNpcCondition("nt"))}
        order by nt.name asc
      `.execute(db!),
      sql<{ id: number; name: string; level: number }>`
        select distinct nt.id, nt.name, nt.level
        from npc_faction_entries nfe
        join npc_faction nf on nf.id = nfe.npc_faction_id
        join npc_types nt on nt.npc_faction_id = nf.id
        join spawnentry se on se.npcID = nt.id
        join spawngroup sg on sg.id = se.spawngroupID
        join ${publicEnabledSpawnSubquery("ps")} on ps.spawngroupID = sg.id
        where nfe.faction_id = ${id}
          and nfe.value < 0
          and ${sql.raw(trackableNpcCondition("nt"))}
        order by nt.name asc
      `.execute(db!)
    ]);

    const alignedZone = zoneRows.rows[0]?.zone_name ?? "—";

    return {
      id: row.id,
      name: row.name,
      category: "Faction",
      alignedZone,
      raisedByCount: raisedRows.rows.length,
      loweredByCount: loweredRows.rows.length,
      overview:
        alignedZone !== "—"
          ? `Mostly found in ${alignedZone}. The lists below show which kills raise or lower your standing.`
          : "The lists below show which kills raise or lower your standing.",
      raisedBy: raisedRows.rows.map((entry) => ({ id: entry.id, name: formatNpcName(entry.name) || `NPC ${entry.id}`, level: Number(entry.level ?? 0), href: `/npcs/${entry.id}` })),
      loweredBy: loweredRows.rows.map((entry) => ({ id: entry.id, name: formatNpcName(entry.name) || `NPC ${entry.id}`, level: Number(entry.level ?? 0), href: `/npcs/${entry.id}` }))
    };
  });
}

export async function listRecipes(filters: RecipeFilters = {}) {
  requireDatabaseConnection();

  return cacheGetOrResolve(listCacheKey("recipes", filters), listCacheTtlSeconds, async () => {
    const clauses = [sql`1 = 1`];
    const isPoisonSearch = Boolean(filters.tradeskill && includesFolded("Poison", filters.tradeskill));

    const exactRecipeId = parseExactNumericQueryId(filters.q);
    if (filters.q) {
      clauses.push(
        exactRecipeId !== undefined
          ? sql`(name like ${like(filters.q)} or id = ${exactRecipeId})`
          : sql`name like ${like(filters.q)}`
      );
    }

    const tradeskillIds = resolveRecipeTradeskillIds(filters.tradeskill);
    if (isPoisonSearch) {
      clauses.push(sql`
        (
          tradeskill = 56
          or (
            tradeskill = 75
            and exists (
              select 1
              from tradeskill_recipe_entries poison_entries
              join items poison_items on poison_items.id = poison_entries.item_id
              where poison_entries.recipe_id = tradeskill_recipe.id
                and poison_entries.iscontainer = 1
                and ${discoveredItemClause("poison_items.id")}
                and poison_items.Name like '%Poison%'
            )
          )
        )
      `);
    } else if (tradeskillIds.length === 1) {
      clauses.push(sql`tradeskill = ${tradeskillIds[0]}`);
    } else if (tradeskillIds.length > 1) {
      clauses.push(sql`tradeskill in (${sql.join(tradeskillIds.map((id) => sql`${id}`), sql`, `)})`);
    }

    if (filters.minTrivial) {
      clauses.push(sql`trivial >= ${filters.minTrivial}`);
    }

    if (filters.maxTrivial) {
      clauses.push(sql`trivial <= ${filters.maxTrivial}`);
    }

    const rows = await sql<{ id: number; name: string; tradeskill: number; trivial: number }>`
      select id, name, tradeskill, trivial
      from tradeskill_recipe
      where ${sql.raw(enabledRecipeCondition("tradeskill_recipe"))}
        and ${sql.join(clauses, sql` and `)}
      order by ${exactRecipeId !== undefined ? sql`case when id = ${exactRecipeId} then 0 else 1 end,` : sql``}
               ${nameRelevance(filters.q)} name asc
      limit ${resultLimits.recipes}
    `.execute(db!);

    return rows.rows.map((row) => ({
      id: row.id,
      name: row.name,
      tradeskill: formatTradeskill(row.tradeskill),
      trivial: Number(row.trivial ?? 0),
      result: "—"
    }));
  });
}

export async function getRecipeDetail(id: number): Promise<RecipeDetail | undefined> {
  requireDatabaseConnection();

  return cacheGetOrResolve(`recipe-detail:${id}`, detailCacheTtlSeconds, async () => {
    const recipeResult = await sql<{
      id: number;
      name: string;
      tradeskill: number;
      trivial: number;
      notes: string | null;
    }>`
      select id, name, tradeskill, trivial, notes
      from tradeskill_recipe
      where id = ${id}
        and ${sql.raw(enabledRecipeCondition("tradeskill_recipe"))}
      limit 1
    `.execute(db!);

    const row = recipeResult.rows[0];
    if (!row) {
      return undefined;
    }

    const entryRows = await sql<{
      item_id: number;
      successcount: number;
      failcount: number;
      componentcount: number;
      salvagecount: number;
      iscontainer: number;
      item_name: string | null;
      item_icon: number | null;
      item_is_discovered: number;
    }>`
      select
        tre.item_id,
        tre.successcount,
        tre.failcount,
        tre.componentcount,
        tre.salvagecount,
        tre.iscontainer,
        raw_items.Name as item_name,
        raw_items.icon as item_icon,
        case when raw_items.id is not null and ${discoveredItemClause("raw_items.id")} then 1 else 0 end as item_is_discovered
      from tradeskill_recipe_entries tre
      left join items raw_items on raw_items.id = tre.item_id
      where tre.recipe_id = ${id}
      order by tre.id asc
    `.execute(db!);

    const rawContainers = entryRows.rows
      .filter((entry) => Number(entry.iscontainer ?? 0) === 1)
      .reduce<Array<{ id: number; name: string; href?: string; icon: string; isDiscovered: boolean }>>((accumulator, entry) => {
        if (accumulator.some((container) => container.id === entry.item_id)) {
          return accumulator;
        }

        const staticContainer = !entry.item_name?.trim() ? staticTradeskillContainers[entry.item_id] : undefined;
        const isItemDiscovered = Number(entry.item_is_discovered ?? 0) !== 0;
        const isDiscovered = isItemDiscovered || Boolean(staticContainer);

        accumulator.push({
          id: entry.item_id,
          name: entry.item_name?.trim() || staticContainer?.name || `Item ${entry.item_id}`,
          href: isItemDiscovered ? `/items/${entry.item_id}` : undefined,
          icon: String(entry.item_icon ?? staticContainer?.icon ?? ""),
          isDiscovered
        });

        return accumulator;
      }, []);
    const resolvedContainers = rawContainers.filter((entry) => entry.href || entry.icon);
    const containers = resolvedContainers.length > 0 ? resolvedContainers : rawContainers;
    const requiredStations = resolveRecipeStationRequirements(row.tradeskill, containers);

    const toRecipeEntry = (entry: (typeof entryRows.rows)[number], count: number) => ({
      id: entry.item_id,
      name: entry.item_name?.trim() || `Item ${entry.item_id}`,
      href: Number(entry.item_is_discovered ?? 0) !== 0 ? `/items/${entry.item_id}` : undefined,
      count,
      icon: String(entry.item_icon ?? ""),
      isDiscovered: Number(entry.item_is_discovered ?? 0) !== 0
    });

    const creates = entryRows.rows
      .filter((entry) => Number(entry.item_id ?? 0) > 0 && Number(entry.successcount ?? 0) > 0)
      .map((entry) => toRecipeEntry(entry, Number(entry.successcount ?? 0)));

    const ingredients = entryRows.rows
      .filter((entry) => Number(entry.item_id ?? 0) > 0 && Number(entry.componentcount ?? 0) > 0)
      .map((entry) => toRecipeEntry(entry, Number(entry.componentcount ?? 0)));

    const failureReturns = entryRows.rows
      .filter((entry) => Number(entry.item_id ?? 0) > 0 && Number(entry.failcount ?? 0) > 0)
      .map((entry) => toRecipeEntry(entry, Number(entry.failcount ?? 0)));

    const salvageReturns = entryRows.rows
      .filter((entry) => Number(entry.item_id ?? 0) > 0 && Number(entry.salvagecount ?? 0) > 0)
      .map((entry) => toRecipeEntry(entry, Number(entry.salvagecount ?? 0)));

    let availableZonesByStation: Array<RecipeStationRequirement & { zones: RecipeStationZone[] }> = [];

    if (requiredStations.length > 0) {
      const requiredObjectTypes = [...new Set(requiredStations.flatMap((station) => zoneCraftingObjectTypesBySlug[station.slug] ?? []))];

      if (requiredObjectTypes.length > 0) {
        const stationZoneRows = await sql<{
          short_name: string;
          long_name: string;
          type: number;
        }>`
          select z.short_name, min(z.long_name) as long_name, o.type
          from zone z
          join object o on o.zoneid = z.zoneidnumber
          where z.version = 0
            and coalesce(z.min_status, 0) = 0
            and o.version in (z.version, -1)
            and ${sql.raw(enabledContentFlagsCondition("o"))}
            and o.type in (${sql.join(requiredObjectTypes.map((value) => sql`${value}`), sql`, `)})
          group by z.short_name, o.type
          order by z.short_name asc
        `.execute(db!);

        const zonesBySlug = new Map<string, RecipeStationZone[]>();

        for (const row of stationZoneRows.rows) {
          const service = zoneCraftingServicesByType[Number(row.type ?? 0)];
          if (!service) continue;

          if (!zonesBySlug.has(service.slug)) {
            zonesBySlug.set(service.slug, []);
          }

          const zoneList = zonesBySlug.get(service.slug);
          if (!zoneList?.some((zone) => zone.shortName === row.short_name)) {
            zoneList?.push({
              shortName: row.short_name,
              longName: row.long_name,
              href: `/zones/${row.short_name}`
            });
          }
        }

        availableZonesByStation = requiredStations.map((station) => ({
          ...station,
          zones: zonesBySlug.get(station.slug) ?? []
        }));
      } else {
        availableZonesByStation = requiredStations.map((station) => ({ ...station, zones: [] }));
      }
    }

    return {
      id: row.id,
      name: row.name,
      tradeskill: formatTradeskill(row.tradeskill),
      trivial: Number(row.trivial ?? 0),
      result: creates.length > 0 ? creates.map((entry) => `${entry.name}${entry.count > 1 ? ` x${entry.count}` : ""}`).join(", ") : "—",
      container: containers.length > 0 ? containers.map((entry) => entry.name).join(", ") : "Unknown",
      notes: row.notes?.trim() || "No notes are recorded for this recipe.",
      containers,
      requiredStations,
      availableZonesByStation,
      creates,
      ingredients,
      failureReturns,
      salvageReturns
    };
  });
}

export async function listPets(filters: PetFilters = {}): Promise<PetSummary[]> {
  requireDatabaseConnection();

  return cacheGetOrResolve(listCacheKey("pets", filters), detailCacheTtlSeconds, async () => {
    const requestedClasses = (filters.classNames?.length ? filters.classNames : filters.className ? [filters.className] : [])
      .map((entry) => entry.trim())
      .filter(Boolean);
    const classIds = [...new Set(requestedClasses.map((entry) => classIdFromName(entry)).filter((entry) => entry > 0))];

    if (classIds.length === 0) {
      return [];
    }

    const allRows = await Promise.all(
      classIds.map(async (classId) => {
        const classColumn = sql.raw(`classes${classId}`);
        const rows = await sql<{
          spell_id: number;
          spell_name: string;
          new_icon: number;
          spell_level: number;
          race: number;
          pet_level: number;
          pet_class: number;
          hp: number;
          mana: number;
          ac: number;
          mindmg: number;
          maxdmg: number;
        }>`
          select
            s.id as spell_id,
            s.name as spell_name,
            s.new_icon,
            ${classColumn} as spell_level,
            nt.race,
            nt.level as pet_level,
            nt.class as pet_class,
            nt.hp,
            nt.mana,
            nt.ac,
            nt.mindmg,
            nt.maxdmg
          from spells_new s
          inner join pets p on p.type = s.teleport_zone
          inner join npc_types nt on nt.id = p.npcID
          where ${classColumn} > 0 and ${classColumn} < 255 and nt.level <= ${petSearchLevelCap}
          group by s.id, s.name, s.new_icon, spell_level, nt.race, nt.level, nt.class, nt.hp, nt.mana, nt.ac, nt.mindmg, nt.maxdmg
          order by spell_level asc, s.name asc
        `.execute(db!);

        return rows.rows.map((row) => ({
          id: row.spell_id,
          spellId: row.spell_id,
          spellName: row.spell_name,
          spellIcon: String(row.new_icon ?? 0),
          ownerClass: classNames[classId - 1],
          ownerClassId: classId,
          spellLevel: Number(row.spell_level ?? 0),
          race: formatRace(row.race),
          petLevel: Number(row.pet_level ?? 0),
          petClass: formatNpcClass(row.pet_class),
          hp: Number(row.hp ?? 0),
          mana: Number(row.mana ?? 0),
          ac: Number(row.ac ?? 0),
          minDamage: Number(row.mindmg ?? 0),
          maxDamage: Number(row.maxdmg ?? 0)
        }));
      })
    );

    return [...new Map(
      allRows
        .flat()
        .filter((entry) => entry.petLevel <= petSearchLevelCap)
        .sort((left, right) =>
          left.ownerClassId - right.ownerClassId ||
          left.spellLevel - right.spellLevel ||
          left.spellName.localeCompare(right.spellName)
        )
        .map((entry) => [`${entry.ownerClassId}:${entry.spellId}`, entry])
    ).values()];
  });
}

export async function getPetDetail(id: number): Promise<PetDetail | undefined> {
  requireDatabaseConnection();

  return cacheGetOrResolve(`pet-detail:${id}`, detailCacheTtlSeconds, async () => {
    const result = await sql<Record<string, unknown>>`
      select
        s.id as spell_id,
        s.name as spell_name,
        s.new_icon,
        s.teleport_zone,
        s.classes1, s.classes2, s.classes3, s.classes4, s.classes5, s.classes6, s.classes7, s.classes8,
        s.classes9, s.classes10, s.classes11, s.classes12, s.classes13, s.classes14, s.classes15, s.classes16,
        nt.race,
        nt.level as pet_level,
        nt.class as pet_class,
        nt.hp,
        nt.mana,
        nt.ac,
        nt.mindmg,
        nt.maxdmg
      from spells_new s
      inner join pets p on p.type = s.teleport_zone
      inner join npc_types nt on nt.id = p.npcID
      where s.id = ${id} and nt.level <= ${petSearchLevelCap}
      limit 1
    `.execute(db!);

    const row = result.rows[0];
    if (!row) {
      return undefined;
    }

    const ownerClass: string = spellClassesFromRow(row)[0]?.klass ?? "Unknown";

    const detail: PetDetail = {
      id: Number(row.spell_id),
      name: formatNpcName(String(row.teleport_zone ?? "")),
      ownerClass,
      levelRange: String(row.pet_level ?? ""),
      grantedBy: { id: Number(row.spell_id), name: String(row.spell_name ?? ""), href: `/spells/${row.spell_id}` },
      notes: `${formatNpcClass(Number(row.pet_class ?? 0))} pet summoned by ${String(row.spell_name ?? "")}.`,
      spellIcon: String(row.new_icon ?? 0),
      race: formatRace(Number(row.race ?? 0)),
      petLevel: Number(row.pet_level ?? 0),
      petClass: formatNpcClass(Number(row.pet_class ?? 0)),
      hp: Number(row.hp ?? 0),
      mana: Number(row.mana ?? 0),
      ac: Number(row.ac ?? 0),
      minDamage: Number(row.mindmg ?? 0),
      maxDamage: Number(row.maxdmg ?? 0)
    };
    return detail;
  });
}

export function listTasks(_q?: string): TaskDetail[] {
  return [];
}

export function getTaskDetail(id: number): TaskDetail | undefined {
  void id;
  return undefined;
}

export async function getSpawnGroupDetail(id: number): Promise<SpawnGroupDetail | undefined> {
  requireDatabaseConnection();

  const [locationRows, entryRows] = await Promise.all([
    sql<{
      name: string;
      short_name: string;
      long_name: string;
      respawntime: number;
      x: number;
      y: number;
      z: number;
    }>`
      select sg.name, ps.zone as short_name, ps.long_name, ps.respawntime, ps.x, ps.y, ps.z
      from spawngroup sg
      join ${publicEnabledSpawnSubquery("ps")} on ps.spawngroupID = sg.id
      where sg.id = ${id}
      order by ps.long_name asc, ps.spawn2_id asc
    `.execute(db!),
    sql<{
      id: number;
      name: string;
      chance: number;
    }>`
      select distinct nt.id, nt.name, se.chance
      from spawnentry se
      join npc_types nt on nt.id = se.npcID
      where se.spawngroupID = ${id}
        and ${sql.raw(trackableNpcCondition("nt"))}
      order by nt.name asc
    `.execute(db!)
  ]);

  const primaryLocation = locationRows.rows[0];
  if (!primaryLocation) {
    return undefined;
  }

  const locations = Array.from(
    new Set(
      locationRows.rows.map(
        (row) => `${Math.round(Number(row.y ?? 0))} / ${Math.round(Number(row.x ?? 0))} / ${Math.round(Number(row.z ?? 0))}`
      )
    )
  );

  return {
    id,
    name: primaryLocation.name.trim() || `Spawn Group ${id}`,
    zone: {
      shortName: primaryLocation.short_name,
      longName: primaryLocation.long_name,
      href: `/zones/${primaryLocation.short_name}`
    },
    respawn: formatSeconds(Number(primaryLocation.respawntime ?? 0)),
    locations,
    entries: entryRows.rows.map((entry) => ({
      id: entry.id,
      name: formatNpcName(entry.name),
      chance: `${Number(entry.chance ?? 0)}%`,
      href: `/npcs/${entry.id}`
    }))
  };
}
