import { linkedObjectPlan } from "../../createPlans";
import { initiativeOverview } from "../../objectGraph";
import { type ObjectRef, refOf } from "../../objectIndex";
import {
  avatar,
  card,
  layoutGrid,
  makeOpenable,
  objectList,
  panel,
  progressPercent,
  progressTrack,
  statGrid,
  timeline,
} from "../blocks";
import { type LayoutContext, type ModelEnv, defineLayout } from "../context";
import { monthDay } from "../format";
import { objectHeader } from "../header";
import {
  CREATED_KEY,
  type DatedRef,
  PEOPLE_LIMIT,
  RECENT_LIMIT,
  type RefRow,
  STATUS_KEY,
  decisionRow,
  memoBar,
  rowItems,
  selfLinktext,
  taskButton,
  timelineItems,
  toDated,
} from "./common";

export interface ProjectCardModel {
  ref: ObjectRef;
  status: string;
  done: number;
  total: number;
  percent: number;
}

export interface InitiativeModel {
  stats: {
    activeProjects: number;
    openIssues: number;
    decisions: number;
    lastMeeting: string | null;
  };
  projects: ProjectCardModel[];
  decisions: RefRow[];
  decisionCount: number;
  components: ObjectRef[];
  meetings: DatedRef[];
  meetingCount: number;
  people: { ref: ObjectRef; meetings: number }[];
  peopleCount: number;
}

export function initiativeModel({ object, graph }: ModelEnv): InitiativeModel {
  const overview = initiativeOverview(graph, object.path);
  const meetings = overview.meetings.map(toDated);
  return {
    stats: {
      activeProjects: overview.activeProjects.length,
      openIssues: overview.openIssueCount,
      decisions: overview.decisions.length,
      lastMeeting: monthDay(meetings[0]?.date),
    },
    projects: overview.activeProjects.map(({ project, status, progress }) => ({
      ref: refOf(project),
      status,
      done: progress.done,
      total: progress.total,
      percent: progressPercent(progress.done, progress.total),
    })),
    decisions: overview.decisions.slice(0, RECENT_LIMIT).map(decisionRow),
    decisionCount: overview.decisions.length,
    components: overview.components.map(refOf),
    meetings: meetings.slice(0, RECENT_LIMIT),
    meetingCount: meetings.length,
    people: overview.people
      .slice(0, PEOPLE_LIMIT)
      .map(({ person, meetings: count }) => ({ ref: refOf(person), meetings: count })),
    peopleCount: overview.people.length,
  };
}

function renderProjects(ctx: LayoutContext, model: InitiativeModel, container: HTMLElement): void {
  const { openObject } = ctx.actions;
  const { body } = panel(container, {
    title: "진행 중 project",
    count: model.projects.length,
    actions: (header) =>
      taskButton(header, {
        label: "+ project",
        small: true,
        run: () =>
          ctx.actions.createObject(
            linkedObjectPlan("project", "mnt_initiative", selfLinktext(ctx), false),
          ),
      }),
  });
  if (model.projects.length === 0) {
    objectList(body, [], "진행 중인 project 없음");
    return;
  }
  const grid = layoutGrid(body, "three");
  for (const project of model.projects) {
    const { body: cardBody } = card(grid, {
      title: project.ref.title,
      id: project.ref.id,
      glyph: "▣",
      status: project.status,
      onOpen: (newLeaf) => openObject(project.ref.path, newLeaf),
    });
    progressTrack(cardBody, project.percent);
    cardBody.createDiv({
      cls: "atlas-card-caption",
      text: `${project.done}/${project.total} issues`,
    });
  }
}

function renderPeople(ctx: LayoutContext, model: InitiativeModel, container: HTMLElement): void {
  const { body } = panel(container, { title: "관련 사람", count: model.peopleCount });
  if (model.people.length === 0) {
    objectList(body, [], "미팅 참석자가 없음");
    return;
  }
  for (const { ref, meetings } of model.people) {
    const row = body.createDiv({ cls: "atlas-person-row" });
    avatar(row, ref.title);
    row.createSpan({ cls: "atlas-person-name", text: ref.title });
    row.createSpan({ cls: "atlas-person-count", text: `미팅 ${meetings}` });
    makeOpenable(row, (newLeaf) => ctx.actions.openObject(ref.path, newLeaf));
  }
}

function above(ctx: LayoutContext, model: InitiativeModel, container: HTMLElement): void {
  const { openObject } = ctx.actions;
  objectHeader(container, ctx, {
    hiddenKeys: [CREATED_KEY, STATUS_KEY, "mnt_color", "mnt_area"],
    after: (element) =>
      statGrid(element, [
        { value: model.stats.activeProjects, label: "active projects" },
        { value: model.stats.openIssues, label: "open issues" },
        { value: model.stats.decisions, label: "decisions" },
        { value: model.stats.lastMeeting ?? "—", label: "last meeting" },
      ]),
  });
  renderProjects(ctx, model, container);

  const middle = layoutGrid(container, "two");
  const decisions = panel(middle, { title: "최근 decision", count: model.decisionCount });
  objectList(decisions.body, rowItems(model.decisions, openObject), "decision 없음");
  const components = panel(middle, { title: "component", count: model.components.length });
  if (model.components.length === 0) objectList(components.body, [], "component 없음");
  const componentGrid = layoutGrid(components.body, "two");
  for (const ref of model.components) {
    card(componentGrid, {
      title: ref.title,
      id: ref.id,
      glyph: "⬡",
      onOpen: (newLeaf) => openObject(ref.path, newLeaf),
    });
  }

  const bottom = layoutGrid(container, "two");
  const meetings = panel(bottom, { title: "최근 meeting", count: model.meetingCount });
  timeline(meetings.body, timelineItems(model.meetings, openObject));
  renderPeople(ctx, model, bottom);
  memoBar(container, ctx);
}

export const initiativeLayout = defineLayout<InitiativeModel>({
  collapseBody: true,
  model: initiativeModel,
  above,
});
