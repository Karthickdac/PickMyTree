// Vercel serverless entry point for the Pick My Tree API.
// The Express app is bundled to artifacts/api-server/dist/app.mjs during the
// Vercel build (see the project build command); this adapter mounts it so
// /api/* requests reach the same routes. Background intervals from
// artifacts/api-server/src/index.ts intentionally do not run serverlessly.
let cached = null;

async function loadApp() {
  if (!cached) {
    const mod = await import("../artifacts/api-server/dist/app.mjs");
    cached = mod.default;
  }
  return cached;
}

export default async function handler(req, res) {
  if (!process.env.DATABASE_URL) {
    res.statusCode = 503;
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({
        error:
          "The Pick My Tree API is not configured yet. Please try again later.",
      }),
    );
    return;
  }
  const app = await loadApp();
  app(req, res);
}
