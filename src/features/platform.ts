// 平台抽象：Tauri 原生能力 / 浏览器兜底（网页版先行，计划书 M2）
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as dialogOpen, save as dialogSave } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";

export const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface FileData {
  content: string;
  encoding: string; // "utf-8" | "gbk"
  bom: boolean;
  modified_ms: number;
}

export const MD_FILTERS = [
  { name: "Markdown", extensions: ["md", "markdown", "txt"] },
];

export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}
export function dirName(path: string): string {
  const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return i >= 0 ? path.slice(0, i) : "";
}

/** 把相对路径解析为可显示的 URL（本地图片，含中文路径编码） */
export function resolveAssetUrl(src: string, docPath: string | null): string {
  if (/^(https?:|data:|blob:|asset:)/i.test(src)) return src;
  if (!isTauri || !docPath) return src;
  let decoded = src;
  try {
    decoded = decodeURIComponent(src);
  } catch {
    /* 保持原样 */
  }
  const isAbs = /^[a-zA-Z]:[\\/]/.test(decoded) || decoded.startsWith("/");
  const abs = isAbs
    ? decoded
    : `${dirName(docPath)}/${decoded}`.replace(/\//g, "\\");
  return convertFileSrc(abs);
}

export async function pickOpenFile(): Promise<string | null> {
  const picked = await dialogOpen({ multiple: false, filters: MD_FILTERS });
  return typeof picked === "string" ? picked : null;
}

export async function pickSaveFile(
  defaultName: string,
  filters = MD_FILTERS,
): Promise<string | null> {
  return dialogSave({ defaultPath: defaultName, filters });
}

export function readTextFile(path: string): Promise<FileData> {
  return invoke<FileData>("read_text_file", { path });
}

export function writeTextFile(
  path: string,
  content: string,
  encoding: string,
  bom: boolean,
): Promise<void> {
  return invoke("write_text_file", { path, content, encoding, bom });
}

export function watchFile(path: string | null): Promise<void> {
  return invoke("watch_file", { path });
}

/** 打开 Windows「默认应用」设置页（设 .md 默认打开方式） */
export function openDefaultAppsSettings(): Promise<void> {
  return invoke("open_default_apps_settings");
}

export function takePendingFiles(): Promise<string[]> {
  return invoke<string[]>("take_pending_files");
}

export async function onExternalChange(
  cb: (path: string) => void,
): Promise<void> {
  await listen<string>("external-change", (e) => cb(e.payload));
}

export async function onOpenFiles(cb: (paths: string[]) => void): Promise<void> {
  await listen<string[]>("open-files", (e) => cb(e.payload));
}

/** Tauri 原生拖拽（拿到真实路径）；返回取消函数 */
export async function onNativeDrop(
  cb: (paths: string[], hovering: boolean) => void,
): Promise<void> {
  await getCurrentWebview().onDragDropEvent((event) => {
    const p = event.payload;
    if (p.type === "drop") cb(p.paths, false);
    else if (p.type === "over" || p.type === "enter") cb([], true);
    else cb([], false);
  });
}

export function openExternal(url: string): void {
  if (isTauri) {
    void openUrl(url).catch(() => window.open(url, "_blank"));
  } else {
    window.open(url, "_blank", "noopener");
  }
}

export { getCurrentWindow };
