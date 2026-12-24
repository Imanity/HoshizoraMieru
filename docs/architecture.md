# 架构设计

## 技术栈

| 层         | 选型                                     | 理由                                                          |
| ---------- | ---------------------------------------- | ------------------------------------------------------------- |
| 语言与构建 | TypeScript、Vite、pnpm                   | 静态站点，无后端                                              |
| 界面       | React + Zustand                          | 面板和时间轴较多；状态可在 React 外订阅，渲染循环不经过 React |
| 渲染       | three.js `WebGLRenderer`（WebGL2）+ GLSL | 见 [决策 D2](decisions.md)                                    |
| 天文计算   | `astronomy-engine`                       | 覆盖日月行星、升落、月相                                      |
| 地图       | MapLibre GL                              | 机位选择、光污染和云图叠加；打开面板时才载入                  |
| 时区       | `@photostructure/tz-lookup`              | 由坐标查时区，离线、体积小                                    |
| 质量       | Vitest、Biome                            | Biome 同时负责格式化和静态检查                                |

版本由 `package.json` 精确锁定。

## 分层

```mermaid
flowchart TD
  ui["ui：面板、时间轴、地图"] --> state["state：场景与拍摄计划"]
  engine["engine：渲染图层与着色器"] --> state
  state --> core["core：天文、光度、光学、规划"]
  state --> data["data：天气、瓦片、星表"]
  engine --> data
  data --> core
  tools["tools：构建期数据处理"] -.->|生成静态文件| data
```

箭头表示「依赖」。约束只有三条：

1. **`core` 是纯函数**，不依赖 DOM、three.js 或网络，因此全部可以单元测试。
2. **`engine` 与 `ui` 互不引用**，只通过 `state` 通信；只有组合根 `app.tsx` 同时引用两者。
3. **外部服务只能经由 `data` 访问**，每个来源一个 provider，负责缓存、超时与降级；署名统一登记在 `data/credits.ts`，由「数据来源与署名」列出。

## 目录

```
src/
  core/
    astro/        坐标变换、日月行星、彗星、天体的升落、夜间事件、大气折射
    layout/       标注避让
    time/         机位时区与当地时间
    terrain/      地面轨迹、各级高程、天际线、地表影像的选取与细节、积雪的拼合与雪线
    photometry/   散射与消光、天空状态、夜天光、银河与 DSS 标定、相机对 Hα 的响应、圆面亮度、极限星等、曝光、光污染、云的受光
    optics/       投影、相机视场与快门建议
    meteors/      流星雨参数、流星率、相机的感光极限、随机模拟与轨迹
    planner/      拱桥拼接、推荐时段；流星雨计划的生成与编辑、所需物资
    water/        潮汐的调和分析与推算、波浪、粗糙水面的反射
    buildings/    建筑的轮廓、屋顶与形体，高度的估计，外墙与窗灯，天际轮廓与疏密，远处的高楼，天体被哪栋楼挡住；实测模型的选取、放置与照片的受光
    weather/      预报与历史云量的解析、云层的高度与形状
  data/           hips / stars / catalog / constellations / comets / images / terrain / vector-tiles / peaks / water / tide / buildings（building-tiles、high-rises；building-models、model-download、model-tile、draco：实测的城市模型）/ base-map / geocoding / light-pollution / pollution-map / weather / cloud-imagery / snow（sentinel、geotiff）/ ground-imagery / assets（随应用发布的数据）/ credits（署名）
                  service-worker、app-files、place-cache、queue、offline：离线使用
  engine/
    layers/       每个图层一个文件
    annotations/  画在二维画布上的标注与画框，每类一个文件
    shaders/      GLSL；与 core 对应的公式由 *.gl.test.ts 校验一致
  state/          场景、拍摄计划与由它们派生的流星堆栈，以及随它运行的服务：时钟、地形、水面与潮汐、建筑、积雪、光污染、天气与目录的载入、四周内容的预载、网址同步、相机组合与机位的保存
  ui/
tools/            构建期数据处理脚本；offline-plugin 在构建时生成 Service Worker
public/data/      处理后的静态数据
docs/
```

## 核心数据流

```mermaid
flowchart LR
  input["机位、时间、视角、开关"] --> scene["SceneState"]
  scene --> frame["FrameState（每帧快照）"]
  frame --> layers["各图层 update"]
  layers --> hdr["HDR 缓冲"]
  hdr --> bloom["光晕"]
  bloom --> tone["曝光与色调映射"]
  tone --> overlay["标注与画框"]
```

- `SceneState`：唯一事实来源，可序列化到 URL，便于分享机位和时间。
  网址写在 `#` 之后，不会发送给服务器，机位只留在用户手中。显示画框时连同拍摄计划写入，见 [分享](shooting-planner.md#分享)。
- `FrameState`：每帧由 `SceneState` 派生的只读快照，包含天球旋转矩阵、日月位置、天空亮度参数。各图层只读它，不各自重复计算。
- `SkyUniforms`：折射、消光、天空亮度等着色器参数，每帧更新一次，由所有材质共享同一份。物理常数由 TypeScript 注入 GLSL，不在两处各写一遍。
- `SkyView`：每帧为太阳和月亮各生成一张天空散射查找表，供天空、地景与图层取用。
- 标注文字画在 WebGL 之上的二维画布里，不受曝光影响，也不占用 React 渲染。界面把各面板占用的区域写入 `SceneState.panels`，标注据此避开。
- `SkyObject`：恒星、深空天体、日月行星、彗星与银心的统一接口，给出名称以及任意时刻的方向、星等与距离。搜索、飞往、标注、点选和信息卡都只依赖它。
- 画面的视角统一由 `engine/viewpoint.ts` 给出：浏览时来自 `SceneState.pointing`，取景器中来自拍摄计划里相机的指向与焦距。平移与缩放也经由它写回对应的一方。
- 拱桥拼接方案由时间、机位与相机即时算出，不存入 `SceneState`；`state/plan.ts` 记住最近一次结果，界面与画框共用。
- 流星雨同样即时派生：`state/night.ts` 与 `state/meteors.ts` 逐级记住整晚的观测条件、流星率与模拟结果，只重算受影响的部分。时间在同一夜内移动时不必重算。
- 流星雨计划也是派生的，由 `state/meteor-plan.ts` 即时生成；用户改动后才存入 `SceneState.plan.edited`，并记下当时的夜晚、机位与方案，其中任何一项变了就不再采用。此刻是哪一段由时间决定，不另存选中状态。
- 计划中的每一张由 `state/plan.ts` 的 `shotsOf` 统一给出指向、颜色与编号，单张、拱桥与流星雨的画框、取景器和逐张查看都只依赖它。
- 浏览器收回显卡资源（上下文丢失）时，`app.tsx` 重建整个引擎；场景都在 `SceneState` 中，不受影响。标签页在后台时，等回到前台再重建。
- 高程瓦片的下载、解码与天际线计算，地表影像的解码，水面范围的描绘，建筑的形体，积雪的拼合与推算，以及云的形状，都在 Web Worker 中生成，不阻塞画面。
- 建筑是独立的图层，与地面以真实的深度互相遮挡。地面与建筑都要画的影子、疏密与路灯写在 `SkyUniforms` 与 `shaders/daylight.glsl` 中，两者共用。标注的遮挡、升落时刻与测光不读取画面，而是用 Worker 一并算出的天际轮廓 `Silhouette`。
- 地形与建筑互相依赖：楼脚立在地形上，地形又要按建筑抹平。先画原来的地形；建筑的 Worker 收到各级高程后，把抹平的地形与建筑一起交回，由 `state/buildings.ts` 同时换上。
- 有实测模型的地方，同一个 Worker 接着下载模型，再交回第二份完整的建筑，天际轮廓与楼名一并更新；任何一步失败，第一份仍然有效。图层只管新旧两份的交替，不区分来源。
- 水面归入地面图层：是水、是雪还是岩石，在同一个像素里按比例混合。倒影中的天空由 `engine/mirror.ts` 在主画面之前单独画一遍，用的是同一批天体图层。
- 光污染与云写入 `SkyConditions`，天空亮度、自动曝光、地面照明与肉眼可见的星等都由它推出，不需要各自处理。

图层接口保持最小：

```ts
interface SkyLayer {
  readonly pass: 'celestial' | 'overlay'; // 前者计入曝光，后者（网格）不计
  readonly object: Object3D;
  update(frame: FrameState): boolean; // 返回 true 表示动画未结束
  dispose(): void;
}
```

新增功能通常等于新增一个图层加一个开关，不需要改动已有图层。

## 统一投影

球极投影和直线投影都等价于**从球心后方 k 处透视单位球**，所以全项目只有一个投影，由参数 k 控制：

- **浏览**（k = 1）：球极投影，广角不会严重拉伸，可以看到完整的银河拱桥。
- **取景**（k = 0）：直线投影，与普通镜头一致，边缘拉伸也与实拍相同。
- 两者之间改变 k 即可连续过渡，进出取景器时即如此。
- **鱼眼镜头**（k = 1 + √2）：与等立体角投影相差不到 1.6%，只用来计算画框与流星数量，画面本身不用它显示，见 [shooting-planner.md](shooting-planner.md#自动生成)。

实现上只需把 three.js 的透视相机放到视线后方 k 处（`engine/sky-camera.ts`），天球上的顶点使用普通矩阵即可，由 GPU 正确裁剪和插值。逐像素图层（网格、大气）使用反投影 `unproject`，GLSL 与 TypeScript 各一份，由 `projection.gl.test.ts` 在真实浏览器中校验一致。

星点使用实例化四边形，而不是 `gl.POINTS`，避免靠近屏幕边缘时整点消失。

最小视场为 0.1°，足以看清行星圆面，此时单精度误差小于 0.1 像素（有测试保证），因此不需要视线相对坐标。

## 坐标与时间约定

- 天体位置以 J2000（ICRS）为内部基准。**渲染的世界坐标是地平坐标**：x 东、y 北、z 天顶。恒星与影像在着色器中由一个旋转矩阵（岁差、章动、恒星时）转到地平坐标，再加大气折射。
- 方位角从北向东为正。角度在 `core` 内部一律使用弧度，只在界面边界转换。
- 内部时间一律为 UTC；**显示使用机位所在时区**，而不是浏览器时区。
- 经纬度一律为 WGS-84。

## 离线

野外常常没有网络。断网时要用到的内容分两类，都存在浏览器的 Cache Storage 中：

| 内容                                                     | 何时存入                                           | 使用时                 |
| -------------------------------------------------------- | -------------------------------------------------- | ---------------------- |
| 程序、星表、银河等底图、搜索目录、星座                   | 首次打开、底图载完之后                             | 先用本机的             |
| 其余随应用发布的数据（光污染、暗星等）                   | 用到时，或保存机位时全部存入；远处的高楼只存四周的 | 先用本机的             |
| 机位四周的地形、山峰、水面、建筑（连同实测的模型）与影像 | 保存机位时                                         | 先用本机的             |
| 天气预报、积雪、潮汐                                     | 保存机位时；此后联网打开时更新                     | 先联网，失败才用本机的 |
| 页面                                                     | 随 Service Worker 一起                             | 先联网，3 秒后用本机的 |

- **随应用发布的文件**由 Service Worker（`src/data/service-worker.ts`）提供。文件清单与内容摘要在构建时写入，缓存以「路径加摘要」为键：新旧版本可以并存，更新时只下载有变化的文件。下载内容与摘要不符时照常使用，但不存入。首页内嵌在 Service Worker 里，与它所引用的程序总是同一版本。
- **机位的数据**由 `src/data/place-cache.ts` 管理，与 Service Worker 无关。每个机位占一份缓存；重新保存时先写新的，全部成功才删去旧的。四周多存 2 km，现场定位与事先所选略有出入也不会缺；预报与积雪可供 5 km 内借用。地表影像连同各级较粗的瓦片一起存，移动后新看到的地方由它们代替。积雪、建筑或地表影像未能载入时，其余内容照常保存，并在机位下注明。最近一次拼出的积雪图另存一份（`src/data/snow-store.ts`），一小时内刷新页面或保存同一机位时直接取用。瓦片排队下载，同时不超过 12 块，以免慢网络下互相拖到超时。
- **保存到一半就关掉页面**留下的内容，在下次打开时清除。
- **开发服务器不启用离线**，用 `pnpm build` 与任意静态服务器查看。
- **Safari** 会清除七天没有打开的网站所存的内容，添加到主屏幕的不在此列（[WebKit 的说明](https://webkit.org/tracking-prevention/)）。因此在 iOS 的浏览器中保存时，提示先添加到主屏幕。

从主屏幕打开时没有网址参数，因此记住上次的网址片段，从中恢复机位、视角与计划。时间只在计划结束后 12 小时内保留，否则会停在过去的某一夜。

## 部署

产物是纯静态文件，资源使用相对路径，可部署到任意静态托管。推送到 `main` 且检查全部通过后，由 GitHub Actions 自动发布到 [GitHub Pages](https://imanity.github.io/HoshizoraMieru/)。各项数据的先后见 [载入顺序](rendering.md#载入顺序)；月面贴图与较暗恒星在首次需要时才载入，天体目录与彗星根数在首屏之后载入；光污染图集分块存放，只载入机位四周 300 km 内的几块。
