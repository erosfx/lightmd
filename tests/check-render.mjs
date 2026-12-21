// GFM 渲染冒烟测试：node tests/check-render.mjs（npm test）
import { readFileSync } from "node:fs";
import MarkdownIt from "markdown-it";
import taskLists from "markdown-it-task-lists";

const md = new MarkdownIt({ html: true, linkify: true }).use(taskLists, {
  enabled: true,
  label: true,
});

const sample = readFileSync(new URL("./samples/gfm.md", import.meta.url), "utf-8");
const html = md.render(sample);

const checks = [
  ["标题", html.includes("<h1>")],
  ["加粗", html.includes("<strong>")],
  ["删除线", html.includes("<s>")],
  ["任务列表复选框", html.includes('type="checkbox"')],
  ["表格", html.includes("<table>")],
  ["代码块语言类", html.includes("language-rust")],
  ["引用", html.includes("<blockquote>")],
  ["分割线", html.includes("<hr>")],
  ["本地图片相对路径保留", html.includes("<img")],
];

let failed = 0;
for (const [name, ok] of checks) {
  console.log(`${ok ? "✓" : "✗"} ${name}`);
  if (!ok) failed++;
}
if (failed > 0) {
  console.error(`\n${failed} 项渲染检查失败`);
  process.exit(1);
}
console.log("\n全部渲染检查通过");
