export type AutoSaveStatus =
  | { kind: "saved" }
  | { kind: "pending" }
  | { kind: "saving" }
  | { kind: "invalid"; reason: string }
  | { kind: "error"; message: string };

const AUTO_SAVE_STATUS_RANK: Record<AutoSaveStatus["kind"], number> = {
  saved: 0,
  pending: 1,
  saving: 2,
  invalid: 3,
  error: 4,
};

/** One badge for several controllers: the status that most needs attention wins. */
export function mergeAutoSaveStatuses(statuses: readonly AutoSaveStatus[]): AutoSaveStatus {
  let merged: AutoSaveStatus = { kind: "saved" };
  for (const status of statuses) {
    if (AUTO_SAVE_STATUS_RANK[status.kind] > AUTO_SAVE_STATUS_RANK[merged.kind]) merged = status;
  }
  return merged;
}

export interface AutoSaveControllerOptions<T> {
  initialValue: T;
  delayMs?: number;
  isEqual: (a: T, b: T) => boolean;
  validate?: (value: T) => string | null;
  /** May resolve the value as stored, when the store fills in fields the draft left out. */
  save: (value: T) => Promise<T | void>;
  onStatusChange?: (status: AutoSaveStatus) => void;
  onError?: (error: unknown) => void;
  scheduleTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  cancelTimer?: (handle: ReturnType<typeof setTimeout>) => void;
}

const DEFAULT_DEBOUNCE_MS = 600;

export class AutoSaveController<T> {
  private readonly delayMs: number;
  private readonly isEqual: (a: T, b: T) => boolean;
  private readonly validate?: (value: T) => string | null;
  private readonly save: (value: T) => Promise<T | void>;
  private readonly onStatusChange?: (status: AutoSaveStatus) => void;
  private readonly onError?: (error: unknown) => void;
  private readonly scheduleTimer: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  private readonly cancelTimer: (handle: ReturnType<typeof setTimeout>) => void;

  private lastSaved: T;
  private latest: T;
  private status: AutoSaveStatus = { kind: "saved" };
  private timer: ReturnType<typeof setTimeout> | null = null;
  private nextRunId = 1;
  private activeRunId = 0;
  private inFlight: Promise<void> | null = null;
  private flushRequested = false;
  private canceled = false;

  constructor(options: AutoSaveControllerOptions<T>) {
    this.delayMs = options.delayMs ?? DEFAULT_DEBOUNCE_MS;
    this.isEqual = options.isEqual;
    this.validate = options.validate;
    this.save = options.save;
    this.onStatusChange = options.onStatusChange;
    this.onError = options.onError;
    this.scheduleTimer = options.scheduleTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.cancelTimer = options.cancelTimer ?? ((handle) => clearTimeout(handle));
    this.lastSaved = options.initialValue;
    this.latest = options.initialValue;
  }

  getStatus(): AutoSaveStatus {
    return this.status;
  }

  hasUnsavedChanges(): boolean {
    return !this.isEqual(this.latest, this.lastSaved);
  }

  notifyChange(next: T): void {
    if (this.canceled) return;
    this.latest = next;
    this.clearTimer();

    const invalidReason = this.validate?.(next) ?? null;
    if (invalidReason !== null) {
      if (this.activeRunId === 0) {
        this.setStatus({ kind: "invalid", reason: invalidReason });
      }
      return;
    }

    if (this.isEqual(next, this.lastSaved)) {
      if (this.activeRunId === 0) {
        this.setStatus({ kind: "saved" });
      }
      return;
    }

    if (this.activeRunId === 0) {
      this.setStatus({ kind: "pending" });
    }
    this.timer = this.scheduleTimer(() => {
      this.timer = null;
      void this.startLoop();
    }, this.delayMs);
  }

  flush(overrideLatest?: T): Promise<void> {
    if (this.canceled) return Promise.resolve();
    if (overrideLatest !== undefined) {
      this.latest = overrideLatest;
    }
    this.clearTimer();
    this.flushRequested = true;
    if (this.activeRunId !== 0 && this.inFlight) {
      return this.inFlight;
    }
    return this.startLoop();
  }

  cancel(): Promise<void> {
    this.canceled = true;
    this.flushRequested = false;
    this.clearTimer();
    return this.inFlight ?? Promise.resolve();
  }

  resume(): void {
    this.canceled = false;
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      this.cancelTimer(this.timer);
      this.timer = null;
    }
  }

  private setStatus(next: AutoSaveStatus): void {
    if (this.canceled) return;
    const same =
      this.status.kind === next.kind &&
      (next.kind !== "invalid" ||
        (this.status.kind === "invalid" && this.status.reason === next.reason)) &&
      (next.kind !== "error" ||
        (this.status.kind === "error" && this.status.message === next.message));
    if (same) return;
    this.status = next;
    this.onStatusChange?.(next);
  }

  private startLoop(): Promise<void> {
    if (this.canceled) return Promise.resolve();
    if (this.activeRunId !== 0 && this.inFlight) return this.inFlight;
    const runId = this.nextRunId++;
    let resolveTask!: () => void;
    const task = new Promise<void>((resolve) => {
      resolveTask = resolve;
    });
    this.activeRunId = runId;
    this.inFlight = task;
    void this.runLoop(runId).finally(resolveTask);
    return task;
  }

  private finishLoop(runId: number): void {
    if (this.activeRunId === runId) {
      this.activeRunId = 0;
      this.inFlight = null;
    }
  }

  private async runLoop(runId: number): Promise<void> {
    try {
      while (!this.canceled) {
        const candidate = this.latest;
        const invalidReason = this.validate?.(candidate) ?? null;
        if (invalidReason !== null) {
          this.flushRequested = false;
          this.finishLoop(runId);
          this.setStatus({ kind: "invalid", reason: invalidReason });
          return;
        }

        if (this.isEqual(candidate, this.lastSaved)) {
          this.flushRequested = false;
          this.finishLoop(runId);
          this.setStatus({ kind: "saved" });
          return;
        }

        this.setStatus({ kind: "saving" });
        let stored: T | void;
        try {
          stored = await this.save(candidate);
        } catch (error) {
          if (this.canceled) return;
          const message = error instanceof Error ? error.message : "Failed to save.";
          this.flushRequested = false;
          this.finishLoop(runId);
          this.setStatus({ kind: "error", message });
          this.onError?.(error);
          return;
        }

        const savedValue = stored ?? candidate;
        if (this.latest === candidate) this.latest = savedValue;
        this.lastSaved = savedValue;
        if (this.canceled) return;

        if (this.isEqual(this.latest, this.lastSaved)) {
          this.flushRequested = false;
          this.finishLoop(runId);
          this.setStatus({ kind: "saved" });
          return;
        }

        const nextInvalid = this.validate?.(this.latest) ?? null;
        if (nextInvalid !== null) {
          this.flushRequested = false;
          this.finishLoop(runId);
          this.setStatus({ kind: "invalid", reason: nextInvalid });
          return;
        }

        // If flush was requested or the debounce timer already fired mid-flight, save immediately.
        if (this.flushRequested || this.timer === null) {
          continue;
        }

        this.finishLoop(runId);
        this.setStatus({ kind: "pending" });
        return;
      }
    } finally {
      this.finishLoop(runId);
    }
  }
}
