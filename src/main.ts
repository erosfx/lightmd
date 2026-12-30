// LightMD 主逻辑：文件打开/保存、三种模式、大纲、查找替换、自动保存、外部修改
import "./styles.css";
import {
  isTauri, baseName, pickOpenFile, pickSaveFile, readTextFile, writeTextFile,
  watchFile, takePendingFiles, onExternalChange, onOpenFiles, onNativeDrop,
  openExternal, getCurrentWindow, openDefaultAppsSettings,
} from "./features/platform";
import { renderMarkdown, parseOutline, countWords, normalizeHeadings, type Heading } from "./features/reader";
import { WysiwygEditor, SourceEditor, type FormatAction } from "./features/editor";
import {
  loadRecent, pushRecent, loadThemePref, saveThemePref, applyTheme,
  saveDraft, loadDraft, clearDraft, loadAutosave, saveAutosave,
  loadSettings, saveSettings,
  type ThemePref, type AppSettings,
} from "./features/workspace";
import { buildStandaloneHtml, downloadText } from "./features/export";

type Mode = "wysiwyg" | "source" | "preview";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const WELCOME = `# 欢迎使用 LightMD（轻阅）

打开即读、改完即存的轻量 Markdown 阅读与编辑器。

## 快速开始

- **打开文件**：Ctrl+O，或把 \`.md\` 文件直接拖进窗口
- **三种模式**：所见即所得（默认）/ 源码 / 纯预览，Ctrl+1 / 2 / 3 切换
- **保存**：Ctrl+S，另存为 Ctrl+Shift+S；开启自动保存后改完即存
- **大纲**：Ctrl + \\ 打开侧栏，点击标题跳转
- **查找替换**：Ctrl+F
- **导出**：右上角导出按钮可导出 HTML 单文件，或经系统打印导出 PDF

## 写作提示

输入 \`/\` 插入标题、列表、表格、代码块等块；选中文字出现格式工具栏。

- [x] 支持任务列表
- [ ] 支持表格、代码高亮、本地图片与链接

| 功能 | 快捷键 |
|---|---|
| 打开 | Ctrl+O |
| 保存 | Ctrl+S |
| 新建 | Ctrl+N |

\`\`\`rust
fn main() {
    println!("轻量、离线、打开即读");
}
\`\`\`

> 未被编辑的文件绝不重写；源码模式无损兜底。
`;

interface DocState {
  path: string | null;
  name: string;
  markdown: string; // 当前内容（规范文本）
  savedMarkdown: string; // 磁盘上的内容
  encoding: string;
  bom: boolean;
}

const doc: DocState = {
  path: null,
  name: "欢迎使用 LightMD",
  markdown: WELCOME,
  savedMarkdown: WELCOME,
  encoding: "utf-8",
  bom: false,
};

const settings: AppSettings = loadSettings();
let mode: Mode = "wysiwyg"; // 启动时按 settings.defaultMode 切换
let themePref: ThemePref = loadThemePref();
let autosave = loadAutosave();
let outlineVisible = settings.outlineDefault;
let externalPromptOpen = false;
let findIndex = -1;

const wysiwyg = new WysiwygEditor($("editor-wysiwyg"), () => doc.path, onEdited);
const source = new SourceEditor($("editor-source"), onEdited, () => updateFormatActive());

const dirty = () => doc.markdown !== doc.savedMarkdown;

/** 常驻工具栏高亮当前光标/选区所处格式（标题等级、加粗、列表等） */
function updateFormatActive(): void {
  const active =
    mode === "wysiwyg"
      ? wysiwyg.getActiveFormats()
      : mode === "source"
        ? source.getActiveFormats()
        : new Set<FormatAction>();
  $("format-bar")
    .querySelectorAll<HTMLButtonElement>("button[data-format]")
    .forEach((btn) => {
      const on = active.has(btn.dataset.format as FormatAction);
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-pressed", String(on));
    });
}

let toastTimer: number | undefined;
function toast(msg: string): void {
  const el = $("toast");
  el.textContent = msg;
  el.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.hidden = true), 2400);
}

function statusMsg(msg: string): void {
  $("status-msg").textContent = msg;
}

/* ---------------- 弹窗 ---------------- */
interface ModalButton {
  label: string;
  primary?: boolean;
  value: string;
}
function showModal(title: string, body: string, buttons: ModalButton[]): Promise<string> {
  return new Promise((resolve) => {
    $("modal-title").textContent = title;
    $("modal-body").textContent = body;
    const actions = $("modal-actions");
    actions.innerHTML = "";
    const backdrop = $("modal-backdrop");
    backdrop.hidden = false;
    for (const b of buttons) {
      const btn = document.createElement("button");
      btn.textContent = b.label;
      if (b.primary) btn.className = "primary";
      btn.onclick = () => {
        backdrop.hidden = true;
        resolve(b.value);
      };
      actions.appendChild(btn);
    }
  });
}

/** 带输入框的弹窗（插入链接/图片地址）；取消返回 null */
function promptModal(title: string, placeholder: string, initial = ""): Promise<string | null> {
  return new Promise((resolve) => {
    $("modal-title").textContent = title;
    const body = $("modal-body");
    body.innerHTML = "";
    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = placeholder;
    input.value = initial;
    input.style.cssText =
      "width:100%;border:1px solid var(--border);border-radius:8px;padding:9px 12px;background:var(--surface);color:var(--text);font-family:inherit;outline:none";
    body.appendChild(input);
    const actions = $("modal-actions");
    actions.innerHTML = "";
    const backdrop = $("modal-backdrop");
    backdrop.hidden = false;
    const finish = (value: string | null) => {
      backdrop.hidden = true;
      resolve(value);
    };
    const cancel = document.createElement("button");
    cancel.textContent = "取消";
    cancel.onclick = () => finish(null);
    const ok = document.createElement("button");
    ok.textContent = "插入";
    ok.className = "primary";
    ok.onclick = () => finish(input.value.trim() || null);
    input.onkeydown = (e) => {
      if (e.key === "Enter") ok.click();
      if (e.key === "Escape") finish(null);
    };
    actions.append(cancel, ok);
    setTimeout(() => input.focus(), 50);
  });
}

/** 脏检查：继续操作返回 true */
async function confirmDiscardIfDirty(action: string): Promise<boolean> {
  if (!dirty()) return true;
  const choice = await showModal(
    "有未保存的修改",
    `「${doc.name}」尚未保存，${action}前要先保存吗？`,
    [
      { label: "取消", value: "cancel" },
      { label: "不保存", value: "discard" },
      { label: "保存", value: "save", primary: true },
    ],
  );
  if (choice === "cancel") return false;
  if (choice === "save") return saveFile(false);
  return true;
}

/* ---------------- 渲染 / 状态 ---------------- */
function refreshChrome(): void {
  $("file-name").textContent = doc.name;
  $("dirty-dot").hidden = !dirty();
  $("status-path").textContent = doc.path ?? "未命名（未保存到文件）";
  $("status-path").title = doc.path ?? "";
  $("status-encoding").textContent = doc.encoding.toUpperCase();
  const c = countWords(doc.markdown);
  $("status-count").textContent = `${c.words} 字 · ${c.lines} 行`;
  document.title = `${dirty() ? "● " : ""}${doc.name} - LightMD`;
  if (outlineVisible) renderOutline();
  updateFormatActive();
}

function renderOutline(): void {
  const list = $("outline-list");
  const headings = parseOutline(doc.markdown);
  list.innerHTML = "";
  if (headings.length === 0) {
    list.innerHTML = '<div class="outline-empty">暂无标题</div>';
    return;
  }
  for (const h of headings) {
    const btn = document.createElement("button");
    btn.textContent = h.text || "（无标题）";
    btn.title = h.text;
    btn.style.paddingLeft = `${10 + (h.level - 1) * 14}px`;
    if (h.level === 1) btn.style.fontWeight = "600";
    btn.onclick = () => jumpToHeading(h);
    list.appendChild(btn);
  }
}

function jumpToHeading(h: Heading): void {
  if (mode === "source") {
    source.scrollToLine(h.line);
  } else if (mode === "wysiwyg") {
    wysiwyg.scrollToHeading(h.index);
  } else {
    const els = $("preview").querySelectorAll("h1,h2,h3,h4,h5,h6");
    els[h.index]?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function renderPreview(): void {
  $("preview").innerHTML = renderMarkdown(doc.markdown, doc.path);
}

/** 把当前模式编辑器内容同步回 doc.markdown（未编辑时保留原文保真） */
function syncFromEditor(): void {
  if (mode === "wysiwyg" && wysiwyg.edited) doc.markdown = wysiwyg.getMarkdown();
  if (mode === "source") doc.markdown = source.getMarkdown();
}

async function setMode(next: Mode): Promise<void> {
  if (next === mode) return;
  syncFromEditor();
  mode = next;
  for (const m of ["wysiwyg", "source", "preview"] as Mode[]) {
    $(`mode-${m}`).classList.toggle("active", m === mode);
  }
  $("editor-wysiwyg").hidden = mode !== "wysiwyg";
  $("editor-source").hidden = mode !== "source";
  $("preview").hidden = mode !== "preview";
  $("format-bar").hidden = mode === "preview";
  if (mode === "wysiwyg") await wysiwyg.load(doc.markdown);
  if (mode === "source") source.load(doc.markdown);
  if (mode === "preview") renderPreview();
  refreshChrome();
}

/* ---------------- 编辑 / 自动保存 / 草稿 ---------------- */
let autosaveTimer: number | undefined;
let draftTimer: number | undefined;

function onEdited(markdown: string): void {
  doc.markdown = markdown;
  refreshChrome();
  window.clearTimeout(draftTimer);
  draftTimer = window.setTimeout(() => {
    if (dirty()) {
      saveDraft({ path: doc.path, name: doc.name, content: doc.markdown, ts: Date.now() });
    }
  }, 600);
  if (autosave && doc.path && dirty()) {
    window.clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(() => void saveFile(false, true), 1500);
  }
}

/* ---------------- 文件操作 ---------------- */
async function loadDocument(
  path: string | null,
  name: string,
  content: string,
  encoding = "utf-8",
  bom = false,
): Promise<void> {
  content = normalizeHeadings(content);
  doc.path = path;
  doc.name = name;
  doc.markdown = content;
  doc.savedMarkdown = content;
  doc.encoding = encoding;
  doc.bom = bom;
  clearDraft();
  $("draft-banner").hidden = true;
  if (mode === "wysiwyg") await wysiwyg.load(content);
  if (mode === "source") source.load(content);
  if (mode === "preview") renderPreview();
  refreshChrome();
  if (isTauri) {
    await watchFile(path).catch(() => undefined);
    if (path) pushRecent(path, name);
  }
}

async function openPath(path: string): Promise<void> {
  try {
    const data = await readTextFile(path);
    await loadDocument(path, baseName(path), data.content, data.encoding, data.bom);
    statusMsg("");
  } catch (e) {
    toast(`打开失败：${String(e)}`);
  }
}

async function openFileFlow(): Promise<void> {
  if (!(await confirmDiscardIfDirty("打开新文件"))) return;
  if (isTauri) {
    const path = await pickOpenFile().catch(() => null);
    if (path) await openPath(path);
  } else {
    $("file-picker").click();
  }
}

async function saveFile(saveAs: boolean, silent = false): Promise<boolean> {
  syncFromEditor();
  if (!dirty() && !saveAs && doc.path) {
    if (!silent) toast("没有需要保存的修改");
    return true;
  }
  let target = doc.path;
  if (saveAs || !target) {
    const suggested = doc.name.endsWith(".md") || doc.name.endsWith(".markdown")
      ? doc.name
      : "未命名.md";
    if (isTauri) {
      target = await pickSaveFile(doc.path ?? suggested).catch(() => null);
      if (!target) return false;
    } else {
      downloadText(suggested, doc.markdown, "text/markdown");
      doc.savedMarkdown = doc.markdown;
      clearDraft();
      refreshChrome();
      toast("已下载保存");
      return true;
    }
  }
  try {
    await writeTextFile(target, doc.markdown, doc.encoding, doc.bom);
    const changedPath = target !== doc.path;
    doc.path = target;
    doc.name = baseName(target);
    doc.savedMarkdown = doc.markdown;
    clearDraft();
    if (changedPath) {
      await watchFile(target).catch(() => undefined);
      pushRecent(target, doc.name);
    }
    refreshChrome();
    statusMsg(silent ? `已自动保存 ${new Date().toLocaleTimeString("zh-CN", { hour12: false })}` : "");
    if (!silent) toast("已保存");
    return true;
  } catch (e) {
    toast(`保存失败：${String(e)}`);
    return false;
  }
}

async function newDocument(): Promise<void> {
  if (!(await confirmDiscardIfDirty("新建文档"))) return;
  await loadDocument(null, "未命名.md", "# 未命名\n\n");
  if (mode === "preview") await setMode("wysiwyg");
}

/* ---------------- 导出 ---------------- */
async function exportHtml(): Promise<void> {
  syncFromEditor();
  // 导出文件里保留相对图片路径（不写 asset:// 协议地址）
  const html = buildStandaloneHtml(doc.markdown, doc.name, null);
  const name = doc.name.replace(/\.(md|markdown|txt)$/i, "") + ".html";
  if (isTauri) {
    const target = await pickSaveFile(name, [
      { name: "HTML", extensions: ["html"] },
    ]).catch(() => null);
    if (!target) return;
    try {
      await writeTextFile(target, html, "utf-8", false);
      toast("HTML 已导出");
    } catch (e) {
      toast(`导出失败：${String(e)}`);
    }
  } else {
    downloadText(name, html, "text/html");
    toast("HTML 已导出");
  }
}

async function exportPdf(): Promise<void> {
  syncFromEditor();
  renderPreview();
  toast("在打印对话框中选择「Microsoft Print to PDF」");
  window.setTimeout(() => window.print(), 350);
}

/* ---------------- 查找替换 ---------------- */
function findOccurrences(query: string): number[] {
  const hits: number[] = [];
  if (!query) return hits;
  let i = doc.markdown.indexOf(query);
  while (i !== -1) {
    hits.push(i);
    i = doc.markdown.indexOf(query, i + Math.max(query.length, 1));
  }
  return hits;
}

function updateFindCount(): void {
  const q = ($("find-input") as HTMLInputElement).value;
  syncFromEditor();
  const hits = findOccurrences(q);
  $("find-count").textContent = q ? `${hits.length} 处` : "";
}

function gotoFind(direction: 1 | -1): void {
  const q = ($("find-input") as HTMLInputElement).value;
  if (!q) return;
  syncFromEditor();
  const hits = findOccurrences(q);
  if (hits.length === 0) {
    toast("未找到");
    return;
  }
  findIndex = (findIndex + direction + hits.length) % hits.length;
  const pos = hits[findIndex];
  $("find-count").textContent = `${findIndex + 1} / ${hits.length}`;
  if (mode === "source") {
    source.selectRange(pos, pos + q.length);
  } else {
    // 预览/WYSIWYG 用浏览器查找定位
    const win = window as unknown as { find?: (s: string) => boolean };
    win.find?.(q);
  }
}

async function replaceCurrent(all: boolean): Promise<void> {
  const q = ($("find-input") as HTMLInputElement).value;
  const replacement = ($("replace-input") as HTMLInputElement).value;
  if (!q) return;
  syncFromEditor();
  if (!doc.markdown.includes(q)) {
    toast("未找到");
    return;
  }
  doc.markdown = all
    ? doc.markdown.split(q).join(replacement)
    : doc.markdown.replace(q, replacement);
  if (mode === "wysiwyg") await wysiwyg.load(doc.markdown);
  if (mode === "source") source.load(doc.markdown);
  if (mode === "preview") renderPreview();
  onEdited(doc.markdown);
  updateFindCount();
  toast(all ? "已全部替换" : "已替换一处");
}

/* ---------------- 菜单 ---------------- */
function closeMenus(): void {
  $("recent-menu").hidden = true;
  $("export-menu").hidden = true;
}

function renderRecentMenu(): void {
  const menu = $("recent-menu");
  menu.innerHTML = "";
  const recent = loadRecent();
  if (!isTauri || recent.length === 0) {
    menu.innerHTML = '<div class="menu-empty">暂无最近文件</div>';
    return;
  }
  for (const item of recent) {
    const btn = document.createElement("button");
    btn.innerHTML = "";
    const title = document.createElement("span");
    title.textContent = item.name;
    const sub = document.createElement("span");
    sub.className = "recent-path";
    sub.textContent = item.path;
    btn.append(title, sub);
    btn.onclick = async () => {
      closeMenus();
      if (await confirmDiscardIfDirty("打开文件")) await openPath(item.path);
    };
    menu.appendChild(btn);
  }
}

/* ---------------- 事件绑定 ---------------- */
function bindUi(): void {
  $("mode-wysiwyg").onclick = () => void setMode("wysiwyg");
  $("mode-source").onclick = () => void setMode("source");
  $("mode-preview").onclick = () => void setMode("preview");
  $("btn-open").onclick = () => void openFileFlow();
  $("btn-save").onclick = () => void saveFile(false);
  $("btn-outline").onclick = () => {
    outlineVisible = !outlineVisible;
    $("outline").hidden = !outlineVisible;
    if (outlineVisible) renderOutline();
  };
  $("btn-recent").onclick = (e) => {
    e.stopPropagation();
    renderRecentMenu();
    const menu = $("recent-menu");
    const wasHidden = menu.hidden;
    closeMenus();
    menu.hidden = !wasHidden;
  };
  $("btn-export").onclick = (e) => {
    e.stopPropagation();
    const menu = $("export-menu");
    const wasHidden = menu.hidden;
    closeMenus();
    menu.hidden = !wasHidden;
  };
  document.addEventListener("click", closeMenus);
  $("export-menu").querySelectorAll<HTMLButtonElement>("button").forEach((btn) => {
    btn.onclick = () => {
      closeMenus();
      const kind = btn.dataset.export;
      if (kind === "html") void exportHtml();
      if (kind === "pdf") void exportPdf();
      if (kind === "saveas") void saveFile(true);
    };
  });

  const themeBtn = $("btn-theme");
  const themeLabel = () =>
    (themeBtn.title = `主题：${{ system: "跟随系统", light: "浅色", dark: "深色" }[themePref]}（点击切换）`);
  themeLabel();
  themeBtn.onclick = () => {
    themePref = themePref === "system" ? "light" : themePref === "light" ? "dark" : "system";
    saveThemePref(themePref);
    applyTheme(themePref);
    themeLabel();
    toast(`主题：${{ system: "跟随系统", light: "浅色", dark: "深色" }[themePref]}`);
  };
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (themePref === "system") applyTheme(themePref);
  });

  const autosaveToggle = $("autosave-toggle") as HTMLInputElement;
  autosaveToggle.checked = autosave;
  autosaveToggle.onchange = () => {
    autosave = autosaveToggle.checked;
    saveAutosave(autosave);
    toast(autosave ? "自动保存已开启" : "自动保存已关闭");
  };

  // 常驻格式工具栏
  $("format-bar").querySelectorAll<HTMLButtonElement>("button[data-format]").forEach((btn) => {
    btn.addEventListener("mousedown", (e) => e.preventDefault()); // 保住编辑器选区
    btn.onclick = async () => {
      const action = btn.dataset.format as FormatAction;
      let payload: string | undefined;
      if (action === "link") {
        const url = await promptModal("插入链接", "https://…", "https://");
        if (!url) return;
        payload = url;
      }
      if (action === "image") {
        const url = await promptModal(
          "插入图片",
          "图片地址或相对路径，如 图片/示例.png",
        );
        if (!url) return;
        payload = url;
      }
      if (mode === "wysiwyg") {
        if (!wysiwyg.execFormat(action, payload)) toast("先把光标放到要格式化的位置");
      } else if (mode === "source") {
        source.applyFormat(action, payload);
      }
      updateFormatActive();
    };
  });
  // 所见即所得选区变化时同步工具栏高亮
  document.addEventListener("selectionchange", () => {
    if (mode === "wysiwyg") updateFormatActive();
  });

  // 设置面板
  const settingsBackdrop = $("settings-backdrop");
  const syncSettingsUi = () => {
    ($("set-theme") as HTMLSelectElement).value = themePref;
    ($("set-default-mode") as HTMLSelectElement).value = settings.defaultMode;
    ($("set-font-size") as HTMLInputElement).value = String(settings.fontSize);
    $("set-font-size-val").textContent = `${settings.fontSize}px`;
    ($("set-autosave") as HTMLInputElement).checked = autosave;
    ($("set-outline") as HTMLInputElement).checked = settings.outlineDefault;
  };
  $("btn-settings").onclick = () => {
    syncSettingsUi();
    settingsBackdrop.hidden = false;
  };
  $("settings-close").onclick = () => (settingsBackdrop.hidden = true);
  settingsBackdrop.addEventListener("click", (e) => {
    if (e.target === settingsBackdrop) settingsBackdrop.hidden = true;
  });
  $("btn-default-app").onclick = async () => {
    if (!isTauri) {
      toast("桌面版中可一键打开 Windows 默认应用设置");
      return;
    }
    try {
      await openDefaultAppsSettings();
      toast("在系统设置中搜索「.md」，选择 LightMD");
    } catch (e) {
      toast(String(e));
    }
  };
  ($("set-theme") as HTMLSelectElement).onchange = (e) => {
    themePref = (e.target as HTMLSelectElement).value as ThemePref;
    saveThemePref(themePref);
    applyTheme(themePref);
  };
  ($("set-default-mode") as HTMLSelectElement).onchange = (e) => {
    settings.defaultMode = (e.target as HTMLSelectElement).value as Mode;
    saveSettings(settings);
    toast("下次启动生效");
  };
  ($("set-font-size") as HTMLInputElement).oninput = (e) => {
    settings.fontSize = Number((e.target as HTMLInputElement).value);
    $("set-font-size-val").textContent = `${settings.fontSize}px`;
    document.documentElement.style.setProperty(
      "--editor-font-size",
      `${settings.fontSize}px`,
    );
    saveSettings(settings);
  };
  ($("set-autosave") as HTMLInputElement).onchange = (e) => {
    autosave = (e.target as HTMLInputElement).checked;
    saveAutosave(autosave);
    autosaveToggle.checked = autosave;
  };
  ($("set-outline") as HTMLInputElement).onchange = (e) => {
    settings.outlineDefault = (e.target as HTMLInputElement).checked;
    saveSettings(settings);
  };

  // 浏览器兜底：文件选择
  ($("file-picker") as HTMLInputElement).onchange = async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    await loadDocument(null, file.name, await file.text());
  };

  // HTML5 拖拽（浏览器）；Tauri 用原生事件拿真实路径
  const content = $("content");
  content.addEventListener("dragover", (e) => {
    e.preventDefault();
    if (!isTauri) $("drop-hint").hidden = false;
  });
  content.addEventListener("dragleave", () => ($("drop-hint").hidden = true));
  content.addEventListener("drop", async (e) => {
    e.preventDefault();
    $("drop-hint").hidden = true;
    if (isTauri) return; // 原生拖拽处理
    const file = e.dataTransfer?.files?.[0];
    if (file && (await confirmDiscardIfDirty("打开文件"))) {
      await loadDocument(null, file.name, await file.text());
    }
  });

  // 预览/WYSIWYG 中链接点击：外部浏览器打开，不在应用内导航
  document.addEventListener("click", (e) => {
    const anchor = (e.target as HTMLElement).closest("a");
    const href = anchor?.getAttribute("href");
    if (!href) return;
    if (/^(https?:|mailto:)/i.test(href)) {
      e.preventDefault();
      openExternal(href);
    } else if (href.startsWith("#")) {
      e.preventDefault();
    }
  });

  // 查找栏
  $("find-input").addEventListener("input", () => {
    findIndex = -1;
    updateFindCount();
  });
  $("find-next").onclick = () => gotoFind(1);
  $("find-prev").onclick = () => gotoFind(-1);
  $("replace-one").onclick = () => void replaceCurrent(false);
  $("replace-all").onclick = () => void replaceCurrent(true);
  $("find-close").onclick = () => ($("find-bar").hidden = true);
  $("find-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") gotoFind(e.shiftKey ? -1 : 1);
  });

  // 草稿恢复
  $("draft-restore").onclick = async () => {
    const draft = loadDraft();
    $("draft-banner").hidden = true;
    if (!draft) return;
    doc.path = draft.path;
    doc.name = draft.name;
    doc.markdown = draft.content;
    doc.savedMarkdown = ""; // 标记为未保存
    if (mode === "wysiwyg") await wysiwyg.load(draft.content);
    if (mode === "source") source.load(draft.content);
    if (mode === "preview") renderPreview();
    refreshChrome();
    if (isTauri && draft.path) await watchFile(draft.path).catch(() => undefined);
    toast("草稿已恢复，记得保存");
  };
  $("draft-discard").onclick = () => {
    clearDraft();
    $("draft-banner").hidden = true;
  };

  document.addEventListener("keydown", (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "o") {
      e.preventDefault();
      void openFileFlow();
    } else if (mod && e.shiftKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void saveFile(true);
    } else if (mod && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void saveFile(false);
    } else if (mod && e.key.toLowerCase() === "n") {
      e.preventDefault();
      void newDocument();
    } else if (mod && e.key.toLowerCase() === "f") {
      if (mode === "source") return; // CodeMirror 自带查找替换面板
      e.preventDefault();
      $("find-bar").hidden = false;
      ($("find-input") as HTMLInputElement).focus();
      ($("find-input") as HTMLInputElement).select();
    } else if (mod && e.key === "1") {
      e.preventDefault();
      void setMode("wysiwyg");
    } else if (mod && e.key === "2") {
      e.preventDefault();
      void setMode("source");
    } else if (mod && e.key === "3") {
      e.preventDefault();
      void setMode("preview");
    } else if (mod && e.key === "\\") {
      e.preventDefault();
      $("btn-outline").click();
    } else if (e.key === "Escape") {
      $("find-bar").hidden = true;
      $("settings-backdrop").hidden = true;
      closeMenus();
    }
  });

  window.addEventListener("beforeunload", (e) => {
    syncFromEditor();
    if (dirty()) e.preventDefault();
  });
}

/* ---------------- Tauri 集成 ---------------- */
async function bindTauri(): Promise<void> {
  if (!isTauri) return;
  const win = getCurrentWindow();
  $("win-controls").hidden = false;
  $("win-min").onclick = () => void win.minimize();
  $("win-max").onclick = () => void win.toggleMaximize();
  $("win-close").onclick = () => void win.close();

  await win.onCloseRequested(async (event) => {
    syncFromEditor();
    if (!dirty()) return;
    event.preventDefault();
    if (await confirmDiscardIfDirty("关闭窗口")) {
      await win.destroy();
    }
  });

  await onNativeDrop(async (paths, hovering) => {
    $("drop-hint").hidden = !hovering;
    const mdPath = paths.find((p) => /\.(md|markdown|txt)$/i.test(p));
    if (mdPath && (await confirmDiscardIfDirty("打开文件"))) {
      await openPath(mdPath);
    }
  });

  await onOpenFiles(async (paths) => {
    const mdPath = paths.find((p) => /\.(md|markdown|txt)$/i.test(p));
    if (mdPath && mdPath !== doc.path && (await confirmDiscardIfDirty("打开文件"))) {
      await openPath(mdPath);
    }
  });

  await onExternalChange(async (path) => {
    if (path !== doc.path || externalPromptOpen) return;
    let data;
    try {
      data = await readTextFile(path);
    } catch {
      return;
    }
    // 自己保存触发的事件：磁盘内容与已保存一致则忽略
    if (data.content === doc.savedMarkdown) return;
    externalPromptOpen = true;
    try {
      const choice = await showModal(
        "文件已被外部修改",
        dirty()
          ? `「${doc.name}」在磁盘上已被其他程序修改，你当前也有未保存的修改。重新加载将丢弃当前修改。`
          : `「${doc.name}」在磁盘上已被其他程序修改，是否重新加载？`,
        [
          { label: "保留当前", value: "keep" },
          { label: "重新加载", value: "reload", primary: true },
        ],
      );
      if (choice === "reload") {
        await loadDocument(path, baseName(path), data.content, data.encoding, data.bom);
        toast("已重新加载外部修改");
      } else {
        // 保留当前：以磁盘新内容为已保存基线，避免反复提示
        doc.savedMarkdown = data.content;
        refreshChrome();
      }
    } finally {
      externalPromptOpen = false;
    }
  });

  // 双击 .md 启动 / 单实例转发的文件
  const pending = await takePendingFiles().catch(() => [] as string[]);
  const first = pending.find((p) => /\.(md|markdown|txt)$/i.test(p));
  if (first) await openPath(first);
}

/* ---------------- 启动 ---------------- */
async function init(): Promise<void> {
  applyTheme(themePref);
  document.documentElement.style.setProperty(
    "--editor-font-size",
    `${settings.fontSize}px`,
  );
  bindUi();
  await wysiwyg.load(doc.markdown);
  if (settings.defaultMode !== "wysiwyg") await setMode(settings.defaultMode);
  if (outlineVisible) {
    $("outline").hidden = false;
    renderOutline();
  }
  refreshChrome();
  await bindTauri();
  // 无待打开文件时才提示草稿恢复
  if (!doc.path) {
    const draft = loadDraft();
    if (draft && draft.content && draft.content !== doc.markdown) {
      $("draft-banner").hidden = false;
    }
  }
}

void init();
