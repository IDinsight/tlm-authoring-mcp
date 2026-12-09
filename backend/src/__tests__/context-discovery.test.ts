/*
 * Store-backed context discovery: refreshAvailableContexts() reads the store's
 * namespaces and installs the parsed teaching contexts, so listAvailableContexts()
 * reports what the STORE holds rather than what the on-disk sources/ tree holds.
 * Catalog partitions are filtered out; the list is sorted.
 *
 * A miss in activateContext re-reads that list (throttled), so a graph imported
 * after boot is reachable without a restart.
 *
 * Cleanup matters: the installed list is a module-global snapshot, so we clear
 * it (and the injected store) after each test to avoid leaking into others.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { refreshAvailableContexts, activateContext, RELIST_ON_MISS_INTERVAL_MS, __resetRelistThrottleForTest } from "../activate.js";
import { listAvailableContexts, setAvailableContexts, newSessionState, runInSession } from "../context/index.js";
import { seedStore, fixtureContexts, CI_MATHS } from "./index.js";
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

// A graph imported after the server booted must be reachable on the first
// set_context, without a redeploy: the boot-time list is re-read on a miss.
describe("activateContext re-lists the store on a miss", () => {
  // seedStore picks its contexts from the installed list, which the suite above
  // leaves empty.
  beforeEach(() => setAvailableContexts(fixtureContexts()));
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    __resetRelistThrottleForTest();
    setAvailableContexts(fixtureContexts()); // the list every other suite expects
  });

  it("activates a namespace imported after boot on the first try", async () => {
    const store = await seedStore({ only: [CI_MATHS] }); // the import, run from a laptop
    setAvailableContexts([]); // what the server listed at boot, before that import
    __setKgStoreForTest(store);
    const listing = vi.spyOn(store, "listNamespaces");

    const result = await runInSession(newSessionState(), () => activateContext("senegal", "ci", "maths"));

    expect(result).toMatchObject({ ok: true });
    expect(listing).toHaveBeenCalledTimes(1);
    expect(listAvailableContexts()).toEqual([{ workspace: "senegal", grade: "ci", subject: "maths" }]);
  });

  it("still refuses a name the store does not hold, re-listing at most once a minute", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const store = await seedStore({ only: [CI_MATHS] });
    __setKgStoreForTest(store);
    const listing = vi.spyOn(store, "listNamespaces");
    const activateTypo = () => runInSession(newSessionState(), () => activateContext("senegal", "ci", "mahts"));
    const refusal = "No graph found in the store for workspace 'senegal' / grade 'ci' / subject 'mahts'. Import it first.";

    const first = await activateTypo();
    const second = await activateTypo();
    expect(first).toMatchObject({ ok: false, error: refusal });
    expect(second).toMatchObject({ ok: false, error: refusal });
    expect(listing).toHaveBeenCalledTimes(1); // the retry inside the minute read nothing

    vi.advanceTimersByTime(RELIST_ON_MISS_INTERVAL_MS);
    await activateTypo();
    expect(listing).toHaveBeenCalledTimes(2); // a minute later, the name may be looked up again
  });

  it("shares one store read between simultaneous misses", async () => {
    const store = await seedStore({ only: [CI_MATHS] });
    setAvailableContexts([]);
    __setKgStoreForTest(store);
    const listing = vi.spyOn(store, "listNamespaces");

    const results = await Promise.all([
      runInSession(newSessionState(), () => activateContext("senegal", "ci", "maths")),
      runInSession(newSessionState(), () => activateContext("senegal", "ci", "nope")),
    ]);

    expect(results.map((r) => r.ok)).toEqual([true, false]);
    expect(listing).toHaveBeenCalledTimes(1);
  });

  it("refuses as before when the re-list itself fails", async () => {
    setAvailableContexts([]);
    const store = createMemoryKgStore();
    vi.spyOn(store, "listNamespaces").mockRejectedValue(new Error("store unreachable"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    __setKgStoreForTest(store);

    const result = await runInSession(newSessionState(), () => activateContext("senegal", "ci", "maths"));

    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("Import it first.") });
  });
});
