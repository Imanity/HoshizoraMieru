# 架构设计

## 技术栈

| 层         | 选型                                                      | 理由                                                                          |
| ---------- | --------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 语言与构建 | TypeScript、Vite、pnpm                                    | 静态站点，无后端                                                              |
| 界面       | React + Zustand                                           | 面板和时间轴较多；状态可在 React 外订阅，渲染循环不经过 React                 |
| 渲染与天文 | [KeshikiEngine](https://github.com/Imanity/KeshikiEngine) | 由机位、时间与相机得出画面，与 Tamatamatori 共用，见 [决策 D97](decisions.md) |
| 地图       | MapLibre GL                                               | 机位选择、光污染和云图叠加；打开面板时才载入                                  |
| 质量       | Vitest、Biome                                             | Biome 同时负责格式化和静态检查                                                |

版本由 `package.json` 精确锁定。

## 分层

```mermaid
flowchart TD
  ui["ui：面板、时间轴、地图"] --> state["state：场景与拍摄计划"]
  state --> planner["core/planner：规划"]
  state --> data["data：选点地图、离线"]
  app["app.tsx"] --> ui
  app --> engine["keshiki-engine：渲染与载入"]
  state --> engine
  planner --> engine
  data --> engine
```

箭头表示「依赖」。约束只有三条：

1. **`core/planner` 是纯函数**，不依赖 DOM、three.js 或网络，因此全部可以单元测试。
2. **`ui` 不引用引擎**，只通过 `state` 通信；只有组合根 `app.tsx` 建立 `SkyEngine`，把 `useScene` 与 `plannerHost` 传给它。
3. **外部服务只能经由 `data` 访问**，每个来源一个 provider，负责缓存、超时与降级；画面的来源由渲染库登记，其余登记在 `data/credits.ts`，由「数据来源与署名」一并列出。

## 目录

```
src/
  core/planner/   拱桥拼接、推荐时段；流星雨计划的生成与编辑、所需物资
  data/           base-map / geocoding / pollution-map / cloud-imagery：选点地图；credits：署名
                  service-worker、app-files、offline：离线使用
  state/          store（应用的状态，场景的超集）、planner-host（把拍摄计划交给渲染库）、拍摄计划与由它派生的流星堆栈，以及时钟、网址同步、相机组合与机位的保存
  ui/
tools/            offline-plugin 在构建时生成 Service Worker
docs/
```

## 核心数据流

场景如何变成画面，见渲染库的 [架构](https://github.com/Imanity/KeshikiEngine/blob/main/docs/architecture.md#核心数据流)。应用这一侧：

- `AppState`（`state/store.ts`）是渲染库 `SceneState` 的超集，另有播放速度、拍摄计划与离线状态，是唯一事实来源。
  机位、时间、视角与图层写在网址的 `#` 之后，不会发送给服务器，机位只留在用户手中。显示画框时连同拍摄计划写入，见 [分享](shooting-planner.md#分享)。
- 拱桥拼接方案由时间、机位与相机即时算出，不存入 `AppState`；`state/plan.ts` 记住最近一次结果，界面与画框共用。
- 流星雨同样即时派生：`state/night.ts` 与 `state/meteors.ts` 逐级记住整晚的观测条件、流星率与模拟结果，只重算受影响的部分。时间在同一夜内移动时不必重算。
- 流星雨计划也是派生的，由 `state/meteor-plan.ts` 即时生成；用户改动后才存入 `AppState.plan.edited`，并记下当时的夜晚、机位与方案，其中任何一项变了就不再采用。此刻是哪一段由时间决定，不另存选中状态。
- 计划中的每一张由 `state/plan.ts` 的 `shotsOf` 统一给出指向、颜色与编号，单张、拱桥与流星雨的画框、取景器和逐张查看都只依赖它。
- 浏览器收回显卡资源（上下文丢失）时，`app.tsx` 重建整个引擎；场景都在 `AppState` 中，不受影响。标签页在后台时，等回到前台再重建。

角度、方位、时间与坐标的约定，以及全项目共用的投影，见渲染库的 [统一投影](https://github.com/Imanity/KeshikiEngine/blob/main/docs/architecture.md#统一投影) 与 [坐标与时间约定](https://github.com/Imanity/KeshikiEngine/blob/main/docs/architecture.md#坐标与时间约定)。

## 离线

野外常常没有网络。断网时要用到的内容分两类，都存在浏览器的 Cache Storage 中：

| 内容                                                               | 何时存入                                           | 使用时                 |
| ------------------------------------------------------------------ | -------------------------------------------------- | ---------------------- |
| 程序、星表、银河等底图、搜索目录、星座                             | 首次打开、底图载完之后                             | 先用本机的             |
| 其余随应用发布的数据（光污染、暗星等）                             | 用到时，或保存机位时全部存入；远处的高楼只存四周的 | 先用本机的             |
| 机位四周的地形、山峰、水面、道路、建筑（连同实测模型）、树林与影像 | 保存机位时                                         | 先用本机的             |
| 天气预报、积雪、当季的地表颜色、潮汐                               | 保存机位时；此后联网打开时更新                     | 先联网，失败才用本机的 |
| 页面                                                               | 随 Service Worker 一起                             | 先联网，3 秒后用本机的 |

- **随应用发布的文件**由 Service Worker（`src/data/service-worker.ts`）提供。文件清单与内容摘要在构建时写入，缓存以「路径加摘要」为键：新旧版本可以并存，更新时只下载有变化的文件。下载内容与摘要不符时照常使用，但不存入。首页内嵌在 Service Worker 里，与它所引用的程序总是同一版本。
- **机位的数据**（连同当时设定的离地高度）由渲染库的 `data/place-cache` 管理，与 Service Worker 无关。每个机位占一份缓存；重新保存时先写新的，全部成功才删去旧的。四周多存 2 km，现场定位与事先所选略有出入也不会缺；预报与积雪可供 5 km 内借用。地表影像连同各级较粗的瓦片一起存，移动后新看到的地方由它们代替。积雪、道路、建筑、树林或地表影像未能载入时，其余内容照常保存，并在机位下注明。最近一次拼出的积雪图另存一份（渲染库的 `data/snow-store`），一小时内刷新页面或保存同一机位时直接取用。瓦片排队下载，同时不超过 12 块，以免慢网络下互相拖到超时。
- **保存到一半就关掉页面**留下的内容，在下次打开时清除。
- **开发服务器不启用离线**，用 `pnpm build` 与任意静态服务器查看。
- **Safari** 会清除七天没有打开的网站所存的内容，添加到主屏幕的不在此列（[WebKit 的说明](https://webkit.org/tracking-prevention/)）。因此在 iOS 的浏览器中保存时，提示先添加到主屏幕。

从主屏幕打开时没有网址参数，因此记住上次的网址片段，从中恢复机位、视角与计划。时间只在计划结束后 12 小时内保留，否则会停在过去的某一夜。

## 部署

产物是纯静态文件，资源使用相对路径，可部署到任意静态托管。推送到 `main` 且检查全部通过后，由 GitHub Actions 自动发布到 [GitHub Pages](https://imanity.github.io/HoshizoraMieru/)。各项数据的先后见 [载入顺序](https://github.com/Imanity/KeshikiEngine/blob/main/docs/rendering.md#载入顺序)；月面贴图与较暗恒星在首次需要时才载入，天体目录、彗星与空间站的根数在首屏之后载入；光污染图集分块存放，只载入机位四周 300 km 内的几块。
