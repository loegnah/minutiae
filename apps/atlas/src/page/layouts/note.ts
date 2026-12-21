import { connectedObjects } from "../../objectGraph";
import { type ObjectRef, refOf } from "../../objectIndex";
import { chip, objectChip, panel } from "../blocks";
import { type LayoutContext, type ModelEnv, defineLayout } from "../context";
import { objectHeader } from "../header";
import { CREATED_KEY } from "./common";

export interface NoteModel {
  /** Objects linked in either direction. */
  connected: ObjectRef[];
}

export function noteModel({ object, graph }: ModelEnv): NoteModel {
  return { connected: connectedObjects(graph, object.path).map(refOf) };
}

function above(ctx: LayoutContext, _model: NoteModel, container: HTMLElement): void {
  objectHeader(container, ctx, { hiddenKeys: [CREATED_KEY] });
}

function below(ctx: LayoutContext, model: NoteModel, container: HTMLElement): void {
  const { body } = panel(container, { title: "연결", count: model.connected.length });
  body.addClass("atlas-row");
  if (model.connected.length === 0) chip(body, { label: "연결된 객체 없음" });
  for (const ref of model.connected) objectChip(body, ref, ctx.actions.openObject);
}

export const noteLayout = defineLayout<NoteModel>({ model: noteModel, above, below });
