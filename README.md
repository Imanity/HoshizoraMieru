# HoshizoraMieru

星空预览与拍摄规划 web app：给定机位和时间，看到那里真实的天空，并据此规划拍摄。

目前可以选择机位与时间，查看白天、晨昏与夜晚的天空、银河、日月行星和铺有卫星影像的真实山体，雪山按最近的卫星影像画出积雪并给出雪线，海面与湖泊映出天空与山影并随潮汐升降，城市与村镇按真实轮廓画出建筑与夜里的窗灯，搜索天体并放大到月面与深空影像，标注星座、天体与彗星并查看其升落时刻，并按相机参数或肉眼观感显示；可以规划单张与银河拱桥，计入光污染与天气，预览整晚的流星雨并生成拍摄计划，再把计划用链接分享；保存机位后，没有网络也能使用。进度见 [路线图](docs/roadmap.md)。

**在线使用**：<https://imanity.github.io/HoshizoraMieru/>

## 运行

需要 Node 24 与 pnpm。

```
pnpm install
pnpm dev
```

然后打开 http://localhost:5173 。全部命令见 [AGENTS.md](AGENTS.md#命令)。

## 操作

| 操作               | 方式                                                             |
| ------------------ | ---------------------------------------------------------------- |
| 转动视角           | 拖动，或方向键                                                   |
| 缩放               | 滚轮、双指，或 `+` `-`                                           |
| 搜索天体           | `/`                                                              |
| 查看天体信息       | 点击天体或其名称；点击空白处取消                                 |
| 开关图层与标注     | 右上角「图层」                                                   |
| 朝向北、东、南、西 | `N` `E` `S` `W`                                                  |
| 播放或暂停时间     | 空格                                                             |
| 分享               | 右上角的分享按钮，或直接复制网址；包含机位、时间、视角与拍摄计划 |

### 没有网络时

出发前打开左上角的机位面板，点「保存供离线使用」。首次约需下载 40 MB，之后没有网络也能看那里的星空、山景、水面、建筑、积雪、光污染与天气预报，并做拍摄规划。手机上请先把网页添加到主屏幕，再从主屏幕打开并保存：iOS 会清除七天没有打开的网站，添加到主屏幕的不在此列。机位地图、地名搜索与没看过的深空影像需要网络。

## 许可证

代码采用 [MIT](LICENSE) 许可证。**数据不在其内**，各依原许可证，其中 DSS 影像仅限非商业使用：

- `public/data/stars.bin` 与 `stars/` 由 [HYG](https://codeberg.org/astronexus/hyg) 与 [AT-HYG](https://codeberg.org/astronexus/athyg) 生成，沿用 CC BY-SA 4.0。
- `public/data/catalog.json` 由 HYG、[OpenNGC](https://github.com/mattiaverga/OpenNGC) 与 [Stellarium](https://github.com/Stellarium/stellarium) 的中国星官数据生成，沿用 CC BY-SA 4.0。
- `public/data/constellations.json` 由 Stellarium 的 modern 星座连线生成，沿用 CC BY-SA 4.0。
- `public/data/dss-plate.jpg`、`dss-resolved.jpg`、`nebulae.jpg` 由 DSS 影像生成，沿用 CC BY-NC-SA 4.0。
- `public/data/h-alpha.jpg` 由 [NSNS DR0.2](https://www.simg.de/nebulae3/dr0_2)（CC BY-NC-SA 4.0）与 [Finkbeiner 2003](https://faun.rc.fas.harvard.edu/dfink/skymaps/halpha/) 的 Hα 图生成，经 CDS 的 HiPS（后者为 ODbL-1.0）取得，仅限非商业使用，使用时须署名两者。
- `public/data/showpieces/` 由 SDSS DR9 生成，经 CDS 的 HiPS（ODbL-1.0）取得，使用时须署名 SDSS。
- `public/data/milky-way.jpg`、`moon-albedo.jpg`、`moon-slope.jpg` 由 NASA/GSFC Scientific Visualization Studio 的素材生成，使用时须署名。
- `public/data/light-pollution/` 由 Falchi 等 2016 的 [New World Atlas](https://doi.org/10.5880/GFZ.1.4.2016.001) 生成，沿用 CC BY-NC 4.0，使用时须同时引用数据集与[论文](https://doi.org/10.1126/sciadv.1600377)。
- 运行时访问的影像、地形、地表影像、建筑、积雪、潮汐、地图、天气、卫星云图与地名服务见 [数据源](docs/evaluation.md#数据源)，署名见应用底部的「数据来源与署名」。
