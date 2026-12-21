// 导出：HTML 内联样式单文件；PDF 走系统打印（WebView2 → Microsoft Print to PDF）
import { renderMarkdown } from "./reader";

const EXPORT_CSS = `
body{font-family:-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;color:#1d1d1f;
max-width:820px;margin:40px auto;padding:0 24px;line-height:1.7;font-size:16px}
h1{font-size:2em}h2{font-size:1.5em;border-bottom:1px solid #e5e5ea;padding-bottom:.3em}
h3{font-size:1.25em}a{color:#007aff;text-decoration:none}a:hover{text-decoration:underline}
img{max-width:100%;border-radius:12px}blockquote{margin:1em 0;padding:4px 18px;color:#6e6e73;border-left:3px solid #007aff}
code{font-family:Consolas,monospace;font-size:.88em;background:#f5f5f7;border-radius:6px;padding:2px 6px}
pre{background:#f5f5f7;border-radius:12px;padding:16px 18px;overflow-x:auto;line-height:1.55}
pre code{background:none;padding:0;font-size:13.5px}
table{border-collapse:collapse}th,td{border:1px solid #e5e5ea;padding:8px 14px}th{background:#f5f5f7}
hr{border:0;border-top:1px solid #e5e5ea;margin:2em 0}
.hljs-keyword,.hljs-selector-tag{color:#d73a49}.hljs-string,.hljs-attr{color:#032f62}
.hljs-number,.hljs-literal{color:#005cc5}.hljs-comment{color:#6a737d;font-style:italic}
.hljs-title,.hljs-name{color:#6f42c1}
@media print{body{margin:0;max-width:none}}
`;

export function buildStandaloneHtml(
  markdown: string,
  title: string,
  docPath: string | null,
): string {
  const body = renderMarkdown(markdown, docPath);
  const safeTitle = title.replace(/[<>&"]/g, "");
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${safeTitle}</title>
<style>${EXPORT_CSS}</style>
</head>
<body>
${body}
</body>
</html>
`;
}

export function downloadText(filename: string, text: string, mime = "text/plain"): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
