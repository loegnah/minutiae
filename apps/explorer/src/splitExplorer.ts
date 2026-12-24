import { SHARED_FRONTMATTER_KEYS } from "@minutiae/shared/frontmatterKeys";
import { isInObjectTypeFolder } from "@minutiae/shared/objectFolders";
import { parseObjectFileName } from "@minutiae/shared/objectIds";
import { type MinutiaeObjectType, isMinutiaeObjectType } from "@minutiae/shared/objectTypes";
import type { TFile, View } from "obsidian";

const SPLIT_CONTAINER_CLASS = "minutiae-split-files";
const RECENT_CONTAINER_CLASS = "minutiae-split-recent";
const SELECTED_FOLDER_CLASS = "minutiae-selected-folder";
const DEFAULT_TOP_RATIO = 36;
const DEFAULT_BOTTOM_RATIO = 26;

export function normalizeFolderPath(folderPath: string | null | undefined): string | null {
  if (!folderPath) return null;
  const trimmed = folderPath.trim().replace(/^\/+|\/+$/g, "");
  return trimmed.length > 0 ? trimmed : null;
}

export function getRelativeSubfolder(
  filePath: string,
  selectedFolderPath: string | null | undefined,
): string | null {
  const folder = normalizeFolderPath(selectedFolderPath);
  if (!folder) return null;
  const prefix = `${folder}/`;
  if (!filePath.startsWith(prefix)) return null;
  const rel = filePath.slice(prefix.length);
  const lastSlash = rel.lastIndexOf("/");
  return lastSlash === -1 ? null : rel.slice(0, lastSlash);
}

export function filterFilesForFolder<
  T extends { path: string; name: string; stat?: { mtime: number } },
>(files: readonly T[], selectedFolderPath: string | null | undefined): T[] {
  const folder = normalizeFolderPath(selectedFolderPath);
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

  if (folder === null) {
    return files
      .filter((file) => !file.path.includes("/"))
      .sort((a, b) => {
        const mtimeDiff = (b.stat?.mtime ?? 0) - (a.stat?.mtime ?? 0);
        return mtimeDiff !== 0 ? mtimeDiff : collator.compare(a.name, b.name);
      });
  }

  const prefix = `${folder}/`;
  return files
    .filter((file) => file.path.startsWith(prefix))
    .sort((a, b) => {
      const mtimeDiff = (b.stat?.mtime ?? 0) - (a.stat?.mtime ?? 0);
      if (mtimeDiff !== 0) return mtimeDiff;
      const aSub = getRelativeSubfolder(a.path, folder);
      const bSub = getRelativeSubfolder(b.path, folder);
      if ((aSub === null) !== (bSub === null)) {
        return aSub === null ? -1 : 1;
      }
      if (aSub !== null && bSub !== null && aSub !== bSub) {
        return collator.compare(aSub, bSub);
      }
      return collator.compare(a.name, b.name);
    });
}

export function resolveFollowedFolder(
  filePath: string,
  selectedFolderPath: string | null | undefined,
): string | null {
  const selected = normalizeFolderPath(selectedFolderPath);
  const isInSelectedScope =
    selected === null ? !filePath.includes("/") : filePath.startsWith(`${selected}/`);
  if (isInSelectedScope) return selected;
  const lastSlash = filePath.lastIndexOf("/");
  return lastSlash === -1 ? null : filePath.slice(0, lastSlash);
}

export function resolveRecentFiles<T extends { path: string }>(
  files: readonly T[],
  recentPaths: readonly string[],
  activePath?: string | null,
  limit = 10,
): T[] {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const seen = new Set<string>();
  const result: T[] = [];
  const candidates = activePath ? [activePath, ...recentPaths] : recentPaths;

  for (const path of candidates) {
    if (!path || seen.has(path)) continue;
    seen.add(path);
    const file = byPath.get(path);
    if (file) {
      result.push(file);
      if (result.length >= limit) break;
    }
  }
  return result;
}

export interface ObjectNote {
  type: MinutiaeObjectType;
  title: string;
}

export function readObjectNote(
  file: { path: string; basename: string },
  frontmatter: Readonly<Record<string, unknown>> | null | undefined,
): ObjectNote | null {
  const type = frontmatter?.[SHARED_FRONTMATTER_KEYS.object];
  if (!isMinutiaeObjectType(type) || !isInObjectTypeFolder(file.path, type)) return null;
  return { type, title: parseObjectFileName(file.basename).title };
}

type ExplorerFolderItem = {
  collapsed?: boolean;
  setCollapsed?: (collapsed: boolean, animate: boolean) => Promise<void>;
};

/** The core Files view; everything beyond `View` is undocumented, so each member may be missing. */
export type FileExplorerView = View & {
  onFileContextMenu?: (evt: MouseEvent, file: TFile) => void;
  startRenameFile?: (target?: unknown) => void;
  fileItems?: Record<string, ExplorerFolderItem | undefined>;
  tree?: {
    id?: string;
    infinityScroll?: { scrollIntoView: (item: unknown, margin?: number) => void };
  };
};

export interface SplitExplorerHandle {
  followActiveFile: () => void;
  /** Call after the file tree was hidden and is visible again. */
  onFilesShown: () => void;
}

export function attachSplitExplorer(
  view: FileExplorerView,
  isFollowEnabled: () => boolean,
): SplitExplorerHandle {
  const { app, containerEl } = view;
  // Obsidian 1.16 moved the tree from `containerEl` into `.view-content`.
  const navFiles = containerEl.querySelector<HTMLElement>(".nav-files-container");
  const paneHost = navFiles?.parentElement;
  if (!navFiles || !paneHost) return { followActiveFile: () => {}, onFilesShown: () => {} };
  let selectedFolderPath: string | null = null;
  let topRatio = DEFAULT_TOP_RATIO;
  let bottomRatio = DEFAULT_BOTTOM_RATIO;
  let isRevealPending = false;

  const splitEl = document.createElement("div");
  splitEl.className = SPLIT_CONTAINER_CLASS;
  const recentEl = document.createElement("div");
  recentEl.className = `${SPLIT_CONTAINER_CLASS} ${RECENT_CONTAINER_CLASS}`;
  navFiles.after(splitEl, recentEl);

  const applyRatios = () => {
    containerEl.style.setProperty("--minutiae-top-ratio", `${topRatio}%`);
    containerEl.style.setProperty("--minutiae-bottom-ratio", `${bottomRatio}%`);
  };

  const syncSelectionClasses = () => {
    navFiles.querySelectorAll<HTMLElement>(".nav-folder-title[data-path]").forEach((el) => {
      const path = normalizeFolderPath(el.getAttribute("data-path"));
      const isSelected = selectedFolderPath !== null && path === selectedFolderPath;
      el.classList.toggle(SELECTED_FOLDER_CLASS, isSelected);
    });
  };

  // The inline rename edits `.nav-file` rows, which this view hides, so files use the rename modal.
  const startInlineRename = view.startRenameFile;
  view.startRenameFile = (target?: unknown) => {
    const isFile = !!target && typeof target === "object" && !("children" in target);
    const fileManager = app.fileManager as {
      promptForFileRename?: (file: TFile) => Promise<void>;
    };
    if (isFile && fileManager.promptForFileRename) {
      void fileManager.promptForFileRename(target as TFile);
      return;
    }
    startInlineRename?.call(view, target);
  };

  const objectNoteOf = (file: TFile) =>
    readObjectNote(file, app.metadataCache.getFileCache(file)?.frontmatter);

  const rowSignature = (files: readonly TFile[]) =>
    files.map((file) => `${file.path}|${objectNoteOf(file)?.type ?? ""}`).join("\0");

  const createFileItemEl = (file: TFile, activePath: string, subfolder: string | null) => {
    const objectNote = objectNoteOf(file);
    const itemEl = document.createElement("div");
    itemEl.className = "tree-item nav-file";

    const selfEl = document.createElement("div");
    selfEl.className = "tree-item-self is-clickable nav-file-title";
    if (file.path === activePath) selfEl.classList.add("is-active");
    selfEl.setAttribute("data-path", file.path);

    const contentEl = document.createElement("div");
    contentEl.className = "tree-item-inner nav-file-title-content";
    contentEl.textContent =
      objectNote?.title ?? (file.extension === "md" ? file.basename : file.name);
    selfEl.appendChild(contentEl);

    if (objectNote) {
      const typeEl = document.createElement("span");
      typeEl.className = "minutiae-split-type-badge";
      typeEl.textContent = objectNote.type;
      selfEl.appendChild(typeEl);
    } else if (subfolder) {
      const subEl = document.createElement("span");
      subEl.className = "minutiae-split-subfolder-badge";
      subEl.textContent = `${subfolder}/`;
      selfEl.appendChild(subEl);
    }

    if (file.extension !== "md") {
      const tagEl = document.createElement("div");
      tagEl.className = "nav-file-tag";
      tagEl.textContent = file.extension.toUpperCase();
      selfEl.appendChild(tagEl);
    }

    selfEl.addEventListener("click", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      void app.workspace.getLeaf(evt.metaKey || evt.ctrlKey ? "tab" : false).openFile(file);
    });

    selfEl.addEventListener("auxclick", (evt) => {
      if (evt.button === 1) {
        evt.preventDefault();
        evt.stopPropagation();
        void app.workspace.getLeaf("tab").openFile(file);
      }
    });

    selfEl.addEventListener("contextmenu", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      view.onFileContextMenu?.(evt, file);
    });

    itemEl.appendChild(selfEl);
    return itemEl;
  };

  const renderPanes = (files: TFile[], recentFiles: TFile[], activePath: string) => {
    const folder = normalizeFolderPath(selectedFolderPath);
    const sig = `${folder ?? "/"}|${activePath}|${rowSignature(files)}`;
    if (splitEl.getAttribute("data-minutiae-sig") !== sig) {
      splitEl.setAttribute("data-minutiae-sig", sig);
      splitEl.replaceChildren();

      const headerEl = document.createElement("div");
      headerEl.className = "minutiae-split-files-header";

      const titleWrapEl = document.createElement("div");
      titleWrapEl.className = "minutiae-split-files-title-wrap";

      const titleEl = document.createElement("span");
      titleEl.className = "minutiae-split-files-title";
      titleEl.textContent = folder ?? "/";
      titleWrapEl.appendChild(titleEl);

      const countEl = document.createElement("span");
      countEl.className = "minutiae-split-files-count";
      countEl.textContent = String(files.length);
      titleWrapEl.appendChild(countEl);
      headerEl.appendChild(titleWrapEl);

      if (folder !== null) {
        const resetBtn = document.createElement("button");
        resetBtn.type = "button";
        resetBtn.className = "minutiae-split-files-reset";
        resetBtn.textContent = "루트";
        resetBtn.title = "선택 해제 (루트 파일 보기)";
        resetBtn.addEventListener("click", (evt) => {
          evt.stopPropagation();
          selectedFolderPath = null;
          refresh();
        });
        headerEl.appendChild(resetBtn);
      }

      const listEl = document.createElement("div");
      listEl.className = "minutiae-split-files-list";

      if (files.length === 0) {
        const emptyEl = document.createElement("div");
        emptyEl.className = "minutiae-split-files-empty";
        emptyEl.textContent = "파일 없음";
        listEl.appendChild(emptyEl);
      } else {
        for (const file of files) {
          listEl.appendChild(
            createFileItemEl(file, activePath, getRelativeSubfolder(file.path, folder)),
          );
        }
      }

      const topResizer = document.createElement("div");
      topResizer.className = "minutiae-split-resizer";
      topResizer.setAttribute("data-resizer", "top");
      splitEl.append(topResizer, headerEl, listEl);
    }

    const recentSig = `${activePath}|${rowSignature(recentFiles)}`;
    if (recentEl.getAttribute("data-minutiae-sig") !== recentSig) {
      recentEl.setAttribute("data-minutiae-sig", recentSig);
      recentEl.replaceChildren();

      const recentHeaderEl = document.createElement("div");
      recentHeaderEl.className = "minutiae-split-files-header";

      const recentTitleWrapEl = document.createElement("div");
      recentTitleWrapEl.className = "minutiae-split-files-title-wrap";

      const recentTitleEl = document.createElement("span");
      recentTitleEl.className = "minutiae-split-files-title";
      recentTitleEl.textContent = "최근 문서";
      recentTitleWrapEl.appendChild(recentTitleEl);

      const recentCountEl = document.createElement("span");
      recentCountEl.className = "minutiae-split-files-count";
      recentCountEl.textContent = String(recentFiles.length);
      recentTitleWrapEl.appendChild(recentCountEl);
      recentHeaderEl.appendChild(recentTitleWrapEl);

      const recentListEl = document.createElement("div");
      recentListEl.className = "minutiae-split-files-list";

      if (recentFiles.length === 0) {
        const emptyEl = document.createElement("div");
        emptyEl.className = "minutiae-split-files-empty";
        emptyEl.textContent = "최근 문서 없음";
        recentListEl.appendChild(emptyEl);
      } else {
        for (const file of recentFiles) {
          const lastSlash = file.path.lastIndexOf("/");
          const parentFolder = lastSlash === -1 ? null : file.path.slice(0, lastSlash);
          recentListEl.appendChild(createFileItemEl(file, activePath, parentFolder));
        }
      }

      const bottomResizer = document.createElement("div");
      bottomResizer.className = "minutiae-split-resizer";
      bottomResizer.setAttribute("data-resizer", "bottom");
      recentEl.append(bottomResizer, recentHeaderEl, recentListEl);
    }
  };

  const refresh = () => {
    if (selectedFolderPath !== null) {
      const target = app.vault.getAbstractFileByPath(selectedFolderPath);
      if (!target || !("children" in target)) selectedFolderPath = null;
    }

    syncSelectionClasses();

    const allFiles = app.vault.getFiles();
    const activePath = app.workspace.getActiveFile()?.path ?? "";
    renderPanes(
      filterFilesForFolder(allFiles, selectedFolderPath),
      resolveRecentFiles(allFiles, app.workspace.getLastOpenFiles(), activePath),
      activePath,
    );
    revealWhenShown();
  };

  // Scrolling does nothing in a background tab or under a panel, so the reveal waits.
  const revealWhenShown = () => {
    if (!isRevealPending || !navFiles.isShown()) return;
    isRevealPending = false;
    if (selectedFolderPath !== null) void revealFolderInTree(selectedFolderPath);
    splitEl.querySelector(".nav-file-title.is-active")?.scrollIntoView({ block: "nearest" });
  };

  const revealFolderInTree = async (folderPath: string) => {
    const segments = folderPath.split("/");
    for (let depth = 1; depth < segments.length; depth++) {
      const ancestor = view.fileItems?.[segments.slice(0, depth).join("/")];
      if (ancestor?.collapsed) await ancestor.setCollapsed?.(false, false);
    }
    const folderItem = view.fileItems?.[folderPath];
    if (folderItem) view.tree?.infinityScroll?.scrollIntoView(folderItem, 4);
  };

  const followActiveFile = () => {
    if (!isFollowEnabled()) return;
    const activeFile = app.workspace.getActiveFile();
    if (!activeFile) return;
    selectedFolderPath = resolveFollowedFolder(activeFile.path, selectedFolderPath);
    isRevealPending = true;
    schedule();
  };

  let scheduled = false;
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      refresh();
    });
  };

  view.registerDomEvent(
    navFiles,
    "click",
    (evt: MouseEvent) => {
      const target = evt.target;
      if (!(target instanceof Element)) return;

      if (target.closest(".collapse-icon, .tree-item-icon, .nav-folder-collapse-indicator")) {
        return;
      }

      const folderTitle = target.closest<HTMLElement>(".nav-folder-title[data-path]");
      if (folderTitle) {
        const titleContent = folderTitle.querySelector<HTMLElement>(".nav-folder-title-content");
        if (titleContent && evt.clientX < titleContent.getBoundingClientRect().left) {
          return;
        }

        const clickedPath = normalizeFolderPath(folderTitle.getAttribute("data-path"));
        if (clickedPath === selectedFolderPath) {
          selectedFolderPath = null;
          evt.preventDefault();
          refresh();
          return;
        }

        selectedFolderPath = clickedPath;
        const folderItem = folderTitle.closest(".nav-folder");
        if (folderItem && !folderItem.classList.contains("is-collapsed")) {
          evt.preventDefault();
        }
        refresh();
        return;
      }

      if (!target.closest(".tree-item-self") && selectedFolderPath !== null) {
        selectedFolderPath = null;
        refresh();
      }
    },
    true,
  );

  const findResizer = (evt: Event) =>
    evt.target instanceof Element
      ? evt.target.closest<HTMLElement>(".minutiae-split-resizer[data-resizer]")
      : null;

  view.registerDomEvent(containerEl, "pointerdown", (evt: PointerEvent) => {
    if (evt.button !== 0) return;
    const resizer = findResizer(evt);
    if (!resizer) return;

    evt.preventDefault();
    const which = resizer.getAttribute("data-resizer");
    const startY = evt.clientY;
    const hostH = paneHost.clientHeight || 1;
    const startTopH = navFiles.getBoundingClientRect().height;
    const startMidH = splitEl.getBoundingClientRect().height;
    const startBotH = recentEl.getBoundingClientRect().height;
    const minH = 64;

    resizer.classList.add("is-dragging");
    document.body.style.cursor = "ns-resize";
    document.body.style.userSelect = "none";

    const onMove = (moveEvt: PointerEvent) => {
      const dy = moveEvt.clientY - startY;
      if (which === "top") {
        const maxTop = Math.max(minH, startTopH + startMidH - minH);
        const nextTopH = Math.min(maxTop, Math.max(minH, startTopH + dy));
        topRatio = Number(((nextTopH / hostH) * 100).toFixed(2));
      } else {
        const maxBot = Math.max(minH, startMidH + startBotH - minH);
        const nextBotH = Math.min(maxBot, Math.max(minH, startBotH - dy));
        bottomRatio = Number(((nextBotH / hostH) * 100).toFixed(2));
      }
      applyRatios();
    };

    const onUp = () => {
      resizer.classList.remove("is-dragging");
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  });

  view.registerDomEvent(containerEl, "dblclick", (evt: MouseEvent) => {
    const resizer = findResizer(evt);
    if (!resizer) return;
    if (resizer.getAttribute("data-resizer") === "top") {
      topRatio = DEFAULT_TOP_RATIO;
    } else {
      bottomRatio = DEFAULT_BOTTOM_RATIO;
    }
    applyRatios();
  });

  // The native tree virtualizes its rows, so recreated rows need the selection class again.
  const observer = new MutationObserver(schedule);
  observer.observe(navFiles, { childList: true, subtree: true });
  view.register(() => observer.disconnect());

  view.registerEvent(
    app.workspace.on("file-open", () => {
      schedule();
      followActiveFile();
    }),
  );
  view.registerEvent(app.workspace.on("layout-change", schedule));
  view.registerEvent(app.workspace.on("resize", revealWhenShown));
  view.registerEvent(app.vault.on("create", schedule));
  view.registerEvent(app.vault.on("delete", schedule));
  view.registerEvent(app.vault.on("modify", schedule));
  view.registerEvent(app.metadataCache.on("resolved", schedule));
  view.registerEvent(
    app.vault.on("rename", (file, oldPath) => {
      if (selectedFolderPath === oldPath) {
        selectedFolderPath = normalizeFolderPath(file.path);
      } else if (selectedFolderPath && selectedFolderPath.startsWith(`${oldPath}/`)) {
        selectedFolderPath = normalizeFolderPath(
          `${file.path}${selectedFolderPath.slice(oldPath.length)}`,
        );
      }
      schedule();
    }),
  );

  applyRatios();
  schedule();
  followActiveFile();
  return {
    followActiveFile,
    onFilesShown: () => {
      // The virtualized tree measures nothing while it is hidden.
      view.onResize();
      schedule();
    },
  };
}
