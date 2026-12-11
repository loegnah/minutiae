import { Setting } from "obsidian";

// Merged `loadData()` over defaults; unknown keys pass through untouched.
export async function loadSettings<T extends object>(
  plugin: { loadData(): Promise<unknown> },
  defaults: T,
): Promise<T> {
  return Object.assign({}, defaults, await plugin.loadData());
}

export interface ToggleSettingOptions {
  name: string;
  desc: string;
  value: boolean;
  onChange: (value: boolean) => unknown;
}

// One settings tab toggle row; saving and side effects stay with the caller.
export function addToggleSetting(
  containerEl: HTMLElement,
  { name, desc, value, onChange }: ToggleSettingOptions,
): void {
  new Setting(containerEl)
    .setName(name)
    .setDesc(desc)
    .addToggle((toggle) => toggle.setValue(value).onChange(onChange));
}
