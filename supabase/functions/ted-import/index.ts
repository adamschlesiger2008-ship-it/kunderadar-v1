import { createTedImport } from "./handler.ts";

Deno.serve(createTedImport({
  env: (name) => Deno.env.get(name),
  fetch,
  now: Date.now,
}));
