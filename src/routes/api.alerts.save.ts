import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";

export const Route = createFileRoute("/api/alerts/save")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Imported inside the handler so the database client stays on the server.
        const { postSaveRequest } = await import("@/lib/alerts/create.server");
        return postSaveRequest(request);
      },
    },
  },
});
