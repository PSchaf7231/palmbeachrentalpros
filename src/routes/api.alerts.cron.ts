import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";

async function cron(request: Request): Promise<Response> {
  // Imported inside the handler so Spark, the database, and email stay on the server.
  const { handleCron } = await import("@/lib/alerts/run.server");
  return handleCron(request);
}

export const Route = createFileRoute("/api/alerts/cron")({
  server: {
    handlers: {
      GET: async ({ request }) => cron(request),
      POST: async ({ request }) => cron(request),
    },
  },
});
