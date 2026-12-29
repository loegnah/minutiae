import { defineLayout } from "../context";
import { objectTitleBar } from "../header";

/** Only the way back to the type's screen, which is where these notes are meant to be read. */
export const plainLayout = defineLayout<null>({
  model: () => null,
  above: (ctx, _model, container) => {
    objectTitleBar(container.createDiv({ cls: "atlas-page-header" }), ctx);
  },
});
