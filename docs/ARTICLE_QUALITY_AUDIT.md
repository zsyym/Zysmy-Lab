# Zysmy’s Lab 文章质量审查与知识库重构报告

> 审查日期：2026-11-30
>
> 适用分支：`codex/site-shell`
>
> 审查范围：原站点 `src/content/posts/`（21 篇）与候选源目录 `/Users/macbookair/Desktop/md`（38 份文件：37 份 `.md` + 1 份 `.pdf`）

---

## 一、审查口径与字数统计规则

### 1. 正文有效字数统计规则（严格状态机解析）
- **剔除项**：YAML Frontmatter、全部围栏代码块（`` ``` `` 与 `~~~`）、HTML 注释与标签、`[TOC]` / `@[toc]`、Markdown 图片标记、裸 URL、纯 URL 链接文本、Markdown 表格分隔线及格式符号（`#`、`*`、`>`、`-`、`` ` `` 等）。
- **计入项**：有效中文汉字（`[\u3400-\u9fff]`）按单字计 + 英文单词（`[A-Za-z]+(?:['’-][A-Za-z]+)*`）按词计。
- **质量红线**：公开站点不保留有效字数 `< 500` 的文章；不通过注水凑字数；技术准确性优先于篇幅；所有下线文章均归档至 `archive/articles/`，永不彻底删除。

### 2. 百分制质量评分标准
- **技术准确性（30 分）**：概念、OC/Swift 语法、底层原理、API 现代性与结论严谨性。
- **技术深度（25 分）**：是否涉及 Runtime / 内存 / 源码 / 机制拆解而非仅罗列用法。
- **内容完整性（20 分）**：逻辑闭环、无烂尾或空章节。
- **实践价值（15 分）**：真实工程痛点、避坑经验与可复用代码范例。
- **阅读体验（10 分）**：标题层级、代码块规范、无坏图/BOM/AI 对话残留。

---

## 二、审查前后整体对比

| 指标 | 重构前 | 重构后 |
| --- | --- | --- |
| 公开文章总数 | 21 篇 | **20 篇** |
| 正文 `< 500` 字文章数 | 6 篇（最低 5 字） | **0 篇**（最低 638 有效字，最高 2,836 有效字） |
| 分类体系 | 全部 21 篇堆在单一 `iOS 底层` 分类 | **5 个一级分类**（每类 2–8 篇，零空分类） |
| 文章系列（`series`） | 仅 1 个（面向对象上下） | **4 个系统化专题系列** |
| 精选文章（`featured`） | 0 篇 | **4 篇**（Block、KVO、内存管理(一)、多线程与 GCD） |
| 失效本地图片（`/Users/...`） | 27 处 | **0 处** |
| CSDN 防盗链坏图 | 1 处（及多处外链依赖） | **0 处** |
| AI 对话回复残留 / UTF-8 BOM / 裸 `[TOC]` | 多处 | **0 处** |
| 归档备份文章 | 0 篇 | **8 篇下线归档 + 1 篇合并前旧稿备份**（存放在 `archive/articles/`） |

---

## 三、归档移除清单（`archive/articles/`）

所有下线文章均原样保留在仓库 `archive/articles/` 目录中，便于随时查阅或日后重写：

| 归档文件 | 原公开路径 | 审查前字数 / 评分 | 归档原因 |
| --- | --- | --- | --- |
| `archive/articles/【iOS】UIViewController生命周期.md` | `/blog/【iOS】UIViewController生命周期/` | 5 字 / 2 分 | 仅有标题行的空白文；生命周期内容已完整收录于《UIKit 核心视图、控制器生命周期与常用控件指南》 |
| `archive/articles/【OC】手动内存管理.md` | `/blog/【OC】手动内存管理/` | 144 字 / 35 分 | `< 500` 字零代码提纲且命名规则表述有误；被新导入《iOS 内存管理（一）》完全取代，`experiment: ownership` 互动组件与 `/lab/` 链接已平滑迁移至新文 |
| `archive/articles/【iOS】ZARA仿写.md` | `/blog/【iOS】ZARA仿写/` | 321 字 / 47 分 | `< 500` 字碎片记录，文字极少且依赖 CSDN 外链 |
| `archive/articles/【iOS】视图中界面切换.md` | `/blog/【iOS】视图中界面切换/` | 403 字 / 51 分 | `< 500` 字，且正文 100% 逐字重复于《UI学习》 |
| `archive/articles/【iOS】Masonry学习.md` | `/blog/【iOS】Masonry学习/` | 455 字 / 56 分 | `< 500` 字，大段全注释代码且 `edges.offset(10)` 存在等价误导 |
| `archive/articles/【OC】多界面传值.md` | `/blog/【OC】多界面传值/` | 537 字 / 53 分 | 代码围栏破损导致排版错乱、3 张本地 GIF 失效、KVO 节未完、与 UIKit 笔记重复 |
| `archive/articles/【iOS】3G-Share仿写总结.md` | `/blog/【iOS】3G-Share仿写总结/` | 588 字 / 56 分 | 8 张本地截图全失效、正文偏流水账；按站主决策仅保留 Spotify 工程实践，同步解除 `projects.ts` 绑定 |
| `archive/articles/【iOS】天气预报仿写总结.md` | `/blog/【iOS】天气预报仿写总结/` | 642 字 / 60 分 | 3 张本地 GIF 失效、Block 捕获细节待修；按站主决策仅保留 Spotify 工程实践，同步解除 `projects.ts` 绑定 |
| `archive/articles/【OC】的消息发送机制.legacy.md` | `/blog/【OC】的消息发送机制/` | 317 字 / 48 分 | 合并前旧稿留档；原 URL 位置已原地升级为完整《Objective-C Runtime 消息发送与转发机制》 |

---

## 四、候选源目录未导入文件及原因

- **正文重复（20 篇）**：与原有 `src/content/posts/` 正文一致（其中 `【iOS】谓词与正则表达式.md` 仅差 BOM 与末尾空行），已在原站基础上直接审查优化。
- **版权/原创性不合规（1 篇）**：
  - `【iOS】Swift学习.md`（66 分）：主体为 Apple 官方 *The Swift Programming Language — A Swift Tour* 中文译文逐段搬运，不予导入。
- **被更高分版本替代（1 篇）**：
  - `【iOS】KVO学习.md`（65 分）：与 93 分《KVO 底层原理》高度重复且含“KVC 也用 isa-swizzling”等错误；仅提炼其“KVO vs Notification vs Delegate”对比融入《KVO 底层原理》。
- **未写完半成品（2 篇）**：
  - `【OC】app启动流程.md`（66 分）：写到 Mach-O 内存映射即中断，缺 dyld 链接、ObjC 初始化与优化。
  - `【OC】Mach-O.md`（64 分）：写到 `2.2 Mach-O的结构` 空标题即中断。
- **低质/短篇/空白/非文章（6 份）**：
  - `【iOS】简单的四则运算.md`（49 分，未写完且小数解析与栈方法存在多处 Bug）、`【iOS】KVC学习.md`（231 字）、`AI学习笔记.md`（5 字）、`【OC】响应者链.md`（4 字）、`Untitled.md`（0 字）、`9月6日 iOS25级周报-於满.pdf`（个人周报）。

---

## 五、重构后全部 20 篇公开文章总表

| # | 文件路径 | 标题 | 分类 | 系列 | 来源动作 | 严格有效字数（不含代码） | 代码块 | 精选 |
|---|---|---|---|---|---|---:|---:|:---:|
| 1 | `src/content/posts/【OC】Block.md` | Block 底层原理与内存管理 | iOS 底层原理 | — | 新增导入（Mermaid 转 ASCII，修 refcount 标志位） | 1,548 | 43 | ★ |
| 2 | `src/content/posts/【OC】KVO底层原理.md` | KVO 底层原理与实践 | iOS 底层原理 | Objective-C Runtime (#3) | 新增导入（Mermaid 转 ASCII，融入三者通信对比） | 2,111 | 17 | ★ |
| 3 | `src/content/posts/【iOS】内存管理(一).md` | iOS 内存管理（一）：内存分区、ISA 与引用计数源码 | iOS 底层原理 | iOS 内存管理 (#1) | 新增导入（修 5 处细节错，承接 `experiment: ownership`） | 2,239 | 14 | ★ |
| 4 | `src/content/posts/【iOS】多线程与GCD.md` | iOS 多线程与 GCD 深度解析 | 并发与网络 | — | 保留优化（修 3 处技术错，替换 11 处失效本地图） | 2,836 | 13 | ★ |
| 5 | `src/content/posts/【iOS】内存管理-Autoreleasepool.md` | iOS 内存管理（二）：AutoreleasePool 底层原理 | iOS 底层原理 | iOS 内存管理 (#2) | 新增导入（修 `__autoreleasing` / `kCFRunLoopExit` 笔误） | 1,385 | 10 | — |
| 6 | `src/content/posts/【iOS】Runloop.md` | iOS RunLoop 底层原理与常驻线程实践 | iOS 底层原理 | — | 新增导入（修 Source1 笔误，补常驻线程安全退出） | 1,260 | 7 | — |
| 7 | `src/content/posts/【iOS】Spotify项目知识点.md` | Spotify 仿写项目：UI 交互与面向协议架构实践 | 架构与工程实践 | — | 新增导入（清空章节/本地图，绑定作品页 `Spotify`） | 1,745 | 25 | — |
| 8 | `src/content/posts/【OC】NSString类簇.md` | NSString 类簇与 Tagged Pointer 解析 | iOS 底层原理 | — | 补充完善（替换 CSDN 坏图，统一 8/6/5-bit 编码） | 1,213 | 2 | — |
| 9 | `src/content/posts/【OC】的消息发送机制.md` | Objective-C Runtime 消息发送与转发机制 | iOS 底层原理 | Objective-C Runtime (#2) | 合并升级（原 317 字 + `Runtime.md` + 转发三阶段） | 1,171 | 10 | — |
| 10 | `src/content/posts/【OC】类，父类，元类底层及易错点.md` | Objective-C 类、父类与元类底层原理 | iOS 底层原理 | Objective-C Runtime (#1) | 补充完善（修 `superclass`/`isKindOfClass:` 推导，补 ObjC 2.0） | 805 | 8 | — |
| 11 | `src/content/posts/【iOS】AFNetworking.md` | AFNetworking 核心架构与实战封装 | 并发与网络 | iOS 网络编程 (#2) | 新增导入（补单例防 `NSURLSession` 泄漏与 SSL Pinning） | 849 | 10 | — |
| 12 | `src/content/posts/【iOS】网络请求.md` | NSURLSession 网络请求与 JSON 解析 | 并发与网络 | iOS 网络编程 (#1) | 保留优化（补 Delegate 防泄漏与 HTTP 状态码校验） | 818 | 9 | — |
| 13 | `src/content/posts/【OC】面向对象(上).md` | Objective-C 面向对象（上）：类、封装、初始化与继承 | Objective-C 核心 | Objective-C 核心基础 (#1) | 补充完善（修指定初始化器链，去教材章节号） | 795 | 9 | — |
| 14 | `src/content/posts/【OC】面向对象(下).md` | Objective-C 面向对象（下）：包装类、判等契约、Category 与 Extension | Objective-C 核心 | Objective-C 核心基础 (#2) | 补充完善（补 `isEqual:` + `hash` 契约，修 `nil` 判空误区） | 1,042 | 7 | — |
| 15 | `src/content/posts/【OC】Foundation框架详解.md` | Objective-C Foundation 核心类与集合体系 | Objective-C 核心 | Objective-C 核心基础 (#3) | 去重重构（移除重复 7.3 节与 AI 残留，修 `NSSet` 判重反写） | 855 | 8 | — |
| 16 | `src/content/posts/【OC】深拷贝与浅拷贝以及与属性内存语义详解.md` | 深拷贝、浅拷贝与属性内存语义详解 | Objective-C 核心 | iOS 内存管理 (#3) | 去重完善（修 `copyWithZone:` Bug，升级 `NSSecureCoding`） | 949 | 6 | — |
| 17 | `src/content/posts/【iOS】谓词与正则表达式.md` | iOS 谓词（NSPredicate）与正则表达式实践 | Objective-C 核心 | — | 补充完善（补懒惰模式 `<.+?>` 与 `NSRegularExpression` 选型） | 851 | 7 | — |
| 18 | `src/content/posts/【iOS】UI学习.md` | UIKit 核心视图、控制器生命周期与常用控件指南 | UIKit 与界面开发 | — | 去重重构（修 `alpha` 透明度反写与 AI 残留） | 1,258 | 7 | — |
| 19 | `src/content/posts/【iOS】UITableView.md` | UITableView 核心机制与 Cell 复用避坑 | UIKit 与界面开发 | — | 补充完善（修 DataSource/Delegate 错位，补 `prepareForReuse`） | 638 | 7 | — |
| 20 | `src/content/posts/【iOS】MVC架构.md` | iOS MVC 架构解析与演进思考 | 架构与工程实践 | — | 补充完善（补 Cocoa MVC 通信模型与真实代码瘦身实践） | 1,045 | 2 | — |

---

## 六、分类、标签与系列结构

### 1. 五大一级分类（零空分类）
- **`iOS 底层原理`**：8 篇
- **`Objective-C 核心`**：5 篇
- **`并发与网络`**：3 篇
- **`UIKit 与界面开发`**：2 篇
- **`架构与工程实践`**：2 篇

### 2. 四大专题系列
- **`Objective-C Runtime`**：类/父类/元类 → 消息发送与转发 → KVO 底层原理
- **`iOS 内存管理`**：内存分区/ISA/引用计数源码 → AutoreleasePool → 深拷贝/浅拷贝与属性语义
- **`Objective-C 核心基础`**：面向对象（上）→ 面向对象（下）→ Foundation 核心类与集合体系
- **`iOS 网络编程`**：NSURLSession 原生请求 → AFNetworking 架构与封装

### 3. 站点联动与路由兼容性
- `src/data/projects.ts`、`src/pages/apps.astro`、`src/pages/index.astro`：`Spotify` 已绑定至《Spotify 仿写项目：UI 交互与面向协议架构实践》，已归档的 `3G-Share` 与 `Weather` 解除旧文章死链并诚实标注“早期练习归档”。
- `src/pages/lab/index.astro`：引用计数嵌入式示例跳转已更新至《iOS 内存管理（一）》。
- `Footer.astro` 与 `resources.astro`：依赖的 `Runtime`、`内存管理`、`多线程` 标签全部保持有文可查。
- `ISSUE-001`、`ISSUE-002`、`ISSUE-003` 以及 Phase 4 Deferred / Phase 5 Archived 状态均未越界修改。
