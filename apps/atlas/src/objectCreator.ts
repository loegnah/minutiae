import { SHARED_FRONTMATTER_KEYS } from "@minutiae/shared/frontmatterKeys";
import { isInSecretsFolder, secretTypeFolder } from "@minutiae/shared/objectFolders";
import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";
import { applyTypeFilter } from "@minutiae/shared/typeQuery";
import { Notice } from "obsidian";
import type { App, TFile } from "obsidian";

import {
  type CreatePlan,
  type CreatedObject,
  createObject,
  formatCreatedAt,
  planRetype,
} from "./create";
import { chooseOne, promptTitle } from "./dialogs";
import { isOwnScreenType } from "./home/types";
import type { ObjectIndex, ObjectRef } from "./objectIndex";
import { createObjectVault } from "./obsidianVault";
import { renderPickerRow } from "./page/linkPicker";
import { type TypeRow, chooserRows, isTypeRow } from "./page/objectQuery";
import { OBJECT_TYPES, type ObjectType, TYPE_SCHEMAS } from "./schema";

function reportFailure(error: unknown): void {
  console.error("Minutiae Atlas: could not create the note.", error);
  new Notice(error instanceof Error ? error.message : "Could not create the note.");
}

/** Asks for the title when the plan has none; null when the user cancels or the note fails. */
export async function createFromPlan(app: App, plan: CreatePlan): Promise<CreatedObject | null> {
  const defaultSecret = plan.secret ?? TYPE_SCHEMAS[plan.type].defaultSecret === true;
  const prompted = plan.title
    ? { title: plan.title, secret: defaultSecret }
    : await promptTitle(app, {
        heading: `New ${plan.type}`,
        initial: plan.titleHint,
        secret: defaultSecret,
      });
  if (!prompted) return null;
  try {
    return await createObject(
      createObjectVault(app),
      plan.type,
      prompted.title,
      plan.prefill,
      Date.now(),
      undefined,
      prompted.secret,
    );
  } catch (error) {
    reportFailure(error);
    return null;
  }
}

export async function chooseObjectRef(
  app: App,
  choices: readonly ObjectRef[],
  placeholder: string,
  byType = false,
): Promise<ObjectRef | null> {
  const picked = await chooseOne<ObjectRef | TypeRow>(app, choices, {
    placeholder,
    text: (row) => (isTypeRow(row) ? row.typeRow : row.title),
    render: (row, element) => renderPickerRow(element, row),
    search: (query) => chooserRows(choices, query, byType),
    refine: (row, input) => (isTypeRow(row) ? applyTypeFilter(input, row.typeRow) : null),
  });
  return picked && !isTypeRow(picked) ? picked : null;
}

/** Makes the active note an object of a type the user picks, under a new id. */
export async function setObjectType(app: App, objects: ObjectIndex, file: TFile): Promise<void> {
  const current = objects.get(file.path);
  const type = await chooseOne<ObjectType>(
    app,
    OBJECT_TYPES.filter((candidate) => candidate !== current?.type && !isOwnScreenType(candidate)),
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
    const vault = createObjectVault(app);
    const secret = isInSecretsFolder(file.path) || TYPE_SCHEMAS[type].defaultSecret === true;
    const plan = await planRetype(vault, type, current?.title ?? file.basename, secret);
    if (!plan.ok) {
      new Notice(
        plan.reason === "exists" ? `"${plan.path}" already exists.` : "The note has no title.",
      );
      return;
    }
    if (secret) await vault.ensureFolder(secretTypeFolder(type));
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
