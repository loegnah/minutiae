import { describe, expect, it } from "bun:test";

import type { AtlasObject } from "../src/objectIndex";
import {
  avatarGroup,
  avatarInitial,
  badgeTone,
  card,
  chain,
  chip,
  collapsedMemo,
  kanban,
  layoutGrid,
  lockTag,
  memoToggleLabel,
  metaLine,
  miniTrack,
  objectChip,
  objectList,
  opensInNewLeaf,
  panel,
  personCard,
  progressPercent,
  progressTrack,
  statGrid,
  statusBadge,
  statusLabel,
  timeline,
} from "../src/page/blocks";
import { type FakeElement, fakeRoot } from "./fakeDom";

const decision: AtlasObject = {
  type: "decision",
  path: "minutiae/object/decision/DEC-3 Keep ids.md",
  basename: "DEC-3 Keep ids",
  id: "DEC-3",
  title: "Keep ids",
  frontmatter: { mnt_object: "decision" },
};

describe("block data", () => {
  it("maps decision and tracker statuses to badge tones", () => {
    expect(badgeTone("accepted")).toBe("ok");
    expect(badgeTone("Done")).toBe("ok");
    expect(badgeTone("progressing")).toBe("prog");
    expect(badgeTone("paused")).toBe("warn");
    expect(badgeTone("todo")).toBe("blue");
    expect(badgeTone("superseded")).toBe("dead");
    expect(badgeTone("something else")).toBe("dead");
    expect(badgeTone("active")).toBe("ok");
    expect(badgeTone("completed")).toBe("ok");
    expect(badgeTone("planned")).toBe("dead");
  });

  it("maps issue priorities to badge tones", () => {
    expect(badgeTone("urgent")).toBe("red");
    expect(badgeTone("High")).toBe("red");
    expect(badgeTone("medium")).toBe("warn");
    expect(badgeTone("low")).toBe("blue");
    expect(badgeTone("none")).toBe("dead");
  });

  it("writes statuses the way the tracker does", () => {
    expect(statusLabel("progressing")).toBe("In Progress");
    expect(statusLabel(" accepted ")).toBe("Accepted");
    expect(statusLabel("")).toBe("");
  });

  it("computes whole-percent progress and tolerates an empty total", () => {
    expect(progressPercent(1, 3)).toBe(33);
    expect(progressPercent(6, 8)).toBe(75);
    expect(progressPercent(0, 0)).toBe(0);
    expect(progressPercent(5, 3)).toBe(100);
    expect(progressPercent(-1, 3)).toBe(0);
  });

  it("takes the first character as the avatar initial", () => {
    expect(avatarInitial("김민지")).toBe("김");
    expect(avatarInitial("  alice")).toBe("A");
    expect(avatarInitial("")).toBe("?");
  });

  it("opens in a new leaf on a modifier click", () => {
    expect(opensInNewLeaf({ metaKey: true, ctrlKey: false })).toBe(true);
    expect(opensInNewLeaf({ metaKey: false, ctrlKey: true })).toBe(true);
    expect(opensInNewLeaf({ metaKey: false, ctrlKey: false })).toBe(false);
  });
});

describe("block builders", () => {
  it("opens the object when its chip is clicked and opens its menu on right-click", () => {
    const root = fakeRoot();
    const opened: [string, boolean][] = [];
    const menus: string[] = [];
    let prevented = false;
    let stopped = false;
    objectChip(root, decision, {
      openObject: (path, newLeaf) => opened.push([path, newLeaf]),
      showObjectMenu: (path) => menus.push(path),
    });
    const element = root.find("atlas-chip");
    expect(element.text).toBe("◈Keep idsDEC-3");
    expect(element.attrs.get("role")).toBe("link");
    element.dispatch("click", { metaKey: false, ctrlKey: false });
    element.dispatch("click", { metaKey: true, ctrlKey: false });
    element.dispatch("keydown", {
      key: "Enter",
      metaKey: false,
      ctrlKey: false,
      preventDefault() {},
    });
    element.dispatch("keydown", { key: "a", preventDefault() {} });
    element.dispatch("contextmenu", {
      preventDefault() {
        prevented = true;
      },
      stopPropagation() {
        stopped = true;
      },
    });
    expect(opened).toEqual([
      [decision.path, false],
      [decision.path, true],
      [decision.path, false],
    ]);
    expect(menus).toEqual([decision.path]);
    expect([prevented, stopped]).toEqual([true, true]);
  });

  it("makes a plain chip that does not act as a link", () => {
    const root = fakeRoot();
    chip(root, { label: "design" });
    expect(root.find("atlas-chip").hasClass("is-link")).toBe(false);
  });

  it("builds a panel with title, count and a body", () => {
    const root = fakeRoot();
    const { body, header } = panel(root, { title: "연결", count: 2 });
    expect((header as unknown as FakeElement).text).toBe("연결2");
    expect(root.find("atlas-panel-body")).toBe(body as never);
  });

  it("shows an empty text instead of an empty list", () => {
    const root = fakeRoot();
    objectList(root, [], "아직 없음");
    expect(root.find("atlas-empty").text).toBe("아직 없음");
    expect(root.findAll("atlas-list")).toHaveLength(0);
  });

  it("lists items with a glyph, id, title and via, marking done ones", () => {
    const root = fakeRoot();
    objectList(root, [
      { glyph: "●", id: "ISS-1", title: "First", via: "body" },
      { title: "Task", done: true },
    ]);
    const rows = root.all().filter((element) => element.tag === "li");
    expect(rows[0].text).toBe("●ISS-1Firstbody");
    expect(rows[1].hasClass("is-done")).toBe(true);
  });

  it("builds a short track with its count, and a line of small facts", () => {
    const root = fakeRoot();
    const track = miniTrack(root, { done: 1, total: 4 }) as never as ReturnType<typeof fakeRoot>;
    expect(track.find("atlas-minitrack").children[0].styles.get("--atlas-progress")).toBe("25%");
    expect(track.find("atlas-minitrack-count").text).toBe("1/4");
    metaLine(root, ["a", "b"]);
    expect(root.find("atlas-meta-line").text).toBe("ab");
  });

  it("sets the progress width through a custom property", () => {
    const root = fakeRoot();
    const track = progressTrack(root, 75) as never as ReturnType<typeof fakeRoot>;
    expect(track.attrs.get("aria-valuenow")).toBe("75");
    expect(track.children[0].styles.get("--atlas-progress")).toBe("75%");
  });

  it("builds a badge with the tone class and the status text", () => {
    const root = fakeRoot();
    statusBadge(root, "accepted");
    const badge = root.find("atlas-badge");
    expect(badge.hasClass("is-ok")).toBe(true);
    expect(badge.text).toBe("Accepted");
  });

  it("builds a card with a body for extra blocks", () => {
    const root = fakeRoot();
    const { body } = card(root, { title: "Atlas", id: "PRJ-13", glyph: "▣" });
    expect(root.find("atlas-card-id").text).toBe("▣ PRJ-13");
    expect(root.find("atlas-card-body")).toBe(body as never);
  });

  it("puts a swatch before the card title and an aside at the end of the top row", () => {
    const root = fakeRoot();
    card(root, { title: "Core", swatch: "#7c3aed", aside: "owner Kim" });
    expect(root.find("atlas-swatch").styles.get("--atlas-swatch")).toBe("#7c3aed");
    expect(root.find("atlas-card-title").text).toBe("Core");
    expect(root.find("atlas-card-aside").text).toBe("owner Kim");
    const plain = fakeRoot();
    card(plain, { title: "Plain" });
    expect(plain.findAll("atlas-swatch")).toHaveLength(0);
  });

  it("marks only the latest timeline point as now", () => {
    const root = fakeRoot();
    timeline(root, [
      { date: "2026-12-21", title: "A", id: "MTG-4", now: true },
      { date: "2026-12-14", title: "B" },
    ]);
    const rows = root.all().filter((element) => element.tag === "li");
    expect(rows.map((row) => row.hasClass("is-now"))).toEqual([true, false]);
    expect(rows[0].text).toBe("2026-12-21AMTG-4");
  });

  it("toggles the memo bar and reports the new state", () => {
    const root = fakeRoot();
    const states: boolean[] = [];
    collapsedMemo(root, { expanded: false, onToggle: (expanded) => states.push(expanded) });
    const bar = root.find("atlas-memo");
    expect(bar.text).toBe(memoToggleLabel(false));
    bar.dispatch("click");
    expect(bar.text).toBe(memoToggleLabel(true));
    bar.dispatch("click");
    expect(states).toEqual([true, false]);
  });
});

const issueRef = (id: string, title: string) => ({
  type: "issue" as const,
  path: "minutiae/object/issue/" + id + " " + title + ".md",
  id,
  title,
});

function click(element: FakeElement): void {
  element.dispatch("click", { metaKey: false, ctrlKey: false });
}

describe("composite blocks", () => {
  it("shows a badge at the end of a list row and a status on a card", () => {
    const root = fakeRoot();
    objectList(root, [{ title: "A", badge: "accepted" }]);
    expect(root.find("atlas-badge").text).toBe("Accepted");

    const cardRoot = fakeRoot();
    card(cardRoot, { title: "Atlas", id: "PRJ-13", status: "progressing" });
    expect(cardRoot.find("atlas-card-top").text).toBe("PRJ-13In Progress");
  });

  it("makes a large progress track", () => {
    const root = fakeRoot();
    expect(progressTrack(root, 10, true).hasClass("is-large")).toBe(true);
    expect(progressTrack(root, 10).hasClass("is-large")).toBe(false);
  });

  it("builds a lock tag, a grid, stat cells and a row of avatars", () => {
    const root = fakeRoot();
    lockTag(root, "tracker");
    expect(root.find("atlas-lock").text).toBe("🔒 tracker");
    expect(layoutGrid(root, "side").hasClass("is-side")).toBe(true);
    const stats = statGrid(root, [
      { value: 3, label: "decisions" },
      { value: "—", label: "last meeting" },
    ]);
    expect(stats.hasClass("is-four")).toBe(true);
    expect(root.findAll("atlas-stat").map((cell) => cell.text)).toEqual([
      "3decisions",
      "—last meeting",
    ]);
    avatarGroup(root, ["김민지", "Park"]);
    expect(root.findAll("atlas-avatar").map((element) => element.text)).toEqual(["김", "P"]);
  });

  it("builds a person card with the initial, name and role, and opens on click", () => {
    const root = fakeRoot();
    const opened: boolean[] = [];
    personCard(root, { name: "김민지", role: "Lead", onOpen: (newLeaf) => opened.push(newLeaf) });
    expect(root.find("is-person").text).toBe("김김민지Lead");
    click(root.find("is-person"));
    expect(opened).toEqual([false]);
    const bare = fakeRoot();
    personCard(bare, { name: "Lee" });
    expect(bare.findAll("atlas-card-sub")).toHaveLength(0);
  });

  it("builds kanban columns with counts, empty text, cards that open and a more line", () => {
    const root = fakeRoot();
    const opened: string[] = [];
    const menus: string[] = [];
    kanban(
      root,
      [
        { title: "Todo", count: 0, cards: [], hidden: 0 },
        {
          title: "Done",
          count: 3,
          cards: [issueRef("ISS-1", "One"), issueRef("ISS-2", "Two")],
          hidden: 1,
        },
      ],
      { openObject: (path) => opened.push(path), showObjectMenu: (path) => menus.push(path) },
    );
    const [todo, done] = root.findAll("atlas-kcol");
    expect(todo.find("atlas-kcol-head").text).toBe("Todo0");
    expect(todo.find("atlas-empty").text).toBe("없음");
    expect(done.find("atlas-kcol-head").text).toBe("Done3");
    expect(done.find("atlas-kmore").text).toBe("+1 more");
    click(done.findAll("atlas-kcard")[1]);
    done
      .findAll("atlas-kcard")[0]
      .dispatch("contextmenu", { preventDefault() {}, stopPropagation() {} });
    expect(opened).toEqual([issueRef("ISS-2", "Two").path]);
    expect(menus).toEqual([issueRef("ISS-1", "One").path]);
  });

  it("builds a chain with arrows, a marked current node and a dashed tail", () => {
    const root = fakeRoot();
    const opened: string[] = [];
    const menus: string[] = [];
    chain(
      root,
      [
        { ref: issueRef("ISS-1", "Old"), status: "superseded", current: false },
        { ref: issueRef("ISS-2", "Now"), status: null, current: true },
      ],
      "아직 대체되지 않음",
      { openObject: (path) => opened.push(path), showObjectMenu: (path) => menus.push(path) },
    );
    expect(root.findAll("atlas-chain-arrow")).toHaveLength(2);
    expect(root.findAll("atlas-node").map((node) => node.hasClass("is-current"))).toEqual([
      false,
      true,
      false,
    ]);
    expect(root.find("is-tail").text).toBe("아직 대체되지 않음");
    click(root.findAll("atlas-node")[0]);
    click(root.findAll("atlas-node")[1]);
    root
      .findAll("atlas-node")[0]
      .dispatch("contextmenu", { preventDefault() {}, stopPropagation() {} });
    expect(opened).toEqual([issueRef("ISS-1", "Old").path]);
    expect(menus).toEqual([issueRef("ISS-1", "Old").path]);
  });

  it("builds a chain without a tail", () => {
    const root = fakeRoot();
    chain(root, [{ ref: issueRef("ISS-1", "Only"), status: null, current: true }], null, {
      openObject: () => {},
    });
    expect(root.findAll("is-tail")).toHaveLength(0);
    expect(root.findAll("atlas-chain-arrow")).toHaveLength(0);
  });
});
