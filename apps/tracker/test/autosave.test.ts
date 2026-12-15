import { describe, expect, it } from "bun:test";

import { AutoSaveController, type AutoSaveStatus, mergeAutoSaveStatuses } from "../src/autosave";

function createFakeTimers() {
  let nextId = 1;
  const pending = new Map<number, () => void>();
  const scheduleTimer = (fn: () => void) => {
    const id = nextId++;
    pending.set(id, fn);
    return id as unknown as ReturnType<typeof setTimeout>;
  };
  const cancelTimer = (handle: ReturnType<typeof setTimeout>) => {
    pending.delete(handle as unknown as number);
  };
  const flushTimers = () => {
    const callbacks = Array.from(pending.values());
    pending.clear();
    for (const cb of callbacks) cb();
  };
  return {
    scheduleTimer,
    cancelTimer,
    flushTimers,
    pendingCount: () => pending.size,
  };
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("AutoSaveController", () => {
  it("debounces rapid edits into a single save and emits status transitions", async () => {
    const timers = createFakeTimers();
    const statuses: AutoSaveStatus["kind"][] = [];
    const saved: string[] = [];

    const controller = new AutoSaveController<string>({
      initialValue: "Initial",
      isEqual: (a, b) => a === b,
      save: async (value) => {
        saved.push(value);
      },
      onStatusChange: (status) => statuses.push(status.kind),
      scheduleTimer: timers.scheduleTimer,
      cancelTimer: timers.cancelTimer,
    });

    controller.notifyChange("Draft 1");
    controller.notifyChange("Draft 2");
    expect(timers.pendingCount()).toBe(1);
    expect(saved).toEqual([]);
    expect(controller.getStatus()).toEqual({ kind: "pending" });

    timers.flushTimers();
    await Promise.resolve();

    expect(saved).toEqual(["Draft 2"]);
    expect(controller.getStatus()).toEqual({ kind: "saved" });
    expect(statuses).toEqual(["pending", "saving", "saved"]);
  });

  it("treats the value a save resolves as the stored snapshot", async () => {
    const timers = createFakeTimers();
    const saved: string[] = [];

    const controller = new AutoSaveController<string>({
      initialValue: "draft",
      isEqual: (a, b) => a === b,
      save: async (value) => {
        saved.push(value);
        return `${value} (stored)`;
      },
      scheduleTimer: timers.scheduleTimer,
      cancelTimer: timers.cancelTimer,
    });

    await controller.flush("edited");
    expect(saved).toEqual(["edited"]);
    controller.notifyChange("edited (stored)");
    expect(timers.pendingCount()).toBe(0);
    expect(controller.getStatus()).toEqual({ kind: "saved" });
  });

  it("skips saving when the value returns to the last saved snapshot", () => {
    const timers = createFakeTimers();
    const saved: string[] = [];

    const controller = new AutoSaveController<string>({
      initialValue: "Same",
      isEqual: (a, b) => a === b,
      save: async (value) => {
        saved.push(value);
      },
      scheduleTimer: timers.scheduleTimer,
      cancelTimer: timers.cancelTimer,
    });

    controller.notifyChange("Changed");
    expect(timers.pendingCount()).toBe(1);
    controller.notifyChange("Same");
    expect(timers.pendingCount()).toBe(0);
    expect(controller.getStatus()).toEqual({ kind: "saved" });
    expect(saved).toEqual([]);
  });

  it("flushes pending changes immediately on close including overrideLatest", async () => {
    const timers = createFakeTimers();
    const saved: string[] = [];

    const controller = new AutoSaveController<string>({
      initialValue: "Start",
      isEqual: (a, b) => a === b,
      save: async (value) => {
        saved.push(value);
      },
      scheduleTimer: timers.scheduleTimer,
      cancelTimer: timers.cancelTimer,
    });

    controller.notifyChange("Edited");
    await controller.flush("Edited + pending label");

    expect(timers.pendingCount()).toBe(0);
    expect(saved).toEqual(["Edited + pending label"]);
    expect(controller.getStatus()).toEqual({ kind: "saved" });
  });

  it("serializes edits made while a save is in flight and flushes the latest value on close", async () => {
    const timers = createFakeTimers();
    const first = deferred();
    const second = deferred();
    const saved: string[] = [];

    const controller = new AutoSaveController<string>({
      initialValue: "v0",
      isEqual: (a, b) => a === b,
      save: async (value) => {
        saved.push(value);
        if (saved.length === 1) await first.promise;
        else await second.promise;
      },
      scheduleTimer: timers.scheduleTimer,
      cancelTimer: timers.cancelTimer,
    });

    controller.notifyChange("v1");
    timers.flushTimers();
    expect(saved).toEqual(["v1"]);
    expect(controller.getStatus()).toEqual({ kind: "saving" });

    controller.notifyChange("v2");
    const flushPromise = controller.flush("v3");
    expect(saved).toEqual(["v1"]);

    first.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(saved).toEqual(["v1", "v3"]);

    second.resolve();
    await flushPromise;
    expect(controller.getStatus()).toEqual({ kind: "saved" });
  });

  it("blocks saving on validation failure and recovers once valid", async () => {
    const timers = createFakeTimers();
    const saved: string[] = [];

    const controller = new AutoSaveController<string>({
      initialValue: "Valid",
      isEqual: (a, b) => a === b,
      validate: (value) => (value.trim().length === 0 ? "Title required" : null),
      save: async (value) => {
        saved.push(value);
      },
      scheduleTimer: timers.scheduleTimer,
      cancelTimer: timers.cancelTimer,
    });

    controller.notifyChange("   ");
    expect(timers.pendingCount()).toBe(0);
    expect(controller.getStatus()).toEqual({ kind: "invalid", reason: "Title required" });
    await controller.flush();
    expect(saved).toEqual([]);

    controller.notifyChange("Recovered");
    timers.flushTimers();
    await Promise.resolve();
    expect(saved).toEqual(["Recovered"]);
    expect(controller.getStatus()).toEqual({ kind: "saved" });
  });

  it("cancels pending writes and waits for an in-flight save before resolving cancel()", async () => {
    const timers = createFakeTimers();
    const inFlight = deferred();
    const saved: string[] = [];

    const controller = new AutoSaveController<string>({
      initialValue: "v0",
      isEqual: (a, b) => a === b,
      save: async (value) => {
        saved.push(value);
        await inFlight.promise;
      },
      scheduleTimer: timers.scheduleTimer,
      cancelTimer: timers.cancelTimer,
    });

    controller.notifyChange("v1");
    timers.flushTimers();
    controller.notifyChange("v2");

    let cancelResolved = false;
    const cancelPromise = controller.cancel().then(() => {
      cancelResolved = true;
    });
    await Promise.resolve();
    expect(cancelResolved).toBe(false);
    expect(timers.pendingCount()).toBe(0);

    inFlight.resolve();
    await cancelPromise;
    expect(cancelResolved).toBe(true);
    expect(saved).toEqual(["v1"]);

    await controller.flush("v3");
    expect(saved).toEqual(["v1"]);
  });

  it("reports save errors and retries when flushed again", async () => {
    const timers = createFakeTimers();
    const errors: unknown[] = [];
    let attempts = 0;

    const controller = new AutoSaveController<string>({
      initialValue: "v0",
      isEqual: (a, b) => a === b,
      save: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error("Disk busy");
      },
      onError: (err) => errors.push(err),
      scheduleTimer: timers.scheduleTimer,
      cancelTimer: timers.cancelTimer,
    });

    controller.notifyChange("v1");
    timers.flushTimers();
    await Promise.resolve();
    await Promise.resolve();

    expect(errors).toHaveLength(1);
    expect(controller.getStatus()).toEqual({ kind: "error", message: "Disk busy" });
    expect(controller.hasUnsavedChanges()).toBe(true);

    await controller.flush();
    expect(attempts).toBe(2);
    expect(controller.getStatus()).toEqual({ kind: "saved" });
  });

  it("handles back-to-back synchronous flushes without dropping updates", async () => {
    const timers = createFakeTimers();
    const saved: string[] = [];

    const controller = new AutoSaveController<string>({
      initialValue: "v0",
      isEqual: (a, b) => a === b,
      save: async (value) => {
        saved.push(value);
      },
      scheduleTimer: timers.scheduleTimer,
      cancelTimer: timers.cancelTimer,
    });

    // First flush is a synchronous no-op; second flush right after must still run.
    const noopFlush = controller.flush();
    const realFlush = controller.flush("v1");
    await Promise.all([noopFlush, realFlush]);

    expect(saved).toEqual(["v1"]);
    expect(controller.hasUnsavedChanges()).toBe(false);
    expect(controller.getStatus()).toEqual({ kind: "saved" });
  });

  it("supports resume() after cancel() so a failed delete does not break autosave", async () => {
    const timers = createFakeTimers();
    const saved: string[] = [];

    const controller = new AutoSaveController<string>({
      initialValue: "v0",
      isEqual: (a, b) => a === b,
      save: async (value) => {
        saved.push(value);
      },
      scheduleTimer: timers.scheduleTimer,
      cancelTimer: timers.cancelTimer,
    });

    controller.notifyChange("v1");
    await controller.cancel();
    expect(saved).toEqual([]);

    controller.resume();
    controller.notifyChange("v2");
    timers.flushTimers();
    await Promise.resolve();

    expect(saved).toEqual(["v2"]);
    expect(controller.getStatus()).toEqual({ kind: "saved" });
  });

  it("updates lastSaved when an in-flight save completes during cancel() before resume()", async () => {
    const timers = createFakeTimers();
    const inFlight = deferred();
    const saved: string[] = [];

    const controller = new AutoSaveController<string>({
      initialValue: "A",
      isEqual: (a, b) => a === b,
      save: async (value) => {
        saved.push(value);
        if (saved.length === 1) await inFlight.promise;
      },
      scheduleTimer: timers.scheduleTimer,
      cancelTimer: timers.cancelTimer,
    });

    controller.notifyChange("B");
    timers.flushTimers();
    controller.notifyChange("A");

    const cancelPromise = controller.cancel();
    inFlight.resolve();
    await cancelPromise;

    controller.resume();
    controller.notifyChange("A");
    expect(controller.hasUnsavedChanges()).toBe(true);
    await controller.flush();
    expect(saved).toEqual(["B", "A"]);
  });

  it("preserves in-flight tracking when a callback triggers a re-entrant flush", async () => {
    const timers = createFakeTimers();
    const secondSave = deferred();
    const saved: string[] = [];
    let retryPromise: Promise<void> | null = null;

    const controller = new AutoSaveController<string>({
      initialValue: "v0",
      isEqual: (a, b) => a === b,
      save: async (value) => {
        saved.push(value);
        if (saved.length === 1) throw new Error("First failed");
        await secondSave.promise;
      },
      onError: () => {
        retryPromise = controller.flush("v2");
      },
      scheduleTimer: timers.scheduleTimer,
      cancelTimer: timers.cancelTimer,
    });

    await controller.flush("v1");
    expect(saved).toEqual(["v1", "v2"]);
    expect(retryPromise).not.toBeNull();

    // Calling cancel() must still await the re-entrant v2 save before resolving.
    let cancelResolved = false;
    const cancelPromise = controller.cancel().then(() => {
      cancelResolved = true;
    });
    await Promise.resolve();
    expect(cancelResolved).toBe(false);

    secondSave.resolve();
    await Promise.all([retryPromise, cancelPromise]);
    expect(cancelResolved).toBe(true);
  });
});

describe("mergeAutoSaveStatuses", () => {
  it("shows the status that most needs attention", () => {
    expect(mergeAutoSaveStatuses([])).toEqual({ kind: "saved" });
    expect(mergeAutoSaveStatuses([{ kind: "saved" }, { kind: "pending" }])).toEqual({
      kind: "pending",
    });
    expect(mergeAutoSaveStatuses([{ kind: "saving" }, { kind: "pending" }])).toEqual({
      kind: "saving",
    });
    expect(
      mergeAutoSaveStatuses([
        { kind: "error", message: "x" },
        { kind: "invalid", reason: "y" },
      ]),
    ).toEqual({ kind: "error", message: "x" });
  });
});
