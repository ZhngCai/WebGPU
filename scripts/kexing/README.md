# 科兴科学园：授权几何导入

默认不发布任何真实楼层或房间。`public/kexing/models/index.json` 为空；它只用于注册经过授权、脱敏和坐标复核的发布版本。原始 IFC/CAD、非公开平面图、包含人员/工位或安全设施信息的构件数据不得放到 `public/`。`--approved` 是操作者的授权确认，不是自动脱敏或权限控制。

## 转换与复核

离线工具使用 IfcOpenShell 和 trimesh，运行时无 IFC WASM 或第三方 BIM API 依赖。先建立独立的 Python 3.9+ 环境：

```sh
python3 -m venv /tmp/kexing-tools
/tmp/kexing-tools/bin/pip install -r scripts/kexing/requirements.txt
/tmp/kexing-tools/bin/python scripts/kexing/import_model.py --help
```

转换时输入以下**已核实**的值，不使用任意缩放或居中：

- `--building`：`campus.json` 中对应的 `way/<ID>`，不是估算楼栋编号。
- `--anchor LON LAT`：源坐标原点对应的 WGS84 经纬度；`--datum`：该原点相对查看器垂直基准的米制高程。
- `--source-origin X Y Z`：源坐标中的同一控制点，以转换成米后的源轴为准；`--yaw`：配准角，从模型 +X 向 +Z 为正。
- `--accuracy A|B|C`、`--source`、`--updated`：经审核的资料等级、可公开的来源和资料日期。`--source-url` 可加公开引用链接。
- `--version` 与 `--out`：新版本号及全新的审核目录，工具不会覆盖已有版本目录。多建筑 IFC 用 `--ifc-building` 指定原始 `GlobalId`。

IFC 使用 IfcOpenShell 的米制世界坐标（源 Z 轴向上），按原始建筑、楼层和构件关系组织三角网格。解析已有实体的空间边界和标高、墙体、门、窗、楼梯及电梯几何，不根据层数补造任何楼层。不能可靠抽取底部轮廓的房间不显示为 2D 空间。`--properties-out` 可在**私有目录**写出 IFC 属性集，供审核与原文件追溯；属性文件不属于发布包。

复核源文件与输出的轴方向、尺度、校准点、楼层顺序、构件数和脱敏结果后，将审核通过的目录部署到 `public/kexing/models/<OSM 数字 ID>/<版本>/`，并在 `index.json` 的 `models` 数组中加入对应的 `{"buildingId":"way/<OSM 数字 ID>","version":"<版本>"}`。查看器会在选中对应 OSM 轮廓时列出版本。它核对版本、包尺寸及建筑范围，按选中的楼层请求 `.f32`，支持同时叠加最多三层、按 ID 或类型筛选并隐藏构件。切回公开园区或演示时释放这些构件的 GPU 缓冲，不会请求未选中的模型包。

## 支持范围

- 直接转换：IFC、静态 GLB/glTF 三角网格、OBJ。GLB/glTF 使用规范自带的米制 Y-up；OBJ 必须显式提供 `--scale`，Z-up 输入还需 `--z-up`。
- 预处理后导入：FBX 可用 Blender 转成静态 GLB；3D Tiles 要先从**授权**数据中提取所需瓦片，应用瓦片变换并配准，再导出 GLB；LAS/LAZ/E57 需要用 PDAL、CloudCompare 等重建审定网格；DWG/DXF 由 CAD/BIM 工具转换为 IFC 或 GLB。本站不直接解码这些原文件，也不内置点云/3D Tiles 流式浏览器。
- 发布包保留三角面、法线、基础材质参数和构件索引，不是可逆的 IFC/GLB 原件。原始材质纹理、压缩扩展、动画暂不进入 WebGPU 包。单包上限 32 MiB，超限须在审定源文件中分层或简化后重新导入。
- 发布格式没有默认通行授权。楼梯、电梯、门洞的几何不是通行关系；未提供可审定的连接和碰撞资料前，真实模型只可查看，不能漫游。当前的实际碰撞与连续室内外通行只应用于独立的 D 级演示。
