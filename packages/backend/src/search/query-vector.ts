// The vector of a search query, shared by memory search and skill search.
import type { Store } from "../db/open.js";
import { embed, embedderAvailable, embedderLoaded } from "../embed/model.js";

/** "always" loads the model if it must; "if-loaded" uses meaning-based search only once the model is loaded. */
export type VectorMode = "always" | "if-loaded";

/** The query's vector, or null with no model (or if the model fails): search then stays keyword-only. */
export async function embedQuery(
  store: Store,
  text: string,
  vectors: VectorMode,
): Promise<Float32Array | null> {
  if (!embedderAvailable(store.dataDir)) return null;
  if (vectors === "if-loaded" && !embedderLoaded(store.dataDir)) return null;
  try {
    return (await embed(store.dataDir, [text], "query"))[0] ?? null;
  } catch {
    return null;
  }
}
