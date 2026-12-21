import { supersedingDecisionPlan } from "../../createPlans";
import { decisionChain, decisionImpact } from "../../objectGraph";
import { type AtlasObject, type ObjectRef, refOf } from "../../objectIndex";
import { type ChainNode, banner, chain, objectList, panel, statusBadge } from "../blocks";
import { type LayoutContext, type ModelEnv, defineLayout } from "../context";
import { dateOnly } from "../format";
import { objectHeader } from "../header";
import {
  CREATED_KEY,
  DATE_KEY,
  type RefRow,
  STATUS_KEY,
  rowItems,
  selfLinktext,
  statusOf,
  taskButton,
  toRow,
} from "./common";

export interface DecisionModel {
  status: string | null;
  date: string | null;
  /** The decision that replaced this one; the banner names it. */
  supersededBy: ObjectRef | null;
  /** Oldest first, with this decision among them. */
  chain: ChainNode[];
  /** True while no decision has replaced this one. */
  inForce: boolean;
  /** The components it names and the other objects its body mentions. */
  impact: RefRow[];
}

export function decisionModel({ object, graph }: ModelEnv): DecisionModel {
  const { older, newer, supersededBy } = decisionChain(graph, object.path);
  const node = (decision: AtlasObject, current: boolean): ChainNode => ({
    ref: refOf(decision),
    status: statusOf(decision),
    current,
  });
  const { components, mentioned } = decisionImpact(graph, object.path);
  return {
    status: statusOf(object),
    date: dateOnly(object.frontmatter[DATE_KEY]),
    supersededBy: supersededBy ? refOf(supersededBy) : null,
    chain: [
      ...[...older].reverse().map((decision) => node(decision, false)),
      node(object, true),
      ...newer.map((decision) => node(decision, false)),
    ],
    inForce: newer.length === 0,
    impact: [
      ...components.map((component) => toRow(component)),
      ...mentioned.map((affected) => toRow(affected, { via: "body" })),
    ],
  };
}

function above(ctx: LayoutContext, model: DecisionModel, container: HTMLElement): void {
  objectHeader(container, ctx, {
    hiddenKeys: [CREATED_KEY],
    before: (element) => {
      const newer = model.supersededBy;
      if (newer) {
        banner(element, {
          text: `${newer.id ?? newer.title}로 대체됨`,
          onOpen: (newLeaf) => ctx.actions.openObject(newer.path, newLeaf),
        });
      }
      if (model.status) statusBadge(element, model.status);
      if (model.date) element.createSpan({ cls: "atlas-figure", text: model.date });
    },
  });
}

function below(ctx: LayoutContext, model: DecisionModel, container: HTMLElement): void {
  const { openObject } = ctx.actions;
  const chainPanel = panel(container, { title: "대체 사슬", count: model.chain.length });
  chain(chainPanel.body, model.chain, model.inForce ? "아직 대체되지 않음" : null, openObject);
  if (model.inForce) {
    taskButton(chainPanel.body.createDiv({ cls: "atlas-panel-foot" }), {
      label: "+ 대체 결정 만들기",
      run: async () => {
        const created = await ctx.actions.createObject(
          supersedingDecisionPlan(ctx.object, selfLinktext(ctx)),
        );
        if (created) {
          await ctx.actions.writeField(ctx.object, STATUS_KEY, {
            kind: "set",
            value: "superseded",
          });
        }
      },
    });
  }

  const impactPanel = panel(container, { title: "영향받는 곳", count: model.impact.length });
  objectList(impactPanel.body, rowItems(model.impact, openObject), "영향받는 곳 없음");
}

export const decisionLayout = defineLayout<DecisionModel>({ model: decisionModel, above, below });
