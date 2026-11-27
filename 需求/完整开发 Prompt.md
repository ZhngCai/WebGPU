# WebGPU 交互式 3D 实验室 Demo 开发任务

## 一、项目目标

开发一个基于 WebGPU 的高质量 3D 交互式实验室网站（WebGPU Creative Lab）。

这不是普通的 3D 展示页面，而是一个展示 WebGPU GPU 并行计算、实时渲染、WGSL Shader、粒子系统、流体模拟和程序化生成能力的综合 Demo。

整体视觉要求：
- 高级、未来科技感、沉浸式。
- 深色背景，以黑色、深蓝色、紫色为主。
- 具有精致的光影、渐变、粒子和动态效果。
- 动画流畅，交互自然。
- 充分利用 GPU 能力，避免使用大量 CPU 运算模拟 GPU 效果。
- 所有场景必须真实实现，不允许用静态图片代替 3D 效果。

## 二、技术栈

- Vue 3
- TypeScript
- Vite
- WebGPU API
- WGSL Shader
- CSS3
- Pinia（需要全局状态时使用）

技术要求：

1. 优先使用原生 WebGPU API。
2. 通过 WGSL 编写 GPU Shader。
3. GPU 计算任务尽量使用 Compute Shader。
4. 渲染任务使用 Render Pipeline。
5. 使用 Buffer、Texture、BindGroup 管理 GPU 资源。
6. 合理使用 requestAnimationFrame。
7. 正确管理 GPU 资源生命周期，避免内存泄漏。
8. 不允许将 WebGL 当作 WebGPU 实现。
9. 不允许仅使用 CSS 动画伪装 3D 场景。

## 三、页面结构

### 1. 首页

设计一个全屏科技感首页。

包含：
- 顶部导航栏。
- Logo：WEBGPU LAB。
- 导航：Home、Experiments、Technology、About。
- 主标题：EXPLORE THE POWER OF GPU。
- 副标题：Real-time Graphics / GPU Computing / Interactive Experiences。
- 进入实验室按钮。
- 背景使用 WebGPU 粒子动态效果。

首页背景需要具备：
- 粒子缓慢漂浮。
- 鼠标移动产生引力效果。
- 粒子颜色动态变化。
- 镜头具有轻微视差效果。

### 2. 实验室主页面

采用卡片式布局展示不同 WebGPU 实验。

包含以下五个实验模块：

#### Experiment 01：GPU Particle Universe

实现百万级粒子宇宙（根据设备性能动态调整粒子数量）。

功能：
- GPU Compute Shader 更新粒子位置。
- 粒子具有速度、方向、生命周期。
- 鼠标移动产生引力。
- 鼠标点击触发粒子爆炸。
- 粒子聚合、扩散、旋转。
- 支持颜色、速度、粒子数量调节。
- 支持暂停、继续、重置。

#### Experiment 02：GPU Fluid Simulation

实现交互式流体模拟。

功能：
- 基于 GPU 的流体计算。
- 鼠标拖动产生流体扰动。
- 流体具有速度场和扩散效果。
- 支持不同颜色模式。
- 支持流体速度调节。
- 支持清空和重置。

要求：使用合理的 GPU 数值模拟方案，不允许简单使用渐变动画冒充流体模拟。

#### Experiment 03：WGSL Shader Playground

实现实时 Shader 实验室。

功能：
- 展示 3D 几何体。
- 支持动态材质。
- 支持噪声、渐变、光照等 Shader 效果。
- 支持多种 Shader 预设。
- 提供 Shader 参数调节面板。
- 支持实时切换 Shader。
- 显示当前 Shader 名称和核心参数。

#### Experiment 04：Real-time Lighting

实现实时 3D 光影实验。

功能：
- 3D 球体、立方体、环形几何体。
- 金属、玻璃、磨砂材质。
- 动态环境光。
- 点光源、方向光。
- 实时阴影。
- 鼠标拖动旋转场景。
- 滚轮缩放。
- 支持切换不同材质。

#### Experiment 05：Procedural Terrain

实现 GPU 程序化地形。

功能：
- GPU 生成地形高度场。
- 使用噪声生成山脉。
- 支持地形颜色渐变。
- 动态光照。
- 鼠标控制视角。
- 支持地形高度、噪声频率调节。
- 支持重新生成地形。

## 四、交互设计

所有实验模块必须具有独立的控制面板。

控制面板至少包含：
- 参数滑块。
- 开关按钮。
- 下拉选择。
- 重置按钮。
- 暂停/继续按钮。

交互要求：
- 所有控件必须真正影响 GPU 渲染效果。
- 参数变化应实时生效。
- 不允许出现无效按钮。
- 支持鼠标交互。
- 支持键盘 ESC 关闭实验详情。
- 支持场景全屏展示。

## 五、视觉设计

设计风格参考高端数字艺术实验室。

具体要求：

1. 页面使用深色背景。
2. 使用半透明玻璃质感面板。
3. 卡片使用细腻边框和微弱光晕。
4. Hover 时具有平滑的 3D 倾斜和发光效果。
5. 页面切换使用流畅过渡动画。
6. 场景进入时使用淡入、缩放等动画。
7. 控制面板布局精致，不遮挡主要 3D 内容。
8. 使用统一的设计系统和间距规范。

不要使用过多霓虹色，不要做成廉价游戏 UI。

## 六、WebGPU 初始化与兼容性

必须实现：

1. 检测 navigator.gpu 是否存在。
2. 请求 GPU Adapter。
3. 请求 GPU Device。
4. 获取 WebGPU Canvas Context。
5. 配置 Canvas 格式。
6. 初始化 Render Pipeline。
7. 初始化 Compute Pipeline。
8. 监听 GPU Device Lost。
9. 处理 GPU 初始化失败。
10. 处理 Canvas 尺寸变化。
11. 页面切换时释放 GPU 资源。

对于不支持 WebGPU 的浏览器：

- 显示清晰的兼容性提示。
- 说明需要支持 WebGPU 的浏览器。
- 不允许页面直接白屏或报错。

注意：WebGPU 支持情况必须以实际浏览器和设备能力检测为准，不允许仅根据浏览器名称判断。

## 七、性能优化

重点优化：

- 使用 GPU Compute Shader 处理大规模粒子。
- 尽可能减少 CPU 与 GPU 之间的数据传输。
- 合理复用 GPU Buffer。
- 避免每帧重复创建 GPU 资源。
- 根据 GPU 性能动态调整粒子数量和渲染质量。
- 使用设备像素比控制渲染分辨率。
- 页面进入后台时降低或暂停渲染。
- 避免不必要的 Vue 响应式更新。
- 对 GPU 资源进行统一管理。

## 八、项目目录

建议目录：

src/
├── components/
│   ├── layout/
│   ├── navigation/
│   ├── experiment-card/
│   └── control-panel/
├── experiments/
│   ├── particles/
│   ├── fluid/
│   ├── shader/
│   ├── lighting/
│   └── terrain/
├── gpu/
│   ├── WebGPUContext.ts
│   ├── GPUResourceManager.ts
│   ├── ComputePipeline.ts
│   └── RenderPipeline.ts
├── shaders/
│   ├── particles.wgsl
│   ├── fluid.wgsl
│   ├── lighting.wgsl
│   └── terrain.wgsl
├── composables/
├── stores/
├── views/
├── router/
├── styles/
└── App.vue

每个实验必须独立管理自己的 GPU 资源和生命周期。

## 九、开发质量要求

1. 必须使用 TypeScript，避免滥用 any。
2. 组件职责清晰，避免单个组件过于臃肿。
3. GPU 计算逻辑与 Vue UI 分离。
4. 每个实验独立开发、独立运行。
5. 避免重复代码，合理提取公共 GPU 工具。
6. 处理异常和资源释放。
7. 不能用伪代码代替真实实现。
8. 不允许使用模拟数据冒充 GPU 运算结果。
9. 所有交互必须经过实际测试。
10. 保证 Chrome、Safari 的兼容性，特别注意 WebGPU 在不同版本中的实际支持差异。

## 十、验收标准

最终交付必须满足：

- 首页能够正常运行。
- 五个实验能够独立进入和退出。
- WebGPU 初始化成功。
- WGSL Shader 能正常编译。
- Compute Shader 能正常执行。
- 粒子效果可以交互。
- 流体效果可以交互。
- Shader 可以实时切换。
- 光影材质可以切换。
- 地形可以动态生成。
- 所有参数控制有效。
- 浏览器控制台没有未处理的错误。
- GPU 资源能够正确释放。
- 不支持 WebGPU 时能够显示友好的提示。

## 十一、开发执行方式

采用分阶段开发，禁止一次性生成全部代码。

第一阶段：
完成项目初始化、WebGPU 环境检测、首页、基础 GPU 渲染框架。

第二阶段：
完成 GPU Particle Universe。

第三阶段：
完成 GPU Fluid Simulation。

第四阶段：
完成 WGSL Shader Playground。

第五阶段：
完成 Real-time Lighting。

第六阶段：
完成 Procedural Terrain。

第七阶段：
统一 UI、交互、动画和性能优化。

第八阶段：
全面测试、修复 Bug、检查 GPU 资源释放和浏览器兼容性。

每个阶段完成后：
- 检查代码是否可以运行。
- 检查控制台错误。
- 检查实际 GPU 渲染结果。
- 检查交互是否有效。
- 不允许未完成当前阶段就进入下一阶段。

最终目标：交付一个真正运行在 WebGPU 上的高品质交互式 3D 实验室 Demo。