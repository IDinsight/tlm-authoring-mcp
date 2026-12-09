/*
 * Store-backed context discovery: refreshAvailableContexts() reads the store's
 * namespaces and installs the parsed teaching contexts, so listAvailableContexts()
 * reports what the STORE holds rather than what the on-disk sources/ tree holds.
 * Catalog partitions are filtered out; the list is sorted.
 *
 * Cleanup matters: the installed list is a module-global snapshot, so we clear
 * it (and the injected store) after each test to avoid leaking into others.
 */
import { describe, it, expect, afterEach } from "vitest";
import { activateContext, refreshAvailableContexts } from "../activate.js";
import { listAvailableContexts, setAvailableContexts } from "../context/index.js";
import { createMemoryKgStore, __setKgStoreForTest, kgNamespace } from "../kg-store/index.js";
import { catalogNamespace, SHARED_CATALOG_NAMESPACE } from "../kg-recipes/index.js";

afterEach(() => {
  setAvailableContexts(null);   // back to the disk-scan fallback
  __setKgStoreForTest(null);
});

describe("refreshAvailableContexts", () => {
  it("installs the store's curriculum namespaces as contexts, sorted, catalog excluded", async () => {
    const store = createMemoryKgStore();
    // Two curriculum namespaces (out of order) + both catalog partitions.
    await store.ensurePointer(kgNamespace("senegal", "ci", "maths"), "a");
    await store.ensurePointer(kgNamespace("nigeria", "primary-1-3", "maths"), "a");
    await store.ensurePointer(catalogNamespace("senegal"), "a");
    await store.ensurePointer(SHARED_CATALOG_NAMESPACE, "a");
    __setKgStoreForTest(store);

    await refreshAvailableContexts();

    expect(listAvailableContexts()).toEqual([
      { workspace: "nigeria", grade: "primary-1-3", subject: "maths" },
      { workspace: "senegal", grade: "ci", subject: "maths" },
    ]);
  });

  it("installs an empty list when the store has no namespaces (not the disk scan)", async () => {
    __setKgStoreForTest(createMemoryKgStore());
    await refreshAvailableContexts();
    expect(listAvailableContexts()).toEqual([]);
  });
});

// A retired graph keeps its data but is no longer offered; asking for it by name
// says what replaced it (scripts/retire-kg.mjs).
describe("refreshAvailableContexts — retired namespaces", () => {
  const retiredWolof = {
    namespace: kgNamespace("senegal", "ci", "reading-wolof"),
    replacedBy: kgNamespace("senegal", "ci", "reading"),
    at: "2026-12-10T09:00:00.000Z",
    by: "test",
  };
  const retireAudit = { id: "audit-retire", ts: retiredWolof.at, actor: { sub: "test" }, namespace: retiredWolof.namespace, eventType: "retire" as const };

  async function storeWithWolofRetired() {
    const store = createMemoryKgStore();
    await store.ensurePointer(kgNamespace("senegal", "ci", "reading"), "a");
    await store.ensurePointer(retiredWolof.namespace, "a");
    await store.setRetirement(retiredWolof.namespace, retiredWolof, retireAudit as never);
    __setKgStoreForTest(store);
    await refreshAvailableContexts();
    return store;
  }

  it("leaves a retired namespace out of the list", async () => {
    await storeWithWolofRetired();
    expect(listAvailableContexts()).toEqual([{ workspace: "senegal", grade: "ci", subject: "reading" }]);
  });

  it("refuses set_context on it, naming the replacement", async () => {
    await storeWithWolofRetired();
    const result = await activateContext("senegal", "ci", "reading-wolof");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("replaced by 'senegal/ci/reading'");
  });

  it("offers it again once the retirement is undone", async () => {
    const store = await storeWithWolofRetired();
    await store.setRetirement(retiredWolof.namespace, null, { ...retireAudit, id: "audit-undo" } as never);
    await refreshAvailableContexts();
    expect(listAvailableContexts()).toContainEqual({ workspace: "senegal", grade: "ci", subject: "reading-wolof" });
  });
});
