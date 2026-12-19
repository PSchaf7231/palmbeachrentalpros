import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";

export const Route = createFileRoute("/api/rental-lead")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Imported inside the handler so GHL_WEBHOOK_URL handling stays on the server.
        const { postRentalLead } = await import("@/lib/lead/submit.server");
        return postRentalLead(request);
      },
    },
  },
});
