# Zysmy’s Lab Design System

> Visual Redesign — Reference-driven UI/UX Refactoring 视觉规范。
>
> 以深石板夜景与暖纸编辑室为双主题基底，结合冷灰蓝强调色、等宽眉标与 8 列非对称 Bento 布局，构建克制、有个人温度的开发者数字花园。

---

## 1. 色彩系统（`src/styles/tokens.css`）

所有页面与组件统一消费语义 CSS 变量，主题由 `html[data-theme="dark" | "light"]` 与 `.dark` 类同步驱动，支持 `system` / `light` / `dark` 三态持久切换。

| Semantic Token | Dark（深石板夜景） | Light（暖纸编辑室） | 用途 |
| --- | --- | --- | --- |
| `--canvas` | `#0c1014` | `#f5f6f4` | 站点主画布 |
| `--canvas-elevated` | `#11171e` | `#eceee9` | 区块过渡底色 |
| `--surface` | `#141a21` | `#ffffff` | 主要卡片与容器表面 |
| `--surface-raised` | `#19222c` | `#f7f9fb` | 次级抬升卡片与面板 |
| `--surface-muted` | `#1e2732` | `#edf0f3` | 输入框、代码衬底、微胶囊 |
| `--text` | `#f2f0ea` | `#161c22` | 标题与主正文（温润米白 / 深墨） |
| `--text-secondary` | `#c6d0da` | `#3b4652` | 长文正文与副文案 |
| `--text-muted` | `#8d9ba8` | `#63707d` | 日期、眉标、辅助元信息 |
| `--border` | `rgba(232, 238, 243, 0.08)` | `rgba(18, 28, 38, 0.09)` | 卡片与列表极细描边 |
| `--border-strong` | `rgba(232, 238, 243, 0.16)` | `rgba(18, 28, 38, 0.17)` | 交互态与悬浮胶囊描边 |
| `--control-border` | `rgba(232, 238, 243, 0.22)` | `rgba(18, 28, 38, 0.24)` | 按钮、输入框可辨识边界 |
| `--accent` | `#8fb8d0` | `#285b7a` | 链接、选中高亮、重点标注 |
| `--accent-strong` | `#b3d3e6` | `#1d4660` | Hover 强化色 |
| `--accent-soft` | `rgba(143, 184, 208, 0.14)` | `rgba(40, 91, 122, 0.10)` | 选中底色与微弱提示面 |
| `--action` | `#94bdd4` | `#1b2836` | 主操作按钮底色 |
| `--on-action` | `#0b1219` | `#f8fafc` | 主操作按钮文字 |
| `--status-live` | `#4ade80` | `#16a34a` | 在线/计数状态微光点 |
| `--success` | `#6ee7b7` | `#157347` | 成功状态 |
| `--warning` | `#fbbf24` | `#9a5b08` | 筹备中 / 提示状态 |
| `--danger` | `#fda4af` | `#b42332` | 异常 / 错误状态 |
| `--focus` | `#9fc5dc` | `#285b7a` | `2px` 键盘焦点外轮廓 |
| `--footer-bg` | `#13202c` | `#eaeef2` | 页脚有机波浪底面 |

> 对比度约束：正文文本 ≥ 4.5:1，大号标题与交互边界 ≥ 3:1；状态表达始终配文字或图形，不单靠颜色传递信息。

---

## 2. 排版标尺

- **无衬线 UI / 正文字体**：`"Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", sans-serif`
- **等宽代码 / 眉标 / 数字字体**：`"JetBrains Mono", "SF Mono", ui-monospace, Menlo, Consolas, monospace`

| 层级 | 字号 / 行高 | 字重 / 字距 | 用途 |
| --- | --- | --- | --- |
| 首页展示标题 | `clamp(32px, 4.6vw, 56px)` / `1.04` | `720` / `-0.04em` | 首页开篇主标题 |
| 子页标题 | `clamp(28px, 3.6vw, 44px)` / `1.14` | `700` / `-0.035em` | 列表、详情、实验室页头 |
| 区块标题 | `clamp(19px, 2vw, 24px)` / `1.25` | `650` / `-0.02em` | Bento 卡片主标题 / 年份标题 |
| 卡片内标题 | `16–18px` / `1.35` | `600` / `-0.01em` | App 标题、实验卡片标题 |
| UI 正文 | `15px` / `1.65` | `400` | 界面说明、摘要 |
| 长文正文 | `clamp(16.5px, 1.4vw, 17.5px)` / `1.85` | `400` | 文章正文（最大阅读宽度 `720px`） |
| 眉标 / 等宽元信息 | `12–13px` / `1.45` | `500` / `+0.06em–0.14em` | 分类眉标、日期、计数、索引 |
| 代码 | `13.5–14px` / `1.65` | `400` | 代码块与行内代码 |

---

## 3. 间距、圆角与阴影

- **核心宽度**：全站主内容最大宽度 `--page-width: 1100px`（`68.75rem`），页边距 `--gutter: clamp(16px, 3vw, 32px)`。
- **间距阶梯**：`4 / 8 / 12 / 16 / 20 / 24 / 32 / 48 / 64px`；首页 Bento 网格间隙统一 `16px`。
- **圆角**：
  - `--radius-xs: 6px`（行内代码、小徽标）
  - `--radius-control: 10px`（按钮、输入框、导航项）
  - `--radius-media: 12px`（App 图标、照片卡片、代码块）
  - `--radius-card: 16px`（Bento 卡片、胶囊导航、浮层面板）
  - `--radius-pill: 999px`（状态点、极简标签）
- **阴影**：以 `1px` 极细边框建立主要层次，阴影克制使用（`--shadow-card`、`--shadow-raised`、`--shadow-overlay`）。

---

## 4. 动效与交互原则

- **时长与曲线**：
  - 控件反馈：`140ms cubic-bezier(0.2, 0.7, 0.2, 1)`
  - 卡片与图标：`200ms cubic-bezier(0.2, 0.7, 0.2, 1)`
  - 导航栏胶囊变形 / 浮层：`280ms cubic-bezier(0.16, 1, 0.3, 1)`
- 仅对 `transform`、`opacity`、边框色及少量布局属性施加克制过渡；避免持续循环动画、鼠标光球与背景粒子。
- 严格遵循 `@media (prefers-reduced-motion: reduce)`，减弱动效时取消位移与补间，保留即时状态反馈。

---

## 5. 响应式断点

| 视口 | 首页 Bento | 导航栏 | 子页布局 |
| --- | --- | --- | --- |
| `< 768px`（390 / 430px） | 1 列按重要度堆叠，gap `14px` | 56px 顶栏 + 2 列悬浮下拉菜单 | 单列，代码块/表格局部横向滚动 |
| `768–1023px`（768px） | 2 列平衡排布，焦点模块通栏 | 56px 顶栏 + 2 列悬浮下拉菜单 | 单列为主，目录可折叠 |
| `≥ 1024px`（1024 / 1280 / 1440px） | **8 列非对称 Bento**（`1100px` 居中） | 56px 顶栏，滚动自动收敛为悬浮胶囊 | 文章列表/详情启用双栏（正文 + 粘性右侧栏） |
