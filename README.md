# LightMD（轻阅）

打开即读、改完即存的轻量 Markdown 阅读与编辑器。Windows 10/11 x64，完全离线，苹果风 UI。

## 下载

正式版见 [LightMD 1.0.0](https://github.com/erosfx/lightmd/releases/tag/1.0.0)；以下为滚动更新的最新构建：

- **安装包（推荐）**：[LightMD-setup.exe](https://github.com/erosfx/lightmd/releases/download/latest/LightMD-setup.exe)
  NSIS 安装，当前用户安装，注册 `.md` / `.markdown` 文件关联（双击直接打开）。
- **免安装便携版**：[LightMD-portable.exe](https://github.com/erosfx/lightmd/releases/download/latest/LightMD-portable.exe)

推送 `main` 分支后 GitHub Actions 自动云端构建并更新 Latest build；`v*` 标签发布版本版。

> 未签名程序首次运行可能触发 SmartScreen，点「更多信息 → 仍要运行」即可。
> 系统需 WebView2 运行时（Win11 自带；老版 Win10 安装器会自动补齐）。

## 功能

**P0**
- 打开 `.md/.markdown/.txt`：文件对话框、拖拽入窗、双击文件关联、最近文件列表
- GFM 渲染：标题 / 列表 / 表格 / 代码高亮 / 引用 / 任务列表 / 本地图片（含中文路径）/ 链接
- **所见即所得编辑**（Milkdown，类 Typora 即时渲染），常驻格式工具栏点按排版（标题/加粗/列表/表格/图片等，所见即所得与源码模式通用），源码模式无损兜底
- **设置面板**（右上角齿轮）：一键打开 Windows 默认应用设置设为 .md 默认打开方式，主题/默认模式/字号/自动保存/大纲可调
- 三种模式：所见即所得 / 源码 / 纯预览
- 保存 / 另存为、未保存标记、关闭前脏检查
- 明暗双主题（跟随系统 / 浅色 / 深色），中文界面
- 单实例：二次打开文件并入现有窗口

**P1**
- 大纲导航侧栏，点击跳转，随编辑更新
- 导出 HTML（内联样式单文件，本地图片保留相对路径）/ PDF（系统打印通道，选 Microsoft Print to PDF）
- 自动保存（可关）+ 草稿兜底恢复；外部修改监听并提示重载
- `.md` 文件关联（安装版）

**保真策略**：未被编辑的文件绝不重写；所见即所得未改动时保存写回原文；源码模式完全无损。
UTF-8 / GBK 自动识别，保存按原编码与 BOM 写回。

**明确不做**：插件系统、云同步、多标签协作、在线图床、mermaid（守轻量底线）。

## 快捷键

| 功能 | 快捷键 |
|---|---|
| 打开文件 | Ctrl+O |
| 保存 / 另存为 | Ctrl+S / Ctrl+Shift+S |
| 新建 | Ctrl+N |
| 查找替换 | Ctrl+F（源码模式用 CodeMirror 面板） |
| 所见即所得 / 源码 / 预览 | Ctrl+1 / 2 / 3 |
| 大纲侧栏 | Ctrl+\ |
| 关闭查找栏 / 菜单 | Esc |

## 技术栈

- 原生层：Rust + Tauri 2（复用系统 WebView2）；插件 dialog / opener / single-instance；notify 监听外部修改
- 前端：Vite + 原生 TypeScript；Milkdown Crepe（按需装配特性，不带 LaTeX/AI）+ CodeMirror 6 源码模式
- 预览 / 导出：markdown-it + highlight.js（常用语言）+ DOMPurify 消毒，严格 CSP，全程零网络请求
- 打包：GitHub Actions（windows-latest）云端构建 NSIS 安装包 + 便携版，本地无需 Rust

## 本地开发

```bash
npm install
npm run dev        # 网页版预览（浏览器即可用，文件走下载保存）
npm test           # GFM 渲染冒烟测试
npm run build      # 前端构建（tsc + vite）
```

桌面版（需 Rust 工具链）：

```bash
python scripts/generate_icon.py   # 生成图标源图（需 Pillow）
npx tauri icon app-icon.png       # 生成各尺寸图标到 src-tauri/icons/
npm run tauri dev
npm run tauri build               # NSIS 安装包 + 便携 exe
```

## 目录结构

```
src/
  main.ts               # 主逻辑：文件、模式、大纲、查找、自动保存、外部修改
  styles.css            # 苹果风设计令牌与排版
  features/
    editor.ts           # Milkdown 所见即所得 + CodeMirror 源码
    reader.ts           # markdown-it 渲染、大纲解析、字数
    workspace.ts        # 最近文件 / 主题 / 草稿 / 自动保存偏好
    export.ts           # HTML 单文件导出
    platform.ts         # Tauri 原生能力 / 浏览器兜底
src-tauri/
  src/main.rs           # 文件读写（UTF-8/GBK）、单实例、文件监听
  tauri.conf.json       # 窗口、NSIS、.md 文件关联、CSP
tests/samples/gfm.md    # GFM 保真回归样例
docs/开发计划书.md       # v1.1 决策版计划书
```

## 已知限制

- PDF 导出走系统打印对话框，不是静默直出文件
- 所见即所得中粘贴/上传的图片以 data URL 内嵌进文档；本地相对路径图片正常显示
- 导出 HTML 时本地图片保留相对路径，需与图片目录一起分发
