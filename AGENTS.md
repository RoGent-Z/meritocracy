# AGENTS.md

## 开始工作

项目位于长期工作区时，先读[工作区规则](../AGENTS.md)，按[控制台的任务阅读顺序](../00_Workspace_Console.md#任务开始时的阅读顺序)查阅适用手册。
每次接手项目都要读[项目 README](README.md)，确认当前入口和验收方式，再按本项目规则操作。

## 项目定位与约束

- `meritocracy`（`RoGent-Z/meritocracy`）将 **优绩主义**（`public/`）与 **题库工坊**（`public/studio/`）合并为单一仓库、同一部署源与共享 `bank-store.js`。
- **同源数据兼容红线**：必须保留原有 `localStorage` 键名（`exam-quiz:maogai:v1`、`exam-quiz:english:v1`、`exam-quiz:profile:v1`、`exam-quiz:theme:v1`、`exam-quiz:hidden-builtins:v1`、`exam-quiz:<key>:v1`）与共享 IndexedDB 契约（`youji-shared-banks` / `banks` v1），确保与 `rogent-z.github.io` 既有学习数据无缝互通。
- **BYOK 安全红线**：题库工坊绝不允许内置任何开发者 API Key；记住 Key 复选框默认不勾选。
- 界面严守极简扁平纸感规则：零阴影、零渐变、零毛玻璃、零 `999px` 胶囊圆角、零装饰 emoji、零多余说明文案。
- 互跳链接保持相对路径（`./studio/` 与 `../`），共用 `public/shared/bank-store.js` 单一真源。
- 每次发版同步更新 `package.json` 版本号与 `public/index.html`、`public/studio/index.html` 中全部 `?v=` 查询参数，并运行 `npm test`。

## 双仓发版约定（先行测试版 → 正式整合版）

- **先行测试版（旧仓库）**：`preview/exam-quiz-hub`（`RoGent-Z/exam-quiz-hub`）与 `preview/youji-bank-studio`（`RoGent-Z/youji-bank-studio`）作为独立嵌套 Git 仓库收纳在 `preview/` 下（已在 `.gitignore` 中忽略，互不干扰），用于先行迭代与测试。
- **正式整合版（本仓库）**：`Project_09_meritocracy`（`RoGent-Z/meritocracy`）每当先行测试版完成一个 **`0.n.0`** 大版本后，按同步次数顺延发布一个 **`0.1.x`** 小版本（例如旧仓下一个 `0.7.0` 对应本仓 `0.1.1`，再下次对应 `0.1.2`；保持相对路径 `./studio/` / `../`、单一真源 `public/shared/bank-store.js`、原有存储键与 `?v=` 对齐，并跑通全部 33+ 测试）。
