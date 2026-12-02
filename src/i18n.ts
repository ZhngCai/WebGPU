import { createI18n } from 'vue-i18n'

const saved = typeof localStorage === 'undefined' ? null : localStorage.getItem('webgpu-lab-locale')
const initial = saved === 'zh' || saved === 'en'
  ? saved
  : (typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en')

const en = {
  nav: { home: 'Home', experiments: 'Experiments', technology: 'Technology', about: 'About', spec: 'WebGPU / WGSL', primary: 'Primary', language: 'Language' },
  common: {
    openExperiment: 'Open experiment', study: 'STUDY', back: 'Experiment index', interfaceLive: 'INTERFACE / LIVE',
    sceneControls: 'Scene controls', parameters: 'Parameters', pause: 'Pause', resume: 'Resume', reset: 'Reset',
    fullscreen: 'Enter fullscreen', exitFullscreen: 'Exit fullscreen', resetView: 'Reset view', preset: 'Scene preset',
    custom: 'Custom', sourceCoordinates: 'Source coordinates', structureFile: 'Structure file', selection: 'Selection',
    clickInspect: 'Click an atom or bond to inspect it.', loading: 'Initializing WebGPU', retry: 'Try again',
  },
  home: {
    tagline: 'An interactive graphics laboratory', intro: 'Real-time Graphics / GPU Computing / Interactive Experiences',
    enter: 'Enter the Lab', behind: 'Behind the graphics', fieldStudy: 'FIELD STUDY / 00', live: 'LIVE ON WEBGPU',
    fig: 'FIG 00. ORBITAL FIELD', move: 'MOVE TO INTERACT', lab: 'THE LAB', index: 'EXPERIMENT INDEX',
    realtime: 'REAL TIME ON DEVICE', advancedEyebrow: '06–11 / Advanced studies', advancedTitle: 'From molecules to galaxies.',
    viewAll: 'View all studies',
  },
  catalog: { eyebrow: 'Experiment index', title: 'Experiments.', intro: 'Hands-on studies in simulation, materials, light, and procedural worlds.', studies: 'STUDIES', native: 'NATIVE WEBGPU / WGSL' },
  info: {
    technologyEyebrow: 'Lab notes / Engine', aboutEyebrow: 'Lab notes / About',
    technologyTitle: 'Under the hood.', aboutTitle: 'Curiosity, rendered.',
    technologyIntro: 'Native WebGPU, programmable WGSL shaders, and a browser that can talk directly to your graphics device.',
    aboutIntro: 'WebGPU Lab is a collection of interactive studies in what a GPU can do. Take control of each scene and see how the system responds.',
    browse: 'Browse experiments', compute: 'Compute', computeTitle: 'Parallel simulation',
    computeText: 'Compute shaders keep the state of each simulation on the GPU. Only control values travel from the CPU each frame.',
    render: 'Render', renderTitle: 'Drawn in real time', renderText: 'Render pipelines read that state directly, producing a new image as you interact with the scene.',
    support: 'Support', supportTitle: 'Check the device', supportText: 'Use a browser with WebGPU enabled, on HTTPS or localhost. The lab checks for an adapter and device instead of assuming support from the browser name.',
    geo: 'Geospatial', geoTitle: 'Real data, visible gaps', geoText: 'Study 10 uses OpenStreetMap via OpenFreeMap, DataV district polygons converted from GCJ-02 to WGS84, and a real DEM. Missing building names and POI contact fields are labelled instead of invented.',
  },
  gpu: {
    unavailable: 'WebGPU is not available', failed: 'WebGPU could not start',
    help: 'Use a browser and device with WebGPU enabled, with hardware acceleration on, over HTTPS or localhost.',
    retry: 'Try again', initializing: 'Initializing WebGPU',
  },
  shenzhen: {
    brand: 'SHENZHEN DIGITAL TWIN', subtitle: 'OPEN GEODATA · WGS84 · STUDY 10',
    search: 'Search a real road, place or shop…', searchAria: 'Search Shenzhen roads, places and shops',
    loadingIndex: 'Loading the real-data search index…', noResults: 'No matching records in the bundled OSM/DataV index. Coverage may be incomplete.',
    examples: 'Try “深圳市儿童医院”, “星巴克”, “华强北” or a road name.',
    day: 'Switch to day', night: 'Switch to night', pause: 'Pause animation', resume: 'Resume animation', reset: 'Reset map view',
    zoomIn: 'Zoom in', zoomOut: 'Zoom out', focusSelected: 'Focus selected object', fullscreen: 'Enter fullscreen', exitFullscreen: 'Exit fullscreen',
    adminAreas: 'Administrative areas', districts: '9 districts + Dapeng', layers: 'Map layers', poiCategories: 'POI categories',
    all: 'All', none: 'None', inspector: 'Inspector', selectedObject: 'Selected object', cityOverview: 'City overview',
    functionalZone: 'functional zone', districtBoundaries: 'District boundaries', streetBoundaries: 'Street boundaries',
    streetNote: 'OSM admin_level 8 lines', roads: 'Road network', buildings: 'Buildings', pois: 'Named POIs',
    water: 'Water & coastline', green: 'Parks & green space', terrain: 'Terrain (DEM)', labels: 'Map labels',
    heat: 'POI density heat', heatNote: 'city overview · aggregated counts, not footfall',
    dining: 'Dining', shopping: 'Shopping & malls', life: 'Life services', office: 'Office & business',
    education: 'Education', medical: 'Medical', public: 'Public facilities', other: 'Other',
    loadingTiles: 'loading tiles', city: 'city overview', buildingsCount: 'buildings', poisCount: 'POIs',
    tiles: 'tiles', mapHint: 'Drag to pan · right-drag to tilt · scroll to zoom',
    overviewText: 'This map is built from real open geodata. District polygons come from DataV GeoAtlas, converted from GCJ-02 to WGS84; roads, buildings, POIs, water and street-boundary lines come from OpenStreetMap via OpenFreeMap vector tiles; terrain is a real DEM.',
    mappedBuildings: 'Mapped buildings', namedPois: 'Named POIs', namedRoads: 'Named road segments', districtsCount: 'Districts',
    instruction: 'Click a district, a building footprint or a named POI. Search is limited to records present in the bundled index.',
    coverage: 'Data coverage & limits', sources: 'Sources', built: 'BUILT', loadingNotes: 'Loading source notes…',
    openOsm: 'Open coordinates in OpenStreetMap', layersTab: 'Layers', inspectorTab: 'Inspector',
    closeLayers: 'Close layers panel', closeInspector: 'Close inspector', mobilePanels: 'Map panels',
    phone: 'Phone', hours: 'Opening hours', address: 'Street address', notProvided: 'Not provided by the vector-tile source',
    selectedBuilding: 'OSM building footprint', sourceBuilding: 'Source', proceduralMaterial: 'Procedural estimate',
    searchResultTypes: { district: 'district', place: 'place', road: 'road', poi: 'poi' },
  },
  entries: {},
}

const zh = {
  nav: { home: '首页', experiments: '实验', technology: '技术', about: '关于', spec: 'WebGPU / WGSL', primary: '主导航', language: '语言' },
  common: {
    openExperiment: '打开实验', study: '研究', back: '实验索引', interfaceLive: '界面 / 实时',
    sceneControls: '场景控制', parameters: '参数', pause: '暂停', resume: '继续', reset: '重置',
    fullscreen: '进入全屏', exitFullscreen: '退出全屏', resetView: '重置视角', preset: '场景预设',
    custom: '自定义', sourceCoordinates: '源坐标', structureFile: '结构文件', selection: '选中信息',
    clickInspect: '点击原子或化学键查看信息。', loading: '正在初始化 WebGPU', retry: '重试',
  },
  home: {
    tagline: '交互式图形实验室', intro: '实时图形 / GPU 计算 / 交互体验',
    enter: '进入实验室', behind: '图形技术', fieldStudy: '现场研究 / 00', live: 'WEBGPU 实时运行',
    fig: '图 00. 轨道粒子场', move: '移动鼠标交互', lab: '实验室', index: '实验索引',
    realtime: '设备端实时渲染', advancedEyebrow: '06–11 / 进阶研究', advancedTitle: '从分子到星系。',
    viewAll: '查看全部研究',
  },
  catalog: { eyebrow: '实验索引', title: '实验。', intro: '关于模拟、材质、光照和程序化世界的动手研究。', studies: '项研究', native: '原生 WEBGPU / WGSL' },
  info: {
    technologyEyebrow: '实验室笔记 / 引擎', aboutEyebrow: '实验室笔记 / 关于',
    technologyTitle: '引擎之下。', aboutTitle: '好奇心，被渲染出来。',
    technologyIntro: '原生 WebGPU、可编程 WGSL 着色器，以及能直接与显卡对话的浏览器。',
    aboutIntro: 'WebGPU Lab 是一组探索 GPU 能力的交互研究。控制每个场景，观察系统如何响应。',
    browse: '浏览实验', compute: '计算', computeTitle: '并行模拟',
    computeText: '计算着色器把每个模拟的状态保留在 GPU 上，每帧只有控制值从 CPU 传入。',
    render: '渲染', renderTitle: '实时绘制', renderText: '渲染管线直接读取这些状态，在你交互时生成新画面。',
    support: '兼容', supportTitle: '检查设备', supportText: '使用启用 WebGPU 的浏览器，并通过 HTTPS 或 localhost 访问。实验室检查适配器和设备，而不是根据浏览器名称猜测。',
    geo: '地理空间', geoTitle: '真实数据，明确缺口', geoText: 'Study 10 使用 OpenStreetMap（经 OpenFreeMap）、从 GCJ-02 转换到 WGS84 的 DataV 行政区多边形，以及真实 DEM。缺失的建筑名称和 POI 联系字段会明确标注，不会编造。',
  },
  gpu: {
    unavailable: 'WebGPU 不可用', failed: 'WebGPU 无法启动',
    help: '请使用启用 WebGPU 且开启硬件加速的浏览器与设备，并通过 HTTPS 或 localhost 访问。',
    retry: '重试', initializing: '正在初始化 WebGPU',
  },
  shenzhen: {
    brand: '深圳城市数字孪生', subtitle: '开放地理数据 · WGS84 · 研究 10',
    search: '搜索真实道路、地点或商铺…', searchAria: '搜索深圳道路、地点和商铺',
    loadingIndex: '正在加载真实数据搜索索引…', noResults: '内置 OSM/DataV 索引中没有匹配记录，数据覆盖可能不完整。',
    examples: '试试“深圳市儿童医院”“星巴克”“华强北”或道路名称。',
    day: '切换到白天', night: '切换到夜晚', pause: '暂停动画', resume: '继续动画', reset: '重置地图视角',
    zoomIn: '放大', zoomOut: '缩小', focusSelected: '定位选中对象', fullscreen: '进入全屏', exitFullscreen: '退出全屏',
    adminAreas: '行政区', districts: '9 个行政区 + 大鹏', layers: '地图图层', poiCategories: 'POI 分类',
    all: '全部', none: '无', inspector: '信息面板', selectedObject: '选中对象', cityOverview: '城市概览',
    functionalZone: '功能区', districtBoundaries: '行政区边界', streetBoundaries: '街道边界',
    streetNote: 'OSM admin_level 8 边界线', roads: '道路网络', buildings: '建筑', pois: '有名称 POI',
    water: '水域与海岸线', green: '公园与绿地', terrain: '地形 (DEM)', labels: '地图标注',
    heat: 'POI 密度热力', heatNote: '仅城市概览 · 聚合计数，非客流',
    dining: '餐饮', shopping: '购物与商场', life: '生活服务', office: '办公与商业',
    education: '教育', medical: '医疗', public: '公共设施', other: '其他',
    loadingTiles: '加载瓦片', city: '城市概览', buildingsCount: '栋建筑', poisCount: '个 POI',
    tiles: '瓦片', mapHint: '拖动平移 · 右键拖动倾斜 · 滚轮缩放',
    overviewText: '地图基于真实开放地理数据构建。行政区多边形来自 DataV GeoAtlas，已从 GCJ-02 转换到 WGS84；道路、建筑、POI、水域和街道边界线来自 OpenStreetMap（经 OpenFreeMap 矢量瓦片）；地形为真实 DEM。',
    mappedBuildings: '已测绘建筑', namedPois: '有名称 POI', namedRoads: '有名称道路段', districtsCount: '行政区',
    instruction: '点击行政区、建筑轮廓或有名称 POI。搜索仅覆盖内置索引中真实存在的记录。',
    coverage: '数据覆盖与限制', sources: '数据来源', built: '构建时间', loadingNotes: '正在加载数据说明…',
    openOsm: '在 OpenStreetMap 中查看坐标', layersTab: '图层', inspectorTab: '信息',
    closeLayers: '关闭图层面板', closeInspector: '关闭信息面板', mobilePanels: '地图面板',
    phone: '电话', hours: '营业时间', address: '街道地址', notProvided: '矢量瓦片来源未提供',
    selectedBuilding: 'OSM 建筑轮廓', sourceBuilding: '来源', proceduralMaterial: '程序化估算',
    searchResultTypes: { district: '行政区', place: '地点', road: '道路', poi: 'POI' },
  },
  entries: {
    particles: {
      title: 'GPU 粒子宇宙', category: '并行模拟',
      description: '塑造由最多一百万粒子组成的星系。拉出轨道形状，或点击使其爆散。',
      gesture: '移动鼠标吸引 · 点击或轻触爆散',
      controls: { palette: '颜色主题', layout: '粒子分布', speed: '模拟速度', budget: '粒子数量', adaptive: '自适应密度' },
      hints: { adaptive: '把粒子数量作为上限，并按设备性能缩放。' },
    },
    fluid: {
      title: 'GPU 流体模拟', category: '速度场',
      description: '让墨水穿过在 GPU 上求解速度与压力的流体。松手后，水流仍会继续运动。',
      gesture: '在画面上拖动以搅拌并注入墨水', action: '清除墨水',
      controls: { palette: '墨水主题', speed: '流体速度', brush: '笔刷半径', emitter: '墨水发射器' },
      hints: { emitter: '添加一对移动的墨水来源。' },
    },
    shader: {
      title: 'WGSL 着色器实验场', category: '可编程表面',
      description: '把噪声、发光等高线和薄膜色应用到 3D 形体。每个预设运行不同的 WGSL 片元着色器。',
      gesture: '拖动环绕 · 滚轮缩放',
      controls: { preset: '着色器预设', frequency: '图案频率', speed: '动画速率', deform: '表面形变' },
      hints: { deform: '使用 WGSL 噪声位移网格顶点。' },
    },
    lighting: {
      title: '实时光照', category: '光照与材质',
      description: '在移动光源下比较金属、玻璃和哑光陶瓷。阴影贴图决定三个物体如何投射阴影。',
      gesture: '拖动环绕 · 滚轮缩放',
      controls: { material: '材质', sun: '方向光', point: '点光源', shadow: '投射阴影', motion: '动画光源' },
    },
    terrain: {
      title: '程序化地形', category: '生成式景观',
      description: '从 GPU 高度场生成岛屿。改变山体起伏、显示等高线，或生成新种子。',
      gesture: '拖动环绕 · 滚轮缩放', action: '重新生成地形',
      controls: { palette: '地形色板', height: '高度缩放', frequency: '噪声频率', contours: '等高线' },
      hints: { contours: '在生成表面叠加高程带。' },
    },
    'black-hole': {
      title: '黑洞引力场', category: '引力光学',
      description: '跟随弯曲光线穿过旋转吸积盘，观察尘埃轨道向事件视界旋入。',
      gesture: '拖动环绕 · 滚轮缩放',
      controls: { radius: '事件视界半径', gravity: '引力', disk: '吸积盘半径', speed: '吸积盘转速', count: '尘埃粒子', stars: '星光亮度', lens: '引力透镜强度', palette: '吸积盘色板' },
    },
    molecular: {
      title: '分子结构可视化', category: '结构科学',
      description: '查看来自 PubChem 的分子几何和 Protein Data Bank 的两个实验结构。',
      gesture: '拖动环绕 · 滚轮缩放 · 点击查看',
      controls: { molecule: '分子', mode: '显示模式', atomSize: '原子大小', bondWidth: '化学键宽度', rotation: '旋转速度', scale: '分子缩放', hidden: '隐藏元素', hydrogen: '显示氢原子', bonds: '显示化学键', labels: '显示元素标签', spin: '自动旋转' },
    },
    'ray-tracing': {
      title: '实时光线追踪', category: '光传输',
      description: '用三种方式渲染同一个工作室：光栅化网格、镜面光线和渐进式间接光。',
      gesture: '拖动环绕 · 滚轮缩放',
      controls: { mode: '渲染模式', material: '主材质', bounces: '光线反弹', samples: '每像素采样', roughness: '粗糙度', metallic: '金属度', ior: '折射率', reflection: '反射强度', shadow: '阴影质量', ao: '环境遮蔽', resolution: '渲染分辨率', motion: '动画光源' },
    },
    galaxy: {
      title: '星系生成器', category: '程序化天文',
      description: '在 GPU 上生成恒星群，再塑造旋臂、尘埃带和明亮核心。',
      gesture: '拖动环绕 · 滚轮缩放 · 移动视差',
      controls: { type: '星系类型', count: '恒星数量', arms: '旋臂数量', radius: '星系半径', density: '核心密度', rotation: '旋转速度', scatter: '随机程度', size: '恒星大小', nebula: '星云强度', palette: '颜色主题', seed: '随机种子' },
    },
    shenzhen: {
      title: '深圳城市数字孪生', category: '地理空间系统',
      description: '通过真实 OSM 道路、建筑和 POI，DataV 行政区边界和真实 DEM，探索深圳。',
      gesture: '拖动平移 · 右键倾斜 · 滚轮缩放 · 点击查看',
    },
    kexing: {
      title: '科兴科学园', category: '建筑数字孪生',
      description: '查看深圳科兴科学园公开测绘轮廓，并在独立演示楼层体验室内漫游。',
    },
  },
}

export const i18n = createI18n({
  legacy: false,
  locale: initial,
  fallbackLocale: 'en',
  messages: { en, zh },
})

export function setLocale(locale: 'zh' | 'en') {
  i18n.global.locale.value = locale
  localStorage.setItem('webgpu-lab-locale', locale)
  document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en'
}

if (typeof document !== 'undefined') document.documentElement.lang = initial === 'zh' ? 'zh-CN' : 'en'
