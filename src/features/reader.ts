// 只读预览渲染 + 大纲解析（markdown-it + highlight.js 常用语言 + DOMPurify）
import MarkdownIt from "markdown-it";
import taskLists from "markdown-it-task-lists";
import DOMPurify from "dompurify";
import hljs from "highlight.js/lib/core";
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import python from "highlight.js/lib/languages/python";
import rust from "highlight.js/lib/languages/rust";
import bash from "highlight.js/lib/languages/bash";
import json from "highlight.js/lib/languages/json";
import xml from "highlight.js/lib/languages/xml";
import css from "highlight.js/lib/languages/css";
import java from "highlight.js/lib/languages/java";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import go from "highlight.js/lib/languages/go";
import sql from "highlight.js/lib/languages/sql";
import yaml from "highlight.js/lib/languages/yaml";
import markdownLang from "highlight.js/lib/languages/markdown";
import { resolveAssetUrl } from "./platform";

for (const [name, lang] of Object.entries({
  javascript, typescript, python, rust, bash, json, xml, css,
  java, c, cpp, csharp, go, sql, yaml, markdown: markdownLang,
})) {
  hljs.registerLanguage(name, lang);
}
hljs.registerAliases(["js", "jsx"], { languageName: "javascript" });
hljs.registerAliases(["ts", "tsx"], { languageName: "typescript" });
hljs.registerAliases(["sh", "shell", "zsh"], { languageName: "bash" });
hljs.registerAliases(["html", "vue"], { languageName: "xml" });
hljs.registerAliases(["yml"], { languageName: "yaml" });
hljs.registerAliases(["md"], { languageName: "markdown" });
hljs.registerAliases(["cs"], { languageName: "csharp" });

const md: MarkdownIt = new MarkdownIt({
  html: true, // 渲染后统一 DOMPurify 消毒
  linkify: true,
  typographer: false,
  highlight(code, lang) {
    if (lang && hljs.getLanguage(lang)) {
      try {
        return hljs.highlight(code, { language: lang }).value;
      } catch {
        /* 落到转义 */
      }
    }
    return md.utils.escapeHtml(code);
  },
}).use(taskLists, { enabled: true, label: true });

export function renderMarkdown(source: string, docPath: string | null): string {
  const raw = md.render(source);
  const clean = DOMPurify.sanitize(raw, {
    ADD_ATTR: ["target"],
  });
  // 本地图片相对路径 → asset 协议 URL（中文路径由 convertFileSrc 编码）
  const tpl = document.createElement("template");
  tpl.innerHTML = clean;
  tpl.content.querySelectorAll("img").forEach((img) => {
    const src = img.getAttribute("src");
    if (src) img.setAttribute("src", resolveAssetUrl(src, docPath));
  });
  return tpl.innerHTML;
}

export interface Heading {
  level: number;
  text: string;
  line: number; // 0-based 行号，源码模式跳转用
  index: number; // 第几个标题，预览/WYSIWYG 跳转用
}

/**
 * 规范化无空格标题：「#背景」→「# 背景」。
 * 中文写作常省略 # 后的空格，CommonMark 不识别为标题；打开时在内存中补空格，
 * 语义不变，下次保存写回标准写法。代码围栏内不动。
 */
export function normalizeHeadings(source: string): string {
  const lines = source.split("\n");
  let inFence = false;
  return lines
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
      if (inFence) return line;
      return line.replace(/^(#{1,6})(?=[^ #\s])/, "$1 ");
    })
    .join("\n");
}

export function parseOutline(source: string): Heading[] {
  const headings: Heading[] = [];
  const lines = source.split("\n");
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (inFence) continue;
    const m = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (m) {
      headings.push({
        level: m[1].length,
        text: m[2].replace(/[*_`[\]()]/g, ""),
        line: i,
        index: headings.length,
      });
    }
  }
  return headings;
}

export function countWords(source: string): { words: number; chars: number; lines: number } {
  const cjk = (source.match(/[一-鿿぀-ヿ가-힯]/g) ?? []).length;
  const latin = (source.replace(/[一-鿿぀-ヿ가-힯]/g, " ").match(/[A-Za-z0-9]+/g) ?? []).length;
  return {
    words: cjk + latin,
    chars: source.length,
    lines: source === "" ? 0 : source.split("\n").length,
  };
}
