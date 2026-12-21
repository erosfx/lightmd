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
import { resolveAssetUrl } from "./platform";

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
}
