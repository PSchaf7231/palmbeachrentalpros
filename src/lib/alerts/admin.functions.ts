import { createServerFn } from "@tanstack/react-start";

export const getAdminPage = createServerFn({ method: "GET" }).handler(async () => {
  // Imported inside the handler so the database client stays on the server.
  const { loadAdminPageData } = await import("./admin.server");
  return loadAdminPageData();
});
