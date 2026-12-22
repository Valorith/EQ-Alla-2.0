import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";
import path from "node:path";

export default function nextConfig(phase) {
  return {
    allowedDevOrigins: ["127.0.0.1"],
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? ".next-dev" : ".next",
    output: "standalone",
    poweredByHeader: false,
    // Send every page's metadata in the initial <head> instead of streaming it in
    // later. Streamed tags could survive a client navigation and leave two
    // canonical links behind, and pages wait on the same query regardless.
    htmlLimitedBots: /.*/,
    async headers() {
      // Artwork file names are not hashed, so cache for a day and refresh in the background.
      const artwork = [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }];
      return ["/assets/:path*", "/coins/:path*", "/eq-wallpaper-:name"].map((source) => ({ source, headers: artwork }));
    },
    outputFileTracingRoot: path.join(process.cwd(), "../.."),
    transpilePackages: ["@eq-alla/data", "@eq-alla/ui"]
  };
}
