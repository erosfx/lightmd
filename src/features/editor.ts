// 编辑器：Milkdown Crepe 所见即所得（按需装配特性，守轻量）+ CodeMirror 6 源码模式
import { CrepeBuilder } from "@milkdown/crepe/builder";
import { codeMirror } from "@milkdown/crepe/feature/code-mirror";
import { listItem } from "@milkdown/crepe/feature/list-item";
import { linkTooltip } from "@milkdown/crepe/feature/link-tooltip";
import { cursor } from "@milkdown/crepe/feature/cursor";
import { imageBlock } from "@milkdown/crepe/feature/image-block";
import { blockEdit } from "@milkdown/crepe/feature/block-edit";
import { toolbar } from "@milkdown/crepe/feature/toolbar";
import { placeholder } from "@milkdown/crepe/feature/placeholder";
import { table } from "@milkdown/crepe/feature/table";
import "@milkdown/crepe/theme/common/style.css";
import "@milkdown/crepe/theme/frame.css";
import { EditorView, basicSetup } from "codemirror";
import { markdown } from "@codemirror/lang-markdown";
import { LanguageDescription, StreamLanguage } from "@codemirror/language";
import { commandsCtx, editorViewCtx } from "@milkdown/kit/core";
import {
  toggleStrongCommand, toggleEmphasisCommand, toggleInlineCodeCommand,
  wrapInHeadingCommand, turnIntoTextCommand, toggleBlockquoteCommand,
  toggleBulletListCommand, toggleOrderedListCommand, createCodeBlockCommand,
  insertHrCommand, insertImageCommand, toggleLinkCommand,
} from "@milkdown/kit/preset/commonmark";
import {
  toggleStrikethroughCommand, toggleTaskListCommand, insertTableCommand,
} from "@milkdown/kit/preset/gfm";
import { resolveAssetUrl } from "./platform";

export type FormatAction =
  | "bold" | "italic" | "strike" | "code" | "link"
  | "h1" | "h2" | "h3" | "text" | "quote"
  | "bullet" | "ordered" | "task" | "table" | "codeblock" | "hr" | "image";

/** 代码块只注册常用语言（计划书：高亮按需加载，防体积膨胀） */
const codeLanguages: LanguageDescription[] = [
  LanguageDescription.of({
    name: "JavaScript", alias: ["js", "jsx"], extensions: ["js", "jsx"],
    load: async () => (await import("@codemirror/lang-javascript")).javascript(),
  }),
  LanguageDescription.of({
    name: "TypeScript", alias: ["ts", "tsx"], extensions: ["ts", "tsx"],
    load: async () =>
      (await import("@codemirror/lang-javascript")).javascript({ typescript: true }),
  }),
  LanguageDescription.of({
    name: "Python", alias: ["py"], extensions: ["py"],
    load: async () => (await import("@codemirror/lang-python")).python(),
  }),
  LanguageDescription.of({
    name: "Rust", alias: ["rs"], extensions: ["rs"],
    load: async () => (await import("@codemirror/lang-rust")).rust(),
  }),
  LanguageDescription.of({
    name: "C++", alias: ["cpp", "c"], extensions: ["cpp", "c", "h"],
    load: async () => (await import("@codemirror/lang-cpp")).cpp(),
  }),
  LanguageDescription.of({
    name: "Java", alias: [], extensions: ["java"],
    load: async () => (await import("@codemirror/lang-java")).java(),
  }),
  LanguageDescription.of({
    name: "Go", alias: [], extensions: ["go"],
    load: async () => (await import("@codemirror/lang-go")).go(),
  }),
  LanguageDescription.of({
    name: "SQL", alias: [], extensions: ["sql"],
    load: async () => (await import("@codemirror/lang-sql")).sql(),
  }),
  LanguageDescription.of({
    name: "JSON", alias: [], extensions: ["json"],
    load: async () => (await import("@codemirror/lang-json")).json(),
  }),
  LanguageDescription.of({
    name: "HTML", alias: ["xml", "vue"], extensions: ["html", "xml"],
    load: async () => (await import("@codemirror/lang-html")).html(),
  }),
  LanguageDescription.of({
    name: "CSS", alias: [], extensions: ["css"],
    load: async () => (await import("@codemirror/lang-css")).css(),
  }),
  LanguageDescription.of({
    name: "YAML", alias: ["yml"], extensions: ["yaml", "yml"],
    load: async () => (await import("@codemirror/lang-yaml")).yaml(),
  }),
  LanguageDescription.of({
    name: "Markdown", alias: ["md"], extensions: ["md"],
    load: async () => markdown(),
  }),
  LanguageDescription.of({
    name: "Shell", alias: ["bash", "sh", "zsh", "powershell", "ps1"],
    extensions: ["sh", "ps1"],
    load: async () => {
      const { shell } = await import("@codemirror/legacy-modes/mode/shell");
      const { LanguageSupport } = await import("@codemirror/language");
      return new LanguageSupport(StreamLanguage.define(shell));
    },
  }),
];

export class WysiwygEditor {
  private crepe: CrepeBuilder | null = null;
  /** 载入后序列化基线：与之相同视为未编辑，保存时写回原文（保真策略） */
  baseline = "";

  constructor(
    private root: HTMLElement,
    private getDocPath: () => string | null,
    private onChange: (markdown: string) => void,
  ) {}

  async load(source: string): Promise<void> {
    await this.destroy();
    this.root.innerHTML = "";
    // 按需装配：不带 LaTeX(KaTeX)/AI/MDX/TopBar，守轻量底线
    const crepe = new CrepeBuilder({
      root: this.root,
      defaultValue: source,
      locale: {
        "common.confirm": "确定",
        "placeholder.text": "开始写作…",
        "format.bold": "加粗",
        "format.italic": "斜体",
        "format.strikethrough": "删除线",
        "format.inlineCode": "行内代码",
        "format.link": "链接",
        "block.paragraph": "正文",
        "block.heading1": "标题 1",
        "block.heading2": "标题 2",
        "block.heading3": "标题 3",
        "block.heading4": "标题 4",
        "block.heading5": "标题 5",
        "block.heading6": "标题 6",
        "block.quote": "引用",
        "block.divider": "分割线",
        "block.bulletList": "无序列表",
        "block.orderedList": "有序列表",
        "block.taskList": "任务列表",
        "block.image": "图片",
        "block.table": "表格",
        "block.codeBlock": "代码块",
        "slashMenu.text": "文本",
        "slashMenu.listGroup": "列表",
        "slashMenu.advancedGroup": "高级",
        "link.placeholder": "粘贴链接…",
        "link.copy": "复制链接",
        "link.edit": "编辑链接",
        "link.remove": "移除链接",
        "image.upload": "上传",
        "image.uploadFile": "上传文件",
        "image.pasteLink": "或粘贴链接",
        "code.searchLanguage": "搜索语言",
        "code.noResult": "无结果",
        "code.noLanguage": "纯文本",
        "code.copy": "复制",
        "code.edit": "编辑",
        "code.hide": "隐藏",
        "code.preview": "预览",
        "table.addRow": "添加行",
        "table.addColumn": "添加列",
        "table.deleteRow": "删除行",
        "table.deleteColumn": "删除列",
        "table.alignLeft": "左对齐",
        "table.alignCenter": "居中",
        "table.alignRight": "右对齐",
      },
    });
    crepe
      .addFeature(codeMirror, { languages: codeLanguages })
      .addFeature(listItem)
      .addFeature(linkTooltip)
      .addFeature(cursor)
      .addFeature(imageBlock, {
        // 本地图片只改显示 URL，不改 Markdown 原文
        proxyDomURL: (url: string) => resolveAssetUrl(url, this.getDocPath()),
        onUpload: async (file: File) => fileToDataUrl(file),
        inlineOnUpload: async (file: File) => fileToDataUrl(file),
        blockOnUpload: async (file: File) => fileToDataUrl(file),
      })
      .addFeature(blockEdit)
      .addFeature(toolbar)
      .addFeature(placeholder, { text: "开始写作，输入 / 插入块…" })
      .addFeature(table);
    crepe.on((listener) => {
      listener.markdownUpdated((_ctx, md) => {
        if (md !== this.baseline) this.onChange(md);
      });
    });
    this.crepe = crepe;
    await crepe.create();
    this.baseline = crepe.getMarkdown();
  }

  getMarkdown(): string {
    return this.crepe ? this.crepe.getMarkdown() : this.baseline;
  }

  get edited(): boolean {
    return this.crepe !== null && this.getMarkdown() !== this.baseline;
  }

  scrollToHeading(index: number): void {
    const headings = this.root.querySelectorAll(
      ".ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6",
    );
    headings[index]?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  focus(): void {
    this.root.querySelector<HTMLElement>(".ProseMirror")?.focus();
  }

  /** 常驻格式工具栏：调用 Milkdown 命令作用于当前选区/光标块 */
  execFormat(action: FormatAction, payload?: string): boolean {
    if (!this.crepe) return false;
    let ok = false;
    this.crepe.editor.action((ctx) => {
      const commands = ctx.get(commandsCtx);
      switch (action) {
        case "bold": ok = commands.call(toggleStrongCommand.key); break;
        case "italic": ok = commands.call(toggleEmphasisCommand.key); break;
        case "strike": ok = commands.call(toggleStrikethroughCommand.key); break;
        case "code": ok = commands.call(toggleInlineCodeCommand.key); break;
        case "link":
          ok = commands.call(toggleLinkCommand.key, { href: payload ?? "https://" });
          break;
        case "h1": ok = commands.call(wrapInHeadingCommand.key, 1); break;
        case "h2": ok = commands.call(wrapInHeadingCommand.key, 2); break;
        case "h3": ok = commands.call(wrapInHeadingCommand.key, 3); break;
        case "text": ok = commands.call(turnIntoTextCommand.key); break;
        case "quote": ok = commands.call(toggleBlockquoteCommand.key); break;
        case "bullet": ok = commands.call(toggleBulletListCommand.key); break;
        case "ordered": ok = commands.call(toggleOrderedListCommand.key); break;
        case "task": ok = commands.call(toggleTaskListCommand.key); break;
        case "table": ok = commands.call(insertTableCommand.key, { row: 3, col: 3 }); break;
        case "codeblock": ok = commands.call(createCodeBlockCommand.key); break;
        case "hr": ok = commands.call(insertHrCommand.key); break;
        case "image":
          ok = commands.call(insertImageCommand.key, {
            src: payload ?? "",
            alt: "图片",
          });
          break;
      }
    });
    this.focus();
    return ok;
  }

  /** 当前光标/选区所处的格式（供常驻工具栏高亮指示） */
  getActiveFormats(): Set<FormatAction> {
    const active = new Set<FormatAction>();
    if (!this.crepe) return active;
    this.crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const { selection } = view.state;
      const { $from, from, to, empty } = selection;
      let inList = false;
      for (let depth = $from.depth; depth > 0; depth--) {
        const node = $from.node(depth);
        switch (node.type.name) {
          case "heading": {
            const level = Number(node.attrs.level) || 1;
            if (level <= 3) active.add(`h${level}` as FormatAction);
            break;
          }
          case "paragraph":
            if (!inList) active.add("text");
            break;
          case "blockquote":
            active.add("quote");
            break;
          case "bullet_list":
            inList = true;
            active.add("bullet");
            break;
          case "ordered_list":
            inList = true;
            active.add("ordered");
            break;
          case "list_item":
            if (node.attrs.checked !== null && node.attrs.checked !== undefined) {
              active.add("task");
              active.delete("bullet");
            }
            break;
          case "code_block":
            active.add("codeblock");
            break;
        }
      }
      const markNames = new Set<string>();
      if (empty) {
        const marks = view.state.storedMarks ?? $from.marks();
        marks.forEach((m) => markNames.add(m.type.name));
      } else {
        view.state.doc.nodesBetween(from, to, (node) => {
          node.marks.forEach((m) => markNames.add(m.type.name));
        });
      }
      if (markNames.has("strong")) active.add("bold");
      if (markNames.has("emphasis")) active.add("italic");
      if (markNames.has("strike_through")) active.add("strike");
      if (markNames.has("inlineCode")) active.add("code");
      if (markNames.has("link")) active.add("link");
    });
    return active;
  }

  async destroy(): Promise<void> {
    if (this.crepe) {
      const c = this.crepe;
      this.crepe = null;
      await c.destroy().catch(() => undefined);
    }
  }
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export class SourceEditor {
  private view: EditorView | null = null;

  constructor(
    private root: HTMLElement,
    private onChange: (markdown: string) => void,
    private onSelection?: () => void,
  ) {}

  load(source: string): void {
    if (!this.view) {
      this.view = new EditorView({
        parent: this.root,
        extensions: [
          basicSetup,
          markdown(),
          EditorView.lineWrapping,
          EditorView.updateListener.of((u) => {
            if (u.docChanged) this.onChange(u.state.doc.toString());
            if (u.selectionSet || u.docChanged) this.onSelection?.();
          }),
        ],
      });
    }
    const current = this.view.state.doc.toString();
    if (current !== source) {
      this.view.dispatch({
        changes: { from: 0, to: current.length, insert: source },
      });
    }
  }

  getMarkdown(): string {
    return this.view ? this.view.state.doc.toString() : "";
  }

  scrollToLine(line: number): void {
    if (!this.view) return;
    const doc = this.view.state.doc;
    const pos = doc.line(Math.min(line + 1, doc.lines)).from;
    this.view.dispatch({
      selection: { anchor: pos },
      effects: EditorView.scrollIntoView(pos, { y: "start", yMargin: 24 }),
    });
    this.view.focus();
  }

  selectRange(from: number, to: number): void {
    if (!this.view) return;
    this.view.dispatch({
      selection: { anchor: from, head: to },
      effects: EditorView.scrollIntoView(from, { y: "center" }),
    });
    this.view.focus();
  }

  focus(): void {
    this.view?.focus();
  }

  /** 当前行/选区所处的格式（供常驻工具栏高亮指示） */
  getActiveFormats(): Set<FormatAction> {
    const active = new Set<FormatAction>();
    if (!this.view) return active;
    const { from, to } = this.view.state.selection.main;
    const line = this.view.state.doc.lineAt(from).text;
    const heading = line.match(/^(#{1,3})\s/);
    if (heading) active.add(`h${heading[1].length}` as FormatAction);
    else if (/^>\s?/.test(line)) active.add("quote");
    else if (/^[-*+]\s+\[[ xX]\]\s/.test(line)) active.add("task");
    else if (/^[-*+]\s+/.test(line)) active.add("bullet");
    else if (/^\d+[.)]\s+/.test(line)) active.add("ordered");
    else active.add("text");
    const around = this.view.state.sliceDoc(
      Math.max(0, from - 2),
      Math.min(this.view.state.doc.length, to + 2),
    );
    const selected = this.view.state.sliceDoc(from, to);
    if (selected && around.includes(`**${selected}**`)) active.add("bold");
    if (selected && around.includes(`~~${selected}~~`)) active.add("strike");
    if (selected && around.includes(`\`${selected}\``)) active.add("code");
    return active;
  }

  /** 源码模式格式工具栏：包裹选区 / 行首前缀 / 插入片段 */
  applyFormat(action: FormatAction, payload?: string): void {
    if (!this.view) return;
    const view = this.view;
    const { from, to } = view.state.selection.main;
    const selected = view.state.sliceDoc(from, to);

    const wrap = (before: string, after: string, placeholder: string) => {
      const text = selected || placeholder;
      view.dispatch({
        changes: { from, to, insert: `${before}${text}${after}` },
        selection: {
          anchor: from + before.length,
          head: from + before.length + text.length,
        },
      });
    };
    const linePrefix = (prefix: string) => {
      const doc = view.state.doc;
      const startLine = doc.lineAt(from).number;
      const endLine = doc.lineAt(to).number;
      const changes = [];
      for (let n = startLine; n <= endLine; n++) {
        const line = doc.line(n);
        const stripped = line.text.replace(
          /^(#{1,6}\s+|>\s?|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/,
          "",
        );
        changes.push({ from: line.from, to: line.to, insert: prefix + stripped });
      }
      view.dispatch({ changes });
    };
    const insertBlock = (snippet: string) => {
      const needsNl = from > 0 && view.state.sliceDoc(from - 1, from) !== "\n";
      const text = `${needsNl ? "\n\n" : ""}${snippet}\n`;
      view.dispatch({
        changes: { from, to, insert: text },
        selection: { anchor: from + text.length },
      });
    };

    switch (action) {
      case "bold": wrap("**", "**", "加粗文字"); break;
      case "italic": wrap("*", "*", "斜体文字"); break;
      case "strike": wrap("~~", "~~", "删除线"); break;
      case "code": wrap("`", "`", "代码"); break;
      case "link": wrap("[", `](${payload ?? "https://"})`, "链接文字"); break;
      case "h1": linePrefix("# "); break;
      case "h2": linePrefix("## "); break;
      case "h3": linePrefix("### "); break;
      case "text": linePrefix(""); break;
      case "quote": linePrefix("> "); break;
      case "bullet": linePrefix("- "); break;
      case "ordered": linePrefix("1. "); break;
      case "task": linePrefix("- [ ] "); break;
      case "table":
        insertBlock("| 列 1 | 列 2 | 列 3 |\n|---|---|---|\n|  |  |  |\n|  |  |  |");
        break;
      case "codeblock": insertBlock("```\n代码\n```"); break;
      case "hr": insertBlock("---"); break;
      case "image": insertBlock(`![图片](${payload ?? ""})`); break;
    }
    view.focus();
  }
}
