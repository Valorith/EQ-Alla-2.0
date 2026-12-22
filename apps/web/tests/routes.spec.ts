import { expect, test } from "@playwright/test";

test("home page renders the catalog shell", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: /EQ Alla 2.0/i })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: "Search Items, NPCs, etc..." })).toBeVisible();
});

test("home page search stays clear of the desktop sidebar at narrow desktop widths", async ({ page }) => {
  for (const width of [1440, 1366, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");

    const sidebarBox = await page.locator("aside").boundingBox();
    const searchBox = await page.getByRole("searchbox", { name: "Search Items, NPCs, etc..." }).boundingBox();

    expect(sidebarBox).toBeTruthy();
    expect(searchBox).toBeTruthy();
    expect(searchBox!.x).toBeGreaterThanOrEqual(sidebarBox!.x + sidebarBox!.width + 16);
  }
});

test("legacy route redirects to clean routes", async ({ page }) => {
  await page.goto("/?a=item&id=1001");
  await expect(page).toHaveURL(/\/items\/1001$/);
  // Scoped to the breadcrumb: the sidebar also has an "Items" link.
  await expect(page.getByLabel("Breadcrumb").getByRole("link", { name: "Items" })).toBeVisible();
});

test("index.php legacy routes redirect to clean routes", async ({ page }) => {
  await page.goto("/index.php?a=item&id=1001");
  await expect(page).toHaveURL(/\/items\/1001$/);
  // Scoped to the breadcrumb: the sidebar also has an "Items" link.
  await expect(page.getByLabel("Breadcrumb").getByRole("link", { name: "Items" })).toBeVisible();
});

test("missing routes show the branded archive not-found page", async ({ page }) => {
  const response = await page.goto("/this-route-does-not-exist");

  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: /This record isn't in the archive/i })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: /Search items, NPCs, zones/i })).toBeVisible();
  await expect(page.getByRole("link", { name: "Items", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Return to home" })).toBeVisible();
});

test("missing entity detail routes show the branded archive not-found page", async ({ page }) => {
  const response = await page.goto("/npcs/999999999");

  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: /This record isn't in the archive/i })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: /Search items, NPCs, zones/i })).toBeVisible();
});

test("undiscovered item routes show a custom unavailable message", async ({ page }) => {
  const response = await page.goto("/items/150873");

  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: /Item 150873 has not been discovered yet/i })).toBeVisible();
  await expect(page.getByText(/detail page stays hidden until that item has been discovered in-game/i)).toBeVisible();
});

test("unknown legacy php routes fall back to the home page", async ({ page }) => {
  await page.goto("/mystery.php?a=not_real");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("searchbox", { name: "Search Items, NPCs, etc..." })).toBeVisible();
});

test("spell rows keep their applied class while draft class filters are pending", async ({ page }) => {
  // Alphabetical order keeps the row on the first page.
  await page.goto("/spells?q=torrent&sort=name");

  const draughtRow = page.getByRole("row").filter({ hasText: "Draught of Fire" });
  await expect(draughtRow).toContainText("Wizard");

  await page.locator('select[name="class"]').selectOption("Shadow Knight");

  await expect(page.getByText("Press Search to apply filters")).toBeVisible();
  await expect(draughtRow).toContainText("Wizard");
  await expect(draughtRow).not.toContainText("Shadow Knight");
  await expect(page.getByText(/^Level 0$/)).toHaveCount(0);

  await page.getByRole("button", { name: "Search" }).click();

  await expect(page.getByText("3 matching spells")).toBeVisible();
  await expect(page.getByText(/^Level 0$/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Torrent of Hate" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Draught of Fire" })).toHaveCount(0);
});

for (const path of ["/items/abc", "/npcs/abc", "/spells/1.5", "/recipes/-1", "/factions/abc", "/pets/abc", "/spawngroups/abc", "/zones/by-era/not-an-era"]) {
  test(`malformed route ${path} is a 404, not a server error`, async ({ request }) => {
    expect((await request.get(path)).status()).toBe(404);
  });
}

test("zones are listed without searching and filter as you type", async ({ page }) => {
  await page.goto("/zones");
  const rows = page.locator("#main-content tbody tr");
  await expect(rows.first()).toBeVisible();

  await page.getByRole("searchbox", { name: /Zone name/ }).fill("mistmoore");
  await expect(rows.first()).toContainText(/mistmoore/i);
  await expect(page).toHaveURL(/[?&]q=mistmoore/);

  await page.locator("#main-content tbody a").first().click();
  await expect(page.getByLabel("Breadcrumb")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("searchbox", { name: /Zone name/ })).toHaveValue("mistmoore");
});

test("back returns to the previous search and its scroll position", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto("/items?q=cloak");
  await expect(page.locator('#main-content a[href^="/items/"]').first()).toBeVisible({ timeout: 20_000 });

  await page.getByRole("searchbox", { name: "Item name or ID" }).fill("sword");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/q=sword/);
  await expect(page.locator("#main-content tbody a").first()).toContainText(/sword/i, { timeout: 20_000 });

  const main = page.locator("#main-content");
  await main.evaluate((element) => element.scrollTo(0, 500));
  const scrolled = await main.evaluate((element) => element.scrollTop);
  expect(scrolled).toBeGreaterThan(200);
  await page.locator("#main-content tbody a").nth(9).click();
  await expect(page).toHaveURL(/\/items\/\d+$/);

  await page.goBack();
  await expect.poll(() => main.evaluate((element) => element.scrollTop), { timeout: 10_000 }).toBeGreaterThan(scrolled - 5);

  await page.goBack();
  await expect(page.getByRole("searchbox", { name: "Item name or ID" })).toHaveValue("cloak");
});

test("home search shows one result heading and updates in place", async ({ page }) => {
  await page.goto("/?q=sword");
  await expect(page.getByRole("heading", { name: /results for “sword”/ })).toBeVisible({ timeout: 20_000 });

  const search = page.locator("#main-content").getByRole("searchbox");
  await search.fill("guard");
  await search.press("Enter");
  await expect(page).toHaveURL(/q=guard/);
  await expect(page.getByRole("heading", { name: /results for “guard”/ })).toBeVisible({ timeout: 20_000 });
});

test("pets keep the picked classes when returning from a spell", async ({ page }) => {
  await page.goto("/pets");
  await page.getByRole("button", { name: /Magician/ }).click();
  await expect(page).toHaveURL(/classes=Magician/);

  const spellLink = page.locator('main a[href^="/spells/"]').first();
  await spellLink.click();
  await expect(page).toHaveURL(/\/spells\/\d+/);

  await page.goBack();
  await expect(page).toHaveURL(/classes=Magician/);
  await expect(spellLink).toBeVisible();
});

test("removing the last item filter returns to an empty search", async ({ page }) => {
  await page.goto("/items?q=cloak");
  await expect(page.locator('main a[href^="/items/"]').first()).toBeVisible();
  await page.getByRole("button", { name: /remove.*cloak/i }).click();
  await expect(page).toHaveURL(/\/items$/);
  await expect(page.locator('main a[href^="/items/"]')).toHaveCount(0);
});

test("npc filters work without a name", async ({ page }) => {
  await page.goto("/npcs?minLevel=50");
  await expect(page.locator('main a[href^="/npcs/"]').first()).toBeVisible();
});

test("zone era links resolve aliases and ignore unknown values", async ({ page }) => {
  await page.goto("/zones?era=ruins-of-kunark");
  await expect(page.locator('select[name="era"]')).toHaveValue("Ruins of Kunark");
  await page.goto("/zones?era=s");
  await expect(page.locator('select[name="era"]')).toHaveValue("");
});

test("a slow search still returns to the scroll position on Back", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto("/npcs?minLevel=50");
  const main = page.locator("#main-content");
  const link = page.locator("#main-content tbody a").nth(12);
  await link.scrollIntoViewIfNeeded();
  await main.evaluate((element) => element.scrollBy(0, 200));
  const scrolled = await main.evaluate((element) => element.scrollTop);
  await link.click();
  await expect(page).toHaveURL(/\/(npcs|zones)\/[^?]+$/);

  await page.evaluate(() => sessionStorage.clear());
  await page.route("**/api/npcs*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 4_500));
    await route.continue();
  });
  await page.goBack();
  await expect.poll(() => main.evaluate((element) => element.scrollTop), { timeout: 12_000 }).toBeGreaterThan(scrolled - 5);
});

test("numeric searches open on the record with that ID", async ({ page }) => {
  await page.goto("/?q=1001");
  await expect(page.locator('#main-content a[href$="/1001"]').first()).toBeVisible({ timeout: 20_000 });
});

for (const [path, field] of [
  ["/items?q=cloak", "Item name or ID"],
  ["/npcs?q=guard", "NPC name or ID"]
] as const) {
  test(`text typed while ${path} is clearing is kept`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator("#main-content tbody a").first()).toBeVisible({ timeout: 20_000 });

    // Locally the navigation lands too quickly to type in the gap.
    await page.route(/_rsc=/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 800));
      await route.continue();
    });
    await page.getByRole("button", { name: /Remove Name/ }).click();
    const input = page.getByRole("searchbox", { name: field });
    await input.fill("abc");
    await expect(page).not.toHaveURL(/q=/);
    await page.waitForTimeout(500);
    await expect(input).toHaveValue("abc");
  });
}

test("back restores the search that was cleared", async ({ page }) => {
  await page.goto("/npcs?q=guard");
  await page.getByRole("button", { name: /Remove Name/ }).click();
  await expect(page).not.toHaveURL(/q=/);
  await page.goBack();
  await expect(page.getByRole("searchbox", { name: "NPC name or ID" })).toHaveValue("guard");
});
