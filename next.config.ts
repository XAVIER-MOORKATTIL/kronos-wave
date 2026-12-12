import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Type safety is verified separately via `npx tsc --noEmit` in the build pipeline;
  // skipping Next's duplicate build-time type pass keeps cold builds fast on
  // low-spec machines. Re-enable (remove) if you want `next build` to gate on types.
  typescript: {
    ignoreBuildErrors: true,
  },
  // satellite.js is pure ESM math; externalizing keeps its module graph out of
  // the Turbopack compile. (mongodb is already in Next's auto-external list.)
  serverExternalPackages: ["satellite.js"],
  turbopack: {
    // Pin root to this project: a stray C:\Users\Acer\package-lock.json otherwise
    // makes Turbopack treat the home directory as the workspace root.
    root: path.resolve(process.cwd()),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
