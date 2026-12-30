# meritocracy（优绩主义 · 统一版）

将 **优绩主义**（原 `exam-quiz-hub v0.6.6`）与 **优绩主义 · 题库工坊**（原 `youji-bank-studio v0.1.10`）合并进同一仓库、同一站点子路径的整合版本，自 **`v0.1.0`** 起步。

## 用途与入口

- **主站（优绩主义）**：https://rogent-z.github.io/meritocracy/
  - 毛概（1,344 题，支持五选项 `E`）、基础学术英语（475 题）与自定义 `youji-bank-v1` 课程卡片
  - 脑科学 + 4 轴 MBTI 推送模型、无偏 Beta-Binomial 得分估计、灰/红/绿三段单排自适应掌握条
  - 内置课程可逆移除/恢复（保留进度）、顶栏左挂无计数书签、右上四枚等距图标（导入 JSON / 题库工坊 / 全屏 / 明暗）
- **题库工坊**：https://rogent-z.github.io/meritocracy/studio/
  - 原生 `.txt / .md / .csv / .json / .docx` 读取、BYOK OpenAI 兼容 API 分批生成（不含开发者 Key）+ 免 API 提示词兜底
  - 8 套书卷色板 + 自定义 WCAG 取色、单行配色按钮、无外框纯空灰条预览卡（跟随整站明暗）
  - 一键写入同源 IndexedDB 并跳回 `../#imported/<key>` 自动加载新课程
- **GitHub 仓库**：https://github.com/RoGent-Z/meritocracy

## 数据继承说明

本站点继续部署在 `https://rogent-z.github.io` 同一源（origin）下，且保留全部存储键与 IndexedDB 契约不变：

- `localStorage`：`exam-quiz:maogai:v1`、`exam-quiz:english:v1`、`exam-quiz:profile:v1`、`exam-quiz:theme:v1`、`exam-quiz:hidden-builtins:v1`、`exam-quiz:<key>:v1`
- `IndexedDB`：`youji-shared-banks`（store：`banks`，version：`1`）

因此在同一浏览器/设备中首次打开 `/meritocracy/`，原 `exam-quiz-hub` 与 `youji-bank-studio` 的学习记录、错题本、MBTI 偏好、明暗主题和已导入课程会**自动无缝呈现，无需导出或迁移**。原两个旧仓库保持独立、原样未改动。

## 目录结构

```text
Project_06_meritocracy/
├─ source/                         # 原始题库 JSON（npm run build:data 输入）
├─ public/
│  ├─ index.html                   # 主站入口
│  ├─ shared/bank-store.js         # 主站与工坊共用的单一真源协议与 IndexedDB 模块
│  ├─ shared/                      # quiz-core / icons / shell / tokens
│  ├─ apps/                        # home / maogai / english / custom-bank
│  ├─ data/                        # maogai.js / english.js / json
│  └─ studio/                      # 题库工坊子路径（相对引用 ../shared/bank-store.js）
├─ preview/                        # 已忽略于 .gitignore 的两个先行测试版独立 Git 仓库
│  ├─ exam-quiz-hub/               # RoGent-Z/exam-quiz-hub（原 Project_08）
│  └─ youji-bank-studio/           # RoGent-Z/youji-bank-studio（原 Project_10）
├─ scripts/                        # build-data.mjs & dev-server.mjs (127.0.0.1:4176)
├─ tests/                          # 全部 5 个测试文件（数据/核心/协议/静态/工坊）
└─ .github/workflows/deploy.yml    # GitHub Pages 自动测试与部署
```

## 常用命令

- 构建数据：`npm run build:data`
- 运行全部测试：`npm test`
- 本地预览：`npm run serve`（`http://127.0.0.1:4176/` 与 `http://127.0.0.1:4176/studio/`）

## 当前状态

- `v0.1.0`：整合基线，完整克隆自 `exam-quiz-hub v0.6.6` 与 `youji-bank-studio v0.1.10`，互跳链接切换为相对路径（`./studio/` 与 `../`），共用 `public/shared/bank-store.js`。

## 后续维护

- 后续统一在本仓库迭代；原 `exam-quiz-hub` 与 `youji-bank-studio` 保持原状作为独立历史备份。
