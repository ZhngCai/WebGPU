# WebGPU Creative Lab

基于 Vue 3、TypeScript、Vite 和原生 WebGPU 的交互式图形实验室。首页粒子场和九个实验均实时渲染，不使用 WebGL 或静态画面替代。

## 本地运行

需要 Node.js 20.19+ 或 22.12+，以及能够请求 WebGPU Adapter 和 Device 的浏览器。

```sh
npm ci
npm run dev
```

打开终端显示的本地地址。WebGPU 需要 HTTPS 或 localhost；从手机访问局域网地址时，请使用 HTTPS。浏览器、显卡或驱动不提供 WebGPU 时，站点仍能导航，实验会显示具体的兼容提示。

## 九个实验

- **GPU Particle Universe**：在 GPU 上更新粒子速度、位置和生命周期。移动指针吸引粒子，点击触发爆散。支持按帧率调整密度，也可手动设置最多 100 万粒子。
- **GPU Fluid Simulation**：半拉格朗日平流、Jacobi 压力求解和速度投影构成流体模拟。拖动注入染料和速度，之后染料继续随速度场流动。
- **WGSL Shader Playground**：三条独立的 WGSL 材质管线实时切换，支持 GPU 顶点形变、图案频率和动画速率调节。
- **Real-time Lighting**：球体、立方体和圆环接受方向光与点光照明；使用方向光阴影贴图以及屏幕空间玻璃折射。
- **Procedural Terrain**：Compute Shader 从种子生成多层噪声高度场。修改频率或重新生成时才重算高度场，可实时调节高度、色板和等高线。
- **Black Hole Gravitational Field**：近似积分弯曲光线，叠加体积吸积盘和计算着色器驱动的尘埃轨道。四组场景预设可即时切换；不求解完整广义相对论方程。
- **Molecular Structure Visualization**：实例化绘制原子与化学键，支持球棍、范德华球、线框、骨架带状和近似电子云。可点击原子或键查看信息。带状表示适用于 DNA 和蛋白质。
- **Real-time Ray Tracing**：同一场景同时提供网格光栅化、镜面光线追踪和渐进式路径追踪。后者计算漫反射次级光线；相机、材质或质量参数变化时清空累积。光栅化的环境反射、接触遮蔽和玻璃透色阴影为近似效果。
- **Galaxy Generator**：GPU 从种子生成并更新螺旋、椭圆、环状及不规则星系，支持最多 60 万颗星体（依设备能力调整）。`Save` 在当前浏览器保存参数和种子，`Load saved` 可恢复；预设不是实测天文数据。

每个实验有独立控制面板，可暂停、继续、重置和全屏显示。`Esc` 退出全屏或返回实验列表。带 3D 镜头的场景支持拖动旋转和滚轮缩放。

06–09 复用同一套 WebGPU 生命周期，并显示实际 GPU 渲染分辨率、实例数、帧率和运行时间。退出实验时停止提交新帧并销毁该场景的设备、缓冲区和纹理；隐藏标签页不继续提交 GPU 工作。

## 分子数据

七种小分子使用 [PubChem](https://pubchem.ncbi.nlm.nih.gov/) 的 3D SDF 构象（CID `962`、`280`、`297`、`222`、`241`、`2519`、`5793`）。DNA 和蛋白质分别使用 PDB [1BNA](https://www.rcsb.org/structure/1BNA) 和 [1CRN](https://www.rcsb.org/structure/1CRN) 的实验坐标。宏分子的键来自 PDB Chemical Component Dictionary、主链拓扑及 `CONECT` 记录；未添加溶剂或实验中缺失的氢。应用将数据打包在本地，不依赖运行时网络请求。

如需重建数据文件，将对应的 `<CID>.sdf`、`<PDB ID>.pdb` 和结构所含残基的 `<残基代码>.cif` 放在同一目录，再运行 `node scripts/pack-molecules.mjs <数据目录>`。

## 构建与验证

```sh
npm run build
npm run preview
npm test
```

`npm test` 默认使用本机安装的 Chrome。测试会检查实际 WebGPU 画面、控件、响应式布局、兼容提示、设备丢失恢复，以及离开场景后的资源释放。要测试生产构建而非开发服务器，先执行 `npm run build`，再执行 `LAB_PREVIEW=1 npm test`。没有 Chrome 时可安装 Playwright 的 Chromium 并设置 `LAB_BROWSER=chromium`；GPU 测试要求浏览器确实能访问 WebGPU。

部署 `dist/` 时请使用 HTTPS，并让 `/experiments/...` 等前端路由回退到 `index.html`。
