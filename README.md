# WebGPU Creative Lab

基于 Vue 3、TypeScript、Vite 和原生 WebGPU 的交互式图形实验室。首页粒子场和十一项实验的三维场景均由原生 WebGPU 实时渲染，不使用 WebGL 替代。

## 本地运行

需要 Node.js 20.19+ 或 22.12+，以及能够请求 WebGPU Adapter 和 Device 的浏览器。

```sh
npm ci
npm run dev
```

打开终端显示的本地地址。WebGPU 需要 HTTPS 或 localhost；从手机访问局域网地址时，请使用 HTTPS。浏览器、显卡或驱动不提供 WebGPU 时，站点仍能导航，实验会显示兼容提示；科兴科学园可继续使用交互式 2D 平面。

## 十一项实验

- **GPU Particle Universe**：在 GPU 上更新粒子速度、位置和生命周期。移动指针吸引粒子，点击触发爆散。支持按帧率调整密度，也可手动设置最多 100 万粒子。
- **GPU Fluid Simulation**：半拉格朗日平流、Jacobi 压力求解和速度投影构成流体模拟。拖动注入染料和速度，之后染料继续随速度场流动。
- **WGSL Shader Playground**：三条独立的 WGSL 材质管线实时切换，支持 GPU 顶点形变、图案频率和动画速率调节。
- **Real-time Lighting**：球体、立方体和圆环接受方向光与点光照明；使用方向光阴影贴图以及屏幕空间玻璃折射。
- **Procedural Terrain**：Compute Shader 从种子生成多层噪声高度场。修改频率或重新生成时才重算高度场，可实时调节高度、色板和等高线。
- **Black Hole Gravitational Field**：近似积分弯曲光线，叠加体积吸积盘和计算着色器驱动的尘埃轨道。四组场景预设可即时切换；不求解完整广义相对论方程。
- **Molecular Structure Visualization**：实例化绘制原子与化学键，支持球棍、范德华球、线框、骨架带状和近似电子云。可点击原子或键查看信息。带状表示适用于 DNA 和蛋白质。
- **Real-time Ray Tracing**：同一场景同时提供网格光栅化、镜面光线追踪和渐进式路径追踪。后者计算漫反射次级光线；相机、材质或质量参数变化时清空累积。光栅化的环境反射、接触遮蔽和玻璃透色阴影为近似效果。
- **Galaxy Generator**：GPU 从种子生成并更新螺旋、椭圆、环状及不规则星系，支持最多 60 万颗星体（依设备能力调整）。`Save` 在当前浏览器保存参数和种子，`Load saved` 可恢复；预设不是实测天文数据。
- **Shenzhen Digital Twin**：以真实开放地理数据构建的深圳数字孪生。2D/3D 城市漫游、9 个行政区与 Dapeng 功能区、真实道路/建筑/商铺 POI、搜索、图层、DEM 地形、POI 密度热力、程序化 PBR 立面材质和 6 级连续缩放/LOD。数据覆盖不足的字段会在界面中明确标注。
- **Kexing Science Park**（`/experiments/kexing`）：科兴科学园的 OSM 园区底图、可选建筑示意体块和一层独立室内演示。支持鸟瞰、第一/第三人称、飞行、剖切、昼夜切换和 2D/3D 联动；不宣称已取得 1:1 竣工模型。

实验有独立控制面板。带 3D 镜头的场景支持拖动旋转和滚轮缩放。Study 11 的 `Esc` 优先退出漫游控制或全屏。

06–10 复用同一套 WebGPU 生命周期，并显示实际 GPU 渲染分辨率、实例数、帧率和运行时间。退出实验时停止提交新帧并销毁该场景的设备、缓冲区和纹理；隐藏标签页不继续提交 GPU 工作。

## 科兴科学园建筑数字孪生

- **公开园区**：打包约 40 KB 的 WGS84 OSM 摘录，包含用地轮廓、6 个具名建筑轮廓、周边建筑、道路、步道、绿地和水面。运营方公开的 14 栋楼宇与 OSM 多单元合并轮廓不是同一个计数；地图用地不是法定界址。D1、D2、D3 的高度是 OSM 标签，其他高度及立面由程序示意，不是测绘数据。
- **独立演示**：切换「室内演示」，再点「从室外开始」。用 `WASD` 移动，`Shift` 加速，拖动转向（也可点击画布尝试鼠标锁定）。穿过演示门洞可连续进出；`Q` / `E` 在飞行模式升降。`D00` 是单层实验模型，不属于任何真实建筑。门窗、墙体、房间轮廓和碰撞使用同一份平面数据。
- **数据与证据**：资源清单区分地图、参考资料、待授权和错误园区。离线流程可校验并转换 IFC、GLB、glTF 和 OBJ，生成来源、完整性与误差报告；浏览器按楼层加载审核过的几何及源 PBR，并提供本地照片叠加。没有授权现状测量时，尺寸显示「未验证」；内置模型目录为空，只有独立演示支持室内通行。

数据授权和重建方法见 `public/kexing/ATTRIBUTION.md`。离线导入、版本配准和格式限制见 `scripts/kexing/README.md`。

## 深圳数字孪生数据

Study 10 的运行时数据打包在 `public/shenzhen/`（约 20 MB，gzip 压缩），不依赖第三方 API 密钥，也不会在运行时抓取未经授权的地图服务。当前版本：

- **行政区**：DataV GeoAtlas `440300_full` 的 9 个行政区多边形，源坐标为 GCJ-02，使用迭代逆变换转换到 WGS84；`centerGcj` 保留源中心，`centerLonLat` 为转换后坐标。Dapeng 新区使用 OSM relation `3536166`（WGS84），并与 DataV 深圳陆域边界求交，避免把海域计入功能区。
- **道路、建筑、POI、水域、绿地、街道边界线**：OpenFreeMap 矢量瓦片版本 `20261122_124456_pt`，数据来自 OpenStreetMap（ODbL）。当前索引包含约 91,542 个已测绘建筑、21,966 个有名称 POI、20,700 条有名称道路段和 303 个地名。OSM 在深圳的建筑覆盖并不完整；只展示已测绘轮廓。
- **地形**：Mapzen Terrarium / AWS Open Data 的 z12 DEM 瓦片，重采样为 256 × 256 网格（约 350 m 间距），显示为真实高程；不是任意生成的山体。
- **明确缺失**：OpenFreeMap 的建筑图层不含建筑名称、BIM/倾斜摄影模型或立面材质标签；POI 图层不含电话、营业时间、街道地址和 OSM 原始 ID；所选来源不含街道/社区多边形（仅含 OSM `admin_level=8` 边界线）。界面不会补造这些字段。商铺搜索只返回索引中真实存在的记录。
- **材质与近似**：没有真实建筑模型/纹理授权数据，因此玻璃、金属、混凝土、砖、石材、涂料等材质按建筑高度/轮廓做**程序化估算**，并生成带 mipmap、各向异性采样的程序化 base-color atlas；窗户、楼层、幕墙分格和夜景灯光也是程序化近似，不宣称是测绘立面。
- **环境与道路**：道路宽度按 OSM 道路等级近似，车道线/边缘线为程序化标线；公园中的树实例是**在真实绿地多边形内程序化布点**，不是测绘树木。没有室内模型或实景门面数据，因此不生成室内结构或真实店铺门面。

数据构建脚本：

```sh
# 依赖：Python 3.9+，mapbox-vector-tile、shapely、Pillow、numpy
python3 -m venv .venv-shenzhen
.venv-shenzhen/bin/pip install mapbox-vector-tile shapely pillow numpy
.venv-shenzhen/bin/python scripts/shenzhen/build_data.py \
  --cache <OpenFreeMap z13/z14 瓦片缓存> \
  --datav <440300_full.json> \
  --dem <Terrarium z12 瓦片目录> \
  --dapeng <relation-3536166.geojson> \
  --out public/shenzhen
```

`scripts/shenzhen/build_data.py` 会重新生成 manifest、gzip 瓦片、行政区、地形和搜索索引；原始缓存不进入仓库。坐标系固定为 WGS84 / EPSG:4326，渲染时投影到深圳局部米制坐标。不要把 WGS84 数据直接叠加到 GCJ-02 底图上。

## 连续缩放、LOD 与材质

- **6 个观察层级**：City → District → Street → Building → Close-up → Shop，对应 LOD 0–4；状态栏实时显示层级、LOD、缩放级别、建筑/POI 数和已加载瓦片数。
- **连续缩放**：滚轮以鼠标位置为中心缩放，双击放大，触控板 Ctrl+滚轮/双指缩放，触摸屏双指缩放，工具栏 +/− 按钮；搜索或选中对象后可一键定位。相机目标平滑缓动，并做地面高度碰撞限制。
- **LOD**：城市级使用概览建筑与聚合 POI；区域/街道级按视野加载 z14 瓦片；近距离切换到完整建筑轮廓，远距离使用简化轮廓；POI 按层级渐进显示并限制数量。瓦片按距离淘汰，释放 GPU Buffer。
- **材质**：建筑着色器区分玻璃幕墙、深色玻璃、金属、混凝土、砖、石材、涂料和屋顶；包含程序化立面分格、楼层带、昼夜窗光、天空反射和高光。材质来源在建筑信息面板中标记为“程序化估算”。
- **纹理**：512×128 程序化 facade atlas，4 级 mipmap、重复寻址、三线性过滤和（设备支持时）各向异性采样；没有真实建筑纹理数据，因此不宣称照片级还原。
- **环境**：真实绿地多边形内实例化程序化树木；真实 DEM 地形、OSM 水域/绿地/道路；夜间灯光、雾效和远景大气为视觉近似。

## 分子数据

七种小分子使用 [PubChem](https://pubchem.ncbi.nlm.nih.gov/) 的 3D SDF 构象（CID `962`、`280`、`297`、`222`、`241`、`2519`、`5793`）。DNA 和蛋白质分别使用 PDB [1BNA](https://www.rcsb.org/structure/1BNA) 和 [1CRN](https://www.rcsb.org/structure/1CRN) 的实验坐标。宏分子的键来自 PDB Chemical Component Dictionary、主链拓扑及 `CONECT` 记录；未添加溶剂或实验中缺失的氢。应用将数据打包在本地，不依赖运行时网络请求。

如需重建数据文件，将对应的 `<CID>.sdf`、`<PDB ID>.pdb` 和结构所含残基的 `<残基代码>.cif` 放在同一目录，再运行 `node scripts/pack-molecules.mjs <数据目录>`。

## 中英国际化

页头提供 `EN / 中文` 切换，选择保存在 `localStorage`，并同步更新 `<html lang>`；首次访问按浏览器语言选择，英文环境保持原有英文界面。

已本地化：导航、首页、实验索引与卡片、实验详情页、控制面板标签/提示/按钮、WebGPU 兼容提示、技术/关于页，以及深圳数字孪生的搜索、图层、分类、状态栏、信息面板和选中对象字段。实验内部的 GPU 技术读数（例如 `spp`、`bounces`、原始数据源说明）保留英文技术标识，便于与 WGSL/数据字段对应。

## 构建与验证

```sh
npm run build
npm run preview
npm test
```

`npm test` 默认使用本机安装的 Chrome。测试覆盖 WebGPU 画面、控件、响应式布局、深圳数据、科兴园区与演示的数据隔离、门洞通行、授权楼层按需加载、兼容提示和设备丢失恢复。要测试生产构建而非开发服务器，先执行 `npm run build`，再执行 `LAB_PREVIEW=1 npm test`。没有 Chrome 时可安装 Playwright 的 Chromium 并设置 `LAB_BROWSER=chromium`；GPU 测试要求浏览器确实能访问 WebGPU。

部署 `dist/` 时请使用 HTTPS，并让 `/experiments/...` 等前端路由回退到 `index.html`。
