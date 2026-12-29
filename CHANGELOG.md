# 版本记录

## v0.1.0 — 2026-12-29

- 整合初始版：完整克隆 **优绩主义**（`exam-quiz-hub v0.6.6`）与 **优绩主义 · 题库工坊**（`youji-bank-studio v0.1.10`）至单一仓库 `RoGent-Z/meritocracy`。
- 部署在同源路径：`https://rogent-z.github.io/meritocracy/` 与 `https://rogent-z.github.io/meritocracy/studio/`，全量保留原有 `localStorage` 与 `IndexedDB`（`youji-shared-banks`）契约，旧浏览器数据零迁移自动继承。
- 互跳改为相对路径（`./studio/` 与 `../`），题库工坊改为直接引用 `../shared/bank-store.js` 单一真源，移除重复 `schema.js`。
