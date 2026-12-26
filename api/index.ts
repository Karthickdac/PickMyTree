// Vercel serverless entry point for the Pick My Tree API.
// The Express app lives in artifacts/api-server; this adapter only mounts it
// so /api/* requests on the Vercel deployment reach the same routes.
// Background intervals from artifacts/api-server/src/index.ts intentionally
// do not run in a serverless function.
import type { IncomingMessage, ServerResponse } from "node:http";

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

let cached: Handler | null = null;

async function loadApp(): Promise<Handler> {
  if (!cached) {
    const mod = await import("../artifacts/api-server/src/app");
    cached = mod.default as unknown as Handler;
  }
  return cached;
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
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
