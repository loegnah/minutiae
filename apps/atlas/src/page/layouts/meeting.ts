import { issueFromActionPlan, nextMeetingPlan } from "../../createPlans";
import {
  meetingActionItems,
  meetingAttendees,
  meetingNeighbors,
  meetingOutputs,
  meetingProjects,
} from "../../objectGraph";
import { type AtlasObject, type ObjectRef, refOf } from "../../objectIndex";
import { actionButton, avatarGroup, bindContextMenu, objectList, panel } from "../blocks";
import { type LayoutContext, type ModelEnv, defineLayout } from "../context";
import { dateOnly, formatDuration, formatWhen, monthDay, plainTaskText } from "../format";
import { objectHeader } from "../header";
import {
  CREATED_KEY,
  DATE_KEY,
  type RefRow,
  rowItems,
  selfLinktext,
  taskButton,
  toRow,
} from "./common";

const DURATION_KEY = "mnt_duration";

export interface MeetingLink {
  ref: ObjectRef;
  /** "2026-12-21" */
  date: string | null;
}

export interface MeetingModel {
  when: string | null;
  duration: string | null;
  attendees: string[];
  previous: MeetingLink | null;
  next: MeetingLink | null;
  actions: { done: boolean; text: string }[];
  /** The active projects of the meeting's initiative, where an action item can become an issue. */
  projects: ObjectRef[];
  /** The decisions and issues that link to this meeting. */
  outputs: RefRow[];
}

function linkOf(meeting: AtlasObject | null): MeetingLink | null {
  return meeting ? { ref: refOf(meeting), date: dateOnly(meeting.frontmatter[DATE_KEY]) } : null;
}

export function meetingModel({ object, graph, lines }: ModelEnv): MeetingModel {
  const { previous, next } = meetingNeighbors(graph, object.path);
  const outputs = meetingOutputs(graph, object.path);
  return {
    when: formatWhen(object.frontmatter[DATE_KEY]),
    duration: formatDuration(object.frontmatter[DURATION_KEY]),
    attendees: meetingAttendees(graph, object.path).map((person) => person.title),
    previous: linkOf(previous),
    next: linkOf(next),
    actions: meetingActionItems(graph, object.path, (line) => lines?.[line]).map(
      ({ done, text }) => ({ done, text: plainTaskText(text) }),
    ),
    projects: meetingProjects(graph, object.path).map(refOf),
    outputs: [...outputs.decisions, ...outputs.issues].map((output) => toRow(output)),
  };
}

function neighborButton(
  parent: HTMLElement,
  ctx: LayoutContext,
  link: MeetingLink | null,
  direction: "previous" | "next",
): void {
  const name = link ? [link.ref.id, monthDay(link.date)].filter(Boolean).join(" · ") : "";
  const label =
    direction === "previous"
      ? link
        ? `← ${name}`
        : "← 이전 미팅 없음"
      : link
        ? `${name} →`
        : "다음 미팅 없음 →";
  const button = actionButton(parent, {
    label,
    disabled: link === null,
    onClick: () => {
      if (link) ctx.actions.openObject(link.ref.path, false);
    },
  });
  if (link) bindContextMenu(button, (event) => ctx.actions.showObjectMenu(link.ref.path, event));
}

/** Asks for a project when the meeting's initiative has any, then makes the issue. */
async function createIssueFromAction(
  ctx: LayoutContext,
  model: MeetingModel,
  text: string,
): Promise<void> {
  const project =
    model.projects.length > 0
      ? await ctx.actions.chooseObject(model.projects, "Project for the new issue")
      : null;
  if (model.projects.length > 0 && !project) return;
  const projectLinktext = project ? ctx.actions.linktextFor(project.path, ctx.object.path) : null;
  await ctx.actions.createObject(issueFromActionPlan(text, selfLinktext(ctx), projectLinktext));
}

function above(ctx: LayoutContext, model: MeetingModel, container: HTMLElement): void {
  objectHeader(container, ctx, {
    hiddenKeys: [CREATED_KEY],
    before: (element) => {
      if (model.when) element.createSpan({ cls: "atlas-when", text: model.when });
      if (model.duration) element.createSpan({ cls: "atlas-figure", text: `· ${model.duration}` });
      if (model.attendees.length > 0) avatarGroup(element, model.attendees);
    },
    after: (element) => {
      const row = element.createDiv({ cls: "atlas-row" });
      neighborButton(row, ctx, model.previous, "previous");
      neighborButton(row, ctx, model.next, "next");
      row.createSpan({ cls: "atlas-spacer" });
      taskButton(row, {
        label: "+ 다음 미팅 만들기",
        primary: true,
        run: () => ctx.actions.createObject(nextMeetingPlan(ctx.object)),
      });
    },
  });
}

function below(ctx: LayoutContext, model: MeetingModel, container: HTMLElement): void {
  const doneCount = model.actions.filter((action) => action.done).length;
  const actionsPanel = panel(container, {
    title: "액션 아이템",
    count: `${doneCount}/${model.actions.length}`,
  });
  objectList(
    actionsPanel.body,
    model.actions.map(({ done, text }) => ({
      glyph: done ? "☑" : "☐",
      title: text,
      done,
      action: done
        ? undefined
        : { label: "→ 이슈로 만들기", onClick: () => void createIssueFromAction(ctx, model, text) },
    })),
    "액션 아이템 없음",
  );

  const outputsPanel = panel(container, {
    title: "이 미팅에서 나온 것",
    count: model.outputs.length,
  });
  objectList(outputsPanel.body, rowItems(model.outputs, ctx.actions), "아직 없음");
}

export const meetingLayout = defineLayout<MeetingModel>({
  readsNote: true,
  model: meetingModel,
  above,
  below,
});
