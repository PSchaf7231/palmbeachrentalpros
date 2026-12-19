import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";

export const Route = createFileRoute("/api/alerts")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Imported inside the handler so Spark and the database stay on the server.
        const { postAlertRequest } = await import("@/lib/alerts/create.server");
        return postAlertRequest(request);
      },
    },
  },
});
