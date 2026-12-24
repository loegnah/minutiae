import { describe, expect, it } from "bun:test";

import { NoteSidebarButton } from "../src/sidebarButton";

function createView() {
  const buttons: { click(): void }[] = [];
  return {
    buttons,
    addAction(_icon: string, _title: string, onClick: (event: MouseEvent) => unknown) {
      const button = {
        click: () => void onClick({} as MouseEvent),
        remove: () => void buttons.splice(buttons.indexOf(button), 1),
      };
      buttons.push(button);
      return button as unknown as HTMLElement;
    },
  };
}

describe("NoteSidebarButton", () => {
  it("opens the sidebar from the note", () => {
    let opened = 0;
    const view = createView();
    new NoteSidebarButton(() => opened++).update(view);
    view.buttons[0].click();
    expect(opened).toBe(1);
  });

  it("stays a single button when the same view shows another object", () => {
    const view = createView();
    const button = new NoteSidebarButton(() => {});
    button.update(view);
    button.update(view);
    expect(view.buttons).toHaveLength(1);
  });

  it("leaves the view that no longer shows an object and comes back with it", () => {
    const view = createView();
    const button = new NoteSidebarButton(() => {});
    button.update(view);
    button.update(null);
    expect(view.buttons).toHaveLength(0);
    button.update(view);
    expect(view.buttons).toHaveLength(1);
  });

  it("moves to the view of another leaf", () => {
    const [first, second] = [createView(), createView()];
    const button = new NoteSidebarButton(() => {});
    button.update(first);
    button.update(second);
    expect([first.buttons.length, second.buttons.length]).toEqual([0, 1]);
  });
});
