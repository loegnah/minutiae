import { SHARED_FRONTMATTER_KEYS } from "@minutiae/shared/frontmatterKeys";
import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";
import { Notice } from "obsidian";
import type { App, TFile } from "obsidian";

import {
  type CreatePlan,
  type CreatedObject,
  createObject,
  formatCreatedAt,
  isTrackerArea,
  planRetype,
} from "./create";
import { chooseOne, promptTitle } from "./dialogs";
import type { ObjectIndex, ObjectRef } from "./objectIndex";
import { createObjectVault } from "./obsidianVault";
import { renderObjectRow } from "./page/linkPicker";
import { OBJECT_TYPES, type ObjectType } from "./schema";

function reportFailure(error: unknown): void {
  console.error("Minutiae Atlas: could not create the note.", error);
  new Notice(error instanceof Error ? error.message : "Could not create the note.");
}

/** Asks for the title when the plan has none; null when the user cancels or the note fails. */
export async function createFromPlan(app: App, plan: CreatePlan): Promise<CreatedObject | null> {
  const title =
    plan.title ??
    (await promptTitle(app, {
      heading: `New ${plan.type}`,
      initial: plan.titleHint,
    }));
  if (!title) return null;
  try {
    return await createObject(createObjectVault(app), plan.type, title, plan.prefill);
  } catch (error) {
    reportFailure(error);
    return null;
  }
}

export function chooseObjectRef(
  app: App,
  choices: readonly ObjectRef[],
  placeholder: string,
): Promise<ObjectRef | null> {
  return chooseOne(app, choices, {
    placeholder,
    text: (ref) => [ref.id, ref.title].filter(Boolean).join(" "),
    render: (ref, element) => renderObjectRow(element, ref),
  });
}

/** Makes the active note an object of a type the user picks, under a new id. */
export async function setObjectType(app: App, objects: ObjectIndex, file: TFile): Promise<void> {
  if (isTrackerArea(file.path)) {
    new Notice("Areas belong to the tracker, so their type stays.");
    return;
  }
  const current = objects.get(file.path);
  const type = await chooseOne<ObjectType>(
    app,
    OBJECT_TYPES.filter((candidate) => candidate !== current?.type),
    {
      placeholder: "Set object type",
      text: (candidate) => TYPE_LOOKS[candidate].label,
      render: (candidate, element) => {
        element.addClass("atlas-suggestion");
        element.createSpan({ cls: "atlas-suggestion-glyph", text: TYPE_LOOKS[candidate].glyph });
        element.createSpan({ cls: "atlas-suggestion-title", text: TYPE_LOOKS[candidate].label });
      },
    },
  );
  if (!type) return;

  try {
    const plan = await planRetype(createObjectVault(app), type, current?.title ?? file.basename);
    if (!plan.ok) {
      new Notice(
        plan.reason === "exists" ? `"${plan.path}" already exists.` : "The note has no title.",
      );
      return;
    }
    await app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
      frontmatter[SHARED_FRONTMATTER_KEYS.object] = type;
      const created = frontmatter[SHARED_FRONTMATTER_KEYS.created];
      if (created === undefined || created === null || created === "") {
        frontmatter[SHARED_FRONTMATTER_KEYS.created] = formatCreatedAt(file.stat.ctime);
      }
    });
    await app.fileManager.renameFile(file, plan.path);
  } catch (error) {
    reportFailure(error);
  }
}
