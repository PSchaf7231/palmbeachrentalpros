import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const unsubscribeAlert = createServerFn({ method: "POST" })
  .validator(z.object({ token: z.string().max(200) }))
  .handler(async ({ data }) => {
    // Imported inside the handler so the database client stays on the server.
    const { unsubscribeByToken } = await import("./store.server");
    return unsubscribeByToken(data.token);
  });
