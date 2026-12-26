# AGENTS.md

供 agent 阅读的开发须知。项目是一个星空预览与拍摄规划 web app，背景见 [docs/README.md](docs/README.md)。

## 沟通

- **使用中文**与用户对话，文档、提交说明、代码注释也用中文；标识符用英文。
- 有多种做法时给出推荐和理由，不要罗列选项让用户挑。
- 如实汇报：没验证的说没验证，失败的附上输出。

## 开始工作前

1. 读 [docs/roadmap.md](docs/roadmap.md)，确认当前里程碑和验收标准。
2. 按任务读对应文档：渲染读 [KeshikiEngine 的文档](https://github.com/Imanity/KeshikiEngine/tree/main/docs)，规划功能读 [shooting-planner.md](docs/shooting-planner.md)，模块边界读 [architecture.md](docs/architecture.md)。
3. 不要重新讨论 [decisions.md](docs/decisions.md) 中已定的事项；确有新证据时，先告诉用户再改。

## 完成工作后

- 在 `docs/roadmap.md` 勾选任务并更新状态。
- 设计有变时，在同一次改动中更新对应文档；文档与代码不一致视为未完成。
- 新的重要取舍记入 `docs/decisions.md`。
- 同一信息只写在一处，其他地方用链接。

## 架构约束

- 画面由渲染库 [KeshikiEngine](https://github.com/Imanity/KeshikiEngine)（与本仓库并列的 `../KeshikiEngine`）负责。渲染、天文与数据载入的改动在那边进行，这里只做界面、规划、离线与保存。
- 用户要求给某座真实的地标建模、摆放或与照片对齐时，按 `../KeshikiEngine/.agents/skills/landmark-modeling/SKILL.md` 的步骤在那边完成。
- `src/core/planner` 只放纯函数，不依赖 DOM、three.js 和网络。
- `src/ui` 不引用引擎，通过 `src/state` 通信。
- 外部服务只能经由 `src/data` 或渲染库访问，并处理超时、缓存和降级。

## 约定

- 内部角度用弧度，方位角从北向东为正，时间用 UTC，坐标用 WGS-84；只在界面边界转换。
- 单位会引起歧义时写进变量名，例如 `focalLengthMm`、`altitudeRad`。
- 天文公式和常数注明出处。凭记忆写的公式必须先核对文献，并用已知值写测试。

## 代码风格

- 简洁优先：能删就删，不为假想的需求预留抽象，出现第三次重复时再提取。
- 一个文件只做一件事，函数短小，命名能说明意图。
- 注释解释「为什么」，不复述代码。
- 不使用 `any`；错误要么处理，要么抛出，不静默吞掉。
- 新增依赖前先说明理由，并确认许可证。

## 视觉

- 效果要精致：深色、克制、信息层级清晰，让星空做主角，面板不喧宾夺主。
- 动效服务于理解，例如飞往天体、时间流逝；过渡平滑、可以打断，并尊重系统的「减少动态效果」设置。
- 视觉改动必须在浏览器中实际查看并截图确认，不能只看代码。

## 数据与许可证

- 项目按**非商业**用途设计，部分数据禁止商用，详见 [KeshikiEngine 的数据源](https://github.com/Imanity/KeshikiEngine/blob/main/docs/data-sources.md)。
- 新增数据源时在 `docs/evaluation.md` 记录许可证，并在 `src/data/credits.ts` 登记署名。
- 预报、模拟、示意性内容必须在界面上标明，不能让用户误以为是实况。
- 下载大文件前先征得用户同意。

## 命令

| 命令           | 作用                      |
| -------------- | ------------------------- |
| `pnpm install` | 安装依赖                  |
| `pnpm dev`     | 启动开发服务器，端口 5173 |
| `pnpm check`   | 格式、静态检查与类型检查  |
| `pnpm format`  | 自动修正格式              |
| `pnpm test`    | 全部测试                  |
| `pnpm build`   | 构建到 `dist/`            |

同时修改渲染库时，把 `package.json` 中的 `keshiki-engine` 改为 `link:../KeshikiEngine`，并在那边运行 `pnpm build`；推送之前须改回已发布的版本，否则 CI 无法安装。

## 提交

- 仅在用户要求时提交或推送。
- 一次提交只做一件事，说明写清「为什么」。
