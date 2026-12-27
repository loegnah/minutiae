import { extractNoteBody } from "@minutiae/shared/noteBody";
import { isInSecretsFolder } from "@minutiae/shared/objectFolders";
import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";

import { type AtlasObject, type ObjectRef, refOf } from "../../objectIndex";
import { card, layoutGrid, metaLine, objectList } from "../../page/blocks";
import { type KeyDocument, emptyKeyDocument, parseKeyBody } from "../../page/keyDocument";
import { toValueList } from "../../page/wikilink";
import { compareTitles, defineIndex, descriptionOf } from "../common";
import type { HomeEnv } from "../types";

const OAUTH_KEY = "mnt_oauth";

export interface KeyCard {
  ref: ObjectRef;
  secret: boolean;
  description: string | null;
  accountCount: number;
  oauthCount: number;
  apiKeyCount: number;
  envCount: number;
}

export interface KeyIndexModel {
  cards: KeyCard[];
}

function keyDocOf(env: HomeEnv, path: string): KeyDocument {
  const lines = env.lines(path);
  return lines ? parseKeyBody(extractNoteBody(lines.join("\n"))) : emptyKeyDocument();
}

function oauthCountOf(object: AtlasObject): number {
  return toValueList(object.frontmatter[OAUTH_KEY]).length;
}

function summaryParts(item: KeyCard): string[] {
  const parts: string[] = [];
  if (item.accountCount > 0) parts.push(`계정 ${item.accountCount}`);
  if (item.oauthCount > 0) parts.push(`OAuth ${item.oauthCount}`);
  if (item.apiKeyCount > 0) parts.push(`API ${item.apiKeyCount}`);
  if (item.envCount > 0) parts.push(`.env ${item.envCount}`);
  return parts;
}

export const keyIndex = defineIndex<KeyIndexModel>({
  type: "key",
  sort: "이름",
  chips: () => [
    { id: "vis:secret", label: "Secret", group: "visibility" },
    { id: "vis:public", label: "Public", group: "visibility" },
    { id: "kind:account", label: "아이디/비번", group: "kind" },
    { id: "kind:oauth", label: "OAuth", group: "kind" },
    { id: "kind:api", label: "API Key", group: "kind" },
    { id: "kind:env", label: ".env", group: "kind" },
  ],
  passes: (env, object, chipId) => {
    if (chipId === "vis:secret") return isInSecretsFolder(object.path);
    if (chipId === "vis:public") return !isInSecretsFolder(object.path);
    if (chipId === "kind:oauth") return oauthCountOf(object) > 0;
    const doc = keyDocOf(env, object.path);
    if (chipId === "kind:account") return doc.accounts.length > 0;
    if (chipId === "kind:api") return doc.apiKeys.length > 0;
    if (chipId === "kind:env") return doc.envs.length > 0;
    return false;
  },
  model: (env, objects) => ({
    cards: objects
      .map((object): KeyCard => {
        const doc = keyDocOf(env, object.path);
        return {
          ref: refOf(object),
          secret: isInSecretsFolder(object.path),
          description: descriptionOf(object),
          accountCount: doc.accounts.length,
          oauthCount: oauthCountOf(object),
          apiKeyCount: doc.apiKeys.length,
          envCount: doc.envs.length,
        };
      })
      .sort((a, b) => compareTitles(a.ref, b.ref)),
  }),
  firstPath: (model) => model.cards[0]?.ref.path ?? null,
  render({ actions }, model, container) {
    if (model.cards.length === 0) {
      objectList(container, [], "일치하는 key 없음");
      return;
    }
    const grid = layoutGrid(container, "three");
    for (const item of model.cards) {
      const { body } = card(grid, {
        title: item.ref.title,
        id: item.ref.id,
        glyph: TYPE_LOOKS.key.glyph,
        aside: item.secret ? "🔒 Secret" : undefined,
        onOpen: (newLeaf) => actions.openObject(item.ref.path, newLeaf),
        onContextMenu: (event) => actions.showObjectMenu(item.ref.path, event),
      });
      if (item.description) body.createDiv({ cls: "atlas-card-sub", text: item.description });
      const parts = summaryParts(item);
      if (parts.length > 0) metaLine(body, parts);
    }
  },
});
