// 工作区状态：最近文件 / 主题 / 草稿 / 自动保存偏好（本地持久化，离线）
export interface RecentItem {
  path: string;
  name: string;
  ts: number;
}

const RECENT_KEY = "lightmd.recent";
const THEME_KEY = "lightmd.theme";
const DRAFT_KEY = "lightmd.draft";
const AUTOSAVE_KEY = "lightmd.autosave";

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function loadRecent(): RecentItem[] {
  return readJson<RecentItem[]>(RECENT_KEY, []);
}

export function pushRecent(path: string, name: string): RecentItem[] {
  const list = loadRecent().filter((r) => r.path !== path);
  list.unshift({ path, name, ts: Date.now() });
  const trimmed = list.slice(0, 12);
  localStorage.setItem(RECENT_KEY, JSON.stringify(trimmed));
  return trimmed;
}

export type ThemePref = "system" | "light" | "dark";

export function loadThemePref(): ThemePref {
  const v = localStorage.getItem(THEME_KEY);
  return v === "light" || v === "dark" ? v : "system";
}

export function saveThemePref(pref: ThemePref): void {
  localStorage.setItem(THEME_KEY, pref);
}

export function applyTheme(pref: ThemePref): void {
  const dark =
    pref === "dark" ||
    (pref === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export interface Draft {
  path: string | null;
  name: string;
  content: string;
  ts: number;
}

export function saveDraft(draft: Draft): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* 超限则放弃草稿，不打扰编辑 */
  }
}

export function loadDraft(): Draft | null {
  return readJson<Draft | null>(DRAFT_KEY, null);
}

export function clearDraft(): void {
  localStorage.removeItem(DRAFT_KEY);
}

export function loadAutosave(): boolean {
  return localStorage.getItem(AUTOSAVE_KEY) !== "off";
}

export function saveAutosave(on: boolean): void {
  localStorage.setItem(AUTOSAVE_KEY, on ? "on" : "off");
}

export interface AppSettings {
  defaultMode: "wysiwyg" | "source" | "preview";
  fontSize: number;
  outlineDefault: boolean;
}

const SETTINGS_KEY = "lightmd.settings";

export function loadSettings(): AppSettings {
  const raw = readJson<Partial<AppSettings>>(SETTINGS_KEY, {});
  return {
    defaultMode:
      raw.defaultMode === "source" || raw.defaultMode === "preview"
        ? raw.defaultMode
        : "wysiwyg",
    fontSize:
      typeof raw.fontSize === "number"
        ? Math.min(22, Math.max(13, raw.fontSize))
        : 16,
    outlineDefault: raw.outlineDefault === true,
  };
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}
