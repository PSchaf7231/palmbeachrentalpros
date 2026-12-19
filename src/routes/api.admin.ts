import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";

export const Route = createFileRoute("/api/admin")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Imported inside the handler so the database client stays on the server.
        const { postAdmin } = await import("@/lib/alerts/admin.server");
        return postAdmin(request);
      },
    },
  },
});
