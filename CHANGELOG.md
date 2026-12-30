# 版本记录

## v0.1.1 — 2026-12-30

- 同步先行测试版 `exam-quiz-hub v0.7.0`：刷题与错题重练支持单选、多选选项每轮随机排布（毛概含五选项 `E`、基础学术英语与自定义课程全覆盖），界面连续标 `A–E`、判题与记录保留原键、反馈与键盘精确映射显示顺序；判断题与含“以上都对 / A和B / 前两项”等位置依赖选项保持原序；兼容无 `optionOrders` 旧存档。

## v0.1.0 — 2026-12-29

- 整合初始版：完整克隆 **优绩主义**（`exam-quiz-hub v0.6.6`）与 **优绩主义 · 题库工坊**（`youji-bank-studio v0.1.10`）至单一仓库 `RoGent-Z/meritocracy`。
- 部署在同源路径：`https://rogent-z.github.io/meritocracy/` 与 `https://rogent-z.github.io/meritocracy/studio/`，全量保留原有 `localStorage` 与 `IndexedDB`（`youji-shared-banks`）契约，旧浏览器数据零迁移自动继承。
- 互跳改为相对路径（`./studio/` 与 `../`），题库工坊改为直接引用 `../shared/bank-store.js` 单一真源，移除重复 `schema.js`。
