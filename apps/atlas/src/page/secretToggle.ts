import { canonicalObjectPath, isInSecretsFolder } from "@minutiae/shared/objectFolders";

import type { AtlasObject } from "../objectIndex";
import type { ObjectType } from "../schema";

export type IconRenderer = (element: HTMLElement, icon: string) => void;

export function isSecretOnlyMove(oldPath: string, newPath: string, type: ObjectType): boolean {
  return (
    oldPath !== newPath && canonicalObjectPath(oldPath, type) === canonicalObjectPath(newPath, type)
  );
}

export function createSecretToggle(
  parent: HTMLElement,
  secret: boolean,
  onToggle: () => void,
  renderIcon: IconRenderer,
): HTMLElement {
  const button = parent.createEl("button", { cls: "clickable-icon atlas-secret-toggle" });
  button.type = "button";
  button.createSpan({ cls: "atlas-secret-icon" });
  button.createSpan({ cls: "atlas-secret-label", text: "Secret" });
  syncSecretToggle(button, secret, renderIcon);
  button.addEventListener("click", onToggle);
  return button;
}

/** Updates only the toggle button itself so switching secret leaves the rest of the page intact. */
export function syncSecretToggle(
  button: HTMLElement,
  secret: boolean,
  renderIcon: IconRenderer,
): void {
  button.toggleClass("is-secret", secret);
  button.setAttr("aria-pressed", secret ? "true" : "false");
  button.setAttr(
    "aria-label",
    secret ? "Secret 해제 (AI·MCP에 다시 노출)" : "Secret 설정 (AI·MCP에서 숨김)",
  );
  const icon = button.querySelector<HTMLElement>(".atlas-secret-icon");
  if (icon) renderIcon(icon, secret ? "lock" : "lock-open");
}

export interface SecretMoveTarget {
  getObject(): AtlasObject;
  applyMovedPath(nextPath: string): void;
  renderState(secret: boolean): void;
  move(object: AtlasObject, secret: boolean): Promise<string | null>;
}

/**
 * Serializes secret toggles for one mounted page: the UI flips at once, rapid clicks coalesce to
 * the last choice, and a failed move rolls the button back to the note's real folder state.
 */
export class SecretMoveQueue {
  private desired: boolean | null = null;
  private running = false;
  private generation = 0;

  constructor(private readonly target: SecretMoveTarget) {}

  isBusy(): boolean {
    return this.running || this.desired !== null;
  }

  displayedSecret(): boolean {
    return this.desired ?? isInSecretsFolder(this.target.getObject().path);
  }

  /** Cancels pending UI updates when the view switches to another note. */
  reset(): void {
    this.generation += 1;
    this.desired = null;
    this.running = false;
  }

  toggle(): void {
    const next = !this.displayedSecret();
    this.desired = next;
    this.target.renderState(next);
    if (!this.running) void this.flush(this.generation);
  }

  private async flush(generation: number): Promise<void> {
    this.running = true;
    try {
      while (this.generation === generation && this.desired !== null) {
        const wanted = this.desired;
        const object = this.target.getObject();
        if (isInSecretsFolder(object.path) === wanted) break;
        let movedTo: string | null;
        try {
          movedTo = await this.target.move(object, wanted);
        } catch {
          movedTo = null;
        }
        if (this.generation !== generation) return;
        if (!movedTo) {
          this.desired = null;
          break;
        }
        this.target.applyMovedPath(movedTo);
      }
    } finally {
      if (this.generation === generation) {
        this.desired = null;
        this.running = false;
        this.target.renderState(isInSecretsFolder(this.target.getObject().path));
      }
    }
  }
}
