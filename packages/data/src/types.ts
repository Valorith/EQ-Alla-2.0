export type SearchEntityType =
  | "item"
  | "spell"
  | "npc"
  | "zone"
  | "faction"
  | "recipe"
  | "pet"
  | "task"
  | "spawngroup";

export type SearchHit = {
  id: string;
  /** Numeric record ID, for types whose `id` is something else. */
  recordId?: string;
  type: SearchEntityType;
  title: string;
  href: string;
  subtitle: string;
  tags: string[];
  icon?: string;
};

export type ItemSummary = {
  id: number;
  name: string;
  icon: string;
  type: string;
  slot: string;
  classes: string[];
  races?: string[];
  tradeable: boolean;
  levelRequired: number;
  zone: string;
  ac: number;
  hp: number;
  mana: number;
  damage: number;
  delay: number;
};

export type ItemDetailStatSection =
  | "primary"
  | "attributes"
  | "resists"
  | "heroics"
  | "offense"
  | "defense"
  | "utility";

export type ItemDetailStat = {
  label: string;
  value: string;
  section: ItemDetailStatSection;
};

export type ItemAvailability = "available" | "undiscovered" | "missing";

export type ItemDetail = ItemSummary & {
  icon: string;
  lore: string;
  flags: string[];
  globalDrop: boolean;
  classDisplay: string;
  raceDisplay: string;
  slotDisplay: string;
  size: string;
  weight: string;
  skill: string;
  itemTypeLabel: string;
  recommendedLevel: number;
  range: number;
  attack: number;
  haste: number;
  endurance: number;
  hpRegen: number;
  manaRegen: number;
  enduranceRegen: number;
  damageBonus: number;
  coinValue: { pp: number; gp: number; sp: number; cp: number };
  augmentSlots: Array<{ slot: number; type: number }>;
  droppedInZones: Array<{ shortName: string; longName: string; href: string }>;
  combatEffect?: { id: number; name: string; href: string; level?: number; chanceModifier?: number };
  wornEffect?: { id: number; name: string; href: string; level?: number };
  focusEffect?: { id: number; name: string; href: string; level?: number };
  clickEffect?: { id: number; name: string; href: string; level?: number; castType?: string };
  spellScrollEffect?: { id: number; name: string; href: string };
  stats: ItemDetailStat[];
  droppedBy: Array<{
    id: number;
    name: string;
    href: string;
    dropChance: number;
    multiplier: number;
    zone: { shortName: string; longName: string; href: string };
  }>;
  soldBy: Array<{
    id: number;
    name: string;
    href: string;
    zone: { shortName: string; longName: string; href: string };
  }>;
  createdByRecipes: Array<{ id: number; name: string; href: string }>;
  usedInRecipes: Array<{ id: number; name: string; href: string }>;
};

export type ItemMarketHistoryStats = {
  totalSales: number;
  totalUnitsSold: number;
  totalRevenue: number;
  averagePrice: number;
  minPrice: number;
  maxPrice: number;
  lastSoldAt?: string | null;
};

export type ItemMarketPricePoint = {
  occurredAt: string;
  price: number;
  quantity: number;
  totalCost: number;
};

export type ItemMarketDailyTrend = {
  saleDate: string;
  salesCount: number;
  unitsSold: number;
  averagePrice: number;
  minPrice: number;
  maxPrice: number;
  totalRevenue: number;
};

export type ItemMarketRecentSale = {
  id: string;
  occurredAt: string;
  itemId: number;
  itemName: string;
  itemIconId: number;
  price: number;
  quantity: number;
  charges: number;
  totalCost: number;
  sellerCharacterId: number;
  sellerCharacterName: string;
  buyerCharacterId: number;
  buyerCharacterName: string;
  itemAveragePrice: number;
};

export type ItemMarketListing = {
  sellerCharacterId: number;
  sellerCharacterName: string;
  itemId: number;
  itemName: string;
  itemIconId: number;
  itemSlots: number;
  itemAveragePrice: number;
  price: number;
  priceRank: number;
  charges: number;
  slotId: number;
  listedAt: string;
};

export type ItemMarketData = {
  itemId: number;
  rangeDays: number;
  hasMarketData: boolean;
  hasSalesHistory: boolean;
  hasActiveListings: boolean;
  history: {
    itemId: number;
    itemName: string;
    itemIconId: number;
    rangeDays: number;
    stats: ItemMarketHistoryStats;
    pricePoints: ItemMarketPricePoint[];
    dailyTrend: ItemMarketDailyTrend[];
    recentSales: ItemMarketRecentSale[];
  } | null;
  listings: {
    listings: ItemMarketListing[];
    summary: {
      totalListings: number;
      distinctSellers: number;
      distinctItems: number;
      newestListingAt?: string | null;
    };
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    sourceAvailable: boolean;
    message?: string | null;
    syncStatus?: {
      lastRetrievedAt?: string | null;
    } | null;
  } | null;
  message?: string | null;
};

export type SpellSummary = {
  id: number;
  name: string;
  icon: string;
  classes: string[];
  className: string;
  classLevel: string;
  level: number;
  skill: string;
  effect: string;
  mana: number;
  target: string;
};

export type SpellEffectLink = {
  href: string;
  label: string;
};

export type SpellEffect = {
  slots: number[];
  text: string;
  link?: SpellEffectLink;
};

export type SpellDetail = SpellSummary & {
  description: string;
  classLevels: Array<{ className: string; level: number }>;
  messages: Array<{ label: string; text: string }>;
  castTime: string;
  recoveryTime: string;
  recastTime: string;
  range: string;
  duration: string;
  resist: string;
  resistAdjust: number;
  interruptible: boolean;
  hateGenerated: number;
  aoeRange: number;
  aoeMaxTargets: number;
  aoeDuration: string;
  reagents: Array<{ id: number; name: string; count: number; href: string }>;
  effects: SpellEffect[];
  itemSources: Array<{ id: number; name: string; href: string; icon: string }>;
};

export type NpcSummary = {
  id: number;
  name: string;
  race: string;
  klass: string;
  level: string;
  zone: string;
  named: boolean;
  bodyType?: string;
  merchant?: boolean;
  hp?: number;
};

export type NpcDetail = NpcSummary & {
  fullName: string;
  appearance: {
    raceId: number;
    gender: number;
    texture: number;
    helmTexture: number;
  };
  hp: number;
  mana: number;
  damage: string;
  faction: string;
  mainFaction: { id: number; name: string; href: string } | null;
  attackDelay: number;
  specialAttacks: string[];
  spells: Array<{ id: number; name: string; href: string; type: string; icon: string }>;
  drops: Array<{
    lootdropId: number;
    probability: number;
    multiplier: number;
    minDrops: number;
    dropLimit: number;
    items: Array<{ id: number; name: string; href: string; type: string; icon: string; chance: number; globalChance: number }>;
  }>;
  sells: Array<{
    id: number;
    name: string;
    href?: string;
    icon: string;
    price: string;
    coinValue: { pp: number; gp: number; sp: number; cp: number } | null;
  }>;
  spawnGroups: Array<{ id: number; name: string; href: string }>;
  spawnZones: Array<{ shortName: string; longName: string; href: string }>;
  factionHits: {
    lowers: Array<{ id: number; name: string; href: string; value: number }>;
    raises: Array<{ id: number; name: string; href: string; value: number }>;
  };
};

export type ZoneSummary = {
  id: number;
  shortName: string;
  longName: string;
  spawns: number;
  era: string;
  levelRange: string;
  population: string;
};

export type ZoneLevelBand = {
  label: string;
  minLevel: number;
  maxLevel: number;
  npcCount: number;
  isSignificant: boolean;
};

export type ZoneByLevelSummary = {
  id: number;
  shortName: string;
  longName: string;
  era: string;
  hotzone: boolean;
  suggestedLevel: string;
  bands: ZoneLevelBand[];
};

export type SpawnGroupDetail = {
  id: number;
  name: string;
  zone: { shortName: string; longName: string; href: string };
  respawn: string;
  locations: string[];
  entries: Array<{ id: number; name: string; chance: string; href: string }>;
};

export type ZoneResourceLink = {
  label: string;
  href: string;
  count: number;
  description?: string;
  mode?: "npcs" | "named" | "items" | "forage" | "tasks" | "spawngroups";
};

export type ZoneBestiaryEntry = {
  id: number;
  name: string;
  href: string;
  levelRange: string;
  race: string;
  klass: string;
  classification: string;
  named: boolean;
  variants: number;
};

export type ZoneItemDropEntry = {
  id: number;
  name: string;
  href: string;
  icon: string;
  type: string;
};

export type ZoneForageEntry = {
  id: number;
  name: string;
  href: string;
  icon: string;
  chance: number;
  skill: number;
};

export type ZoneCraftingService = {
  slug: string;
  label: string;
  count: number;
};

export type ZoneDetail = ZoneSummary & {
  hotzone: boolean;
  safePoint: string;
  encounterRange: string;
  spawnPoints: number;
  craftingStations: number;
  craftingServices: ZoneCraftingService[];
  rules: string[];
  resources: ZoneResourceLink[];
  bestiary: ZoneBestiaryEntry[];
  namedNpcs: Array<{ id: number; name: string; href: string }>;
  itemDrops: ZoneItemDropEntry[];
  forage: ZoneForageEntry[];
  tasks: Array<{ id: number; name: string; href: string }>;
  spawnGroups: SpawnGroupDetail[];
};

export type FactionSummary = {
  id: number;
  name: string;
  category: string;
  alignedZone: string;
  raisedByCount: number;
  loweredByCount: number;
};

export type FactionDetail = FactionSummary & {
  overview: string;
  raisedBy: Array<{ id: number; name: string; level: number; href: string }>;
  loweredBy: Array<{ id: number; name: string; level: number; href: string }>;
};

export type RecipeSummary = {
  id: number;
  name: string;
  tradeskill: string;
  trivial: number;
  result: string;
};

export type RecipeStationRequirement = {
  slug: string;
  label: string;
};

export type RecipeStationZone = {
  shortName: string;
  longName: string;
  href: string;
};

export type CraftedSpellRecipeKind = "stabilizer" | "amplifier" | "ancient-text" | "special";

export type CraftedSpellComponentCatalogEntry = {
  id: number;
  name: string;
  section: string;
  levelRange?: string;
  price?: string;
  note?: string;
};

export type CraftedSpellItem = {
  id: number;
  name: string;
  icon: string;
  href?: string;
};

export type CraftedSpellRecipeComponent = CraftedSpellItem & {
  slot: "scribestone" | "focus" | "catalyst" | "required-spell";
  label: string;
  levelRange?: string;
  price?: string;
  note?: string;
};

export type CraftedSpellRecipe = {
  key: number;
  className: string;
  classSlug: string;
  levelCode: number;
  levelLabel: string;
  levelMin: number;
  levelMax: number;
  recipeKind: CraftedSpellRecipeKind;
  recipeKindLabel: string;
  requiredSpell: CraftedSpellItem;
  reward: CraftedSpellItem;
  components: CraftedSpellRecipeComponent[];
  searchText: string;
};

export type CraftedSpellCatalog = {
  source: {
    repositoryUrl: string;
    repositoryRef: string;
    scriptPath: string;
    fetchedAt: string;
    cacheTtlSeconds: number;
    fetchStrategy: string;
  };
  glossary: CraftedSpellComponentCatalogEntry[];
  recipes: CraftedSpellRecipe[];
  classes: string[];
  levelBands: string[];
  summary: {
    totalRecipes: number;
    totalClasses: number;
    totalLevelBands: number;
    ancientCount: number;
    amplifierCount: number;
    stabilizerCount: number;
  };
};

export type PetSummary = {
  id: number;
  spellId: number;
  spellName: string;
  spellIcon: string;
  ownerClass: string;
  ownerClassId: number;
  spellLevel: number;
  race: string;
  petLevel: number;
  petClass: string;
  hp: number;
  mana: number;
  ac: number;
  minDamage: number;
  maxDamage: number;
};

export type RecipeDetail = RecipeSummary & {
  container: string;
  notes: string;
  containers: Array<{ id: number; name: string; href?: string; icon: string; isDiscovered: boolean }>;
  requiredStations: RecipeStationRequirement[];
  availableZonesByStation: Array<RecipeStationRequirement & { zones: RecipeStationZone[] }>;
  creates: Array<{ id: number; name: string; href?: string; count: number; icon: string; isDiscovered: boolean }>;
  ingredients: Array<{ id: number; name: string; href?: string; count: number; icon: string; isDiscovered: boolean }>;
  failureReturns: Array<{ id: number; name: string; href?: string; count: number; icon: string; isDiscovered: boolean }>;
  salvageReturns: Array<{ id: number; name: string; href?: string; count: number; icon: string; isDiscovered: boolean }>;
};

export type PetDetail = {
  id: number;
  name: string;
  ownerClass: string;
  ownerClassId?: number;
  levelRange: string;
  grantedBy: { id: number; name: string; href: string };
  notes: string;
  spellLevel?: number;
  spellIcon?: string;
  race?: string;
  petLevel?: number;
  petClass?: string;
  hp?: number;
  mana?: number;
  ac?: number;
  minDamage?: number;
  maxDamage?: number;
};

export type TaskDetail = {
  id: number;
  title: string;
  zone: { shortName: string; longName: string; href: string };
  levelRange: string;
  reward: string;
  summary: string;
  objectives: string[];
};

export type CatalogStats = {
  items: number;
  spells: number;
  npcs: number;
  zones: number;
  factions: number;
  recipes: number;
  pets: number;
  tasks: number;
};

export type SchemaCapabilities = {
  databaseReachable: boolean;
  tables: Record<string, boolean>;
};
