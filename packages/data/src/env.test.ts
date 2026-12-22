import { afterEach, describe, expect, it, vi } from "vitest";

async function loadSiteUrl(siteUrl: string, railwayDomain: string) {
  vi.resetModules();
  vi.stubEnv("EQ_SITE_URL", siteUrl);
  vi.stubEnv("RAILWAY_PUBLIC_DOMAIN", railwayDomain);
  return (await import("./env")).env.EQ_SITE_URL;
}

describe("site url", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("uses the Railway domain when the configured address is only local", async () => {
    expect(await loadSiteUrl("http://localhost:3000", "alla.example.com")).toBe("https://alla.example.com");
    expect(await loadSiteUrl("", "alla.example.com")).toBe("https://alla.example.com");
  });

  it("keeps a real configured address, and localhost outside Railway", async () => {
    expect(await loadSiteUrl("https://eq.example.com", "alla.example.com")).toBe("https://eq.example.com");
    expect(await loadSiteUrl("http://localhost:3000", "")).toBe("http://localhost:3000");
  });
});
