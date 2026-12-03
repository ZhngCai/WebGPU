# 科兴科学园：资料采集、转换与验证

目标是**南山区科苑路**项目，不是前海或其他同名园区。当前无可合法再发布的真实竣工模型、授权点云或室内资料；`public/kexing/models/index.json` 保持空目录。运营方发布的一期/二期参数仅为参考，不能充当指定楼栋的实测基准。来源及排除原因见 `src/experiments/kexing/evidence.json` 和页面「数据与证据」。

## 1. 发现及下载

```sh
python3 scripts/kexing/acquire.py discover
```

默认输出中英文搜索计划和已核查清单，不联网、不下载。`discover --live` 仅在有合法的 `BRAVE_SEARCH_API_KEY` 时调用官方 Brave Search API；结果全部进入待人工审核，不会自动进入下载或发布目录。没有授权、收到 401/402/403 等状态或遇到重定向时停止，不提交登录凭据、不支付，也不寻找绕过方式。

审核人员在私有目录为每个**具体文件版本**保存 `review.json`：

- `schema: 1`、`site: "kexing-nanshan"`、`buildingId`：来自 `campus.json` 的具名 `way/<ID>`，不靠标题推断匹配；多栋 IFC 另用 `--ifc-building` 绑定原始 GlobalId。
- `format`：`ifc` / `glb` / `gltf` / `obj`；`kind`：`as-built-bim` / `survey` / `drawing` / `mesh`。不能把网格登记成竣工 BIM，也不能把设计状态登记成现状。
- `name`、`url`、`license`、`licenseUrl`、`updated`、`version`：可发布的来源、HTTPS 原始页面和许可链接、来源日期（`YYYY-MM-DD`）及唯一版本。不写签名查询或私有链接。`identityEvidence`、`authorizationEvidence` 是留在私有审核文件里的身份和授权证据。
- `bytes`、`sha256`：逐文件核对的大小和摘要。`access` 为 `open`、`authorized-local` 或 `manual`。自动下载还需 `allowDownload: true` 与已经人工查验、扩展名匹配的 `downloadUrl`；生成衍生发布包还需 `allowPublication: true`。
- `registration`: `{ "anchor": [经度, 纬度], "datum": 查看器高程, "originM": [X, Y, Z], "yaw": 角度, "evidence": "控制点、坐标系及垂直基准来源" }`。原点使用源轴下已换算为米的同一个控制点；先减原点，再转到 Y-up，再从 +X 向 +Z 正向旋转。不得靠目测拖放、拉伸或猜测坐标。

```sh
python3 scripts/kexing/acquire.py download --review "$PRIVATE/review.json" --storage "$PRIVATE/downloads" --scan
```

下载器只请求直接文件，校验扩展、大小、摘要和格式预检，记录进度及有限次瞬断重试；源文件与 `receipt.json` 都保存在私有隔离目录。`--scan` 要求 ClamAV 成功运行；不传时明确记录 `not-run`，校验和不代替病毒检测。仅接受已授权的文件；这些校验不能代替身份、权利、内容和脱敏审核。需要登录、付款、人工授权、或未开放下载的资料应由权利方另行提供，不把无法下载的资料替换为相似建筑。

## 2. 离线转换及审计

在独立 Python 3.10+ 环境安装 `requirements.txt`。站点运行时不需要 Python、IFC WASM 或第三方 BIM API。

```sh
python3 -m venv /tmp/kexing-tools
/tmp/kexing-tools/bin/pip install -r scripts/kexing/requirements.txt
/tmp/kexing-tools/bin/python scripts/kexing/import_model.py "$PRIVATE/source.ifc" \
  --review "$PRIVATE/review.json" --out "$PRIVATE/stage/r1" \
  --audit-out "$PRIVATE/audit-r1.json" --accuracy A --approved
```

`--accuracy A|B|C` 表示资料等级，不是测量精度。导入目录与审计文件必须是新路径，且不在 `public/`、`dist/` 或彼此内部。`--approved` 是授权和脱敏的人工确认，**不做自动脱敏**：发版前逐项检查几何、贴图、房间名称、测量来源和版本信息。原文件、原始属性、关联、控制点、实景照片、点云和人员/安防信息都不发布。

- IFC 单位以项目定义为准；几何由 IfcOpenShell 以世界坐标提取。私有审计按 IFC GlobalId 保存建筑、楼层、空间、构件的原始实体记录、Pset/Qto、放置矩阵、材质引用、楼层/空间归属与原始关系；可用 STEP 编号回查原文件。报告分开列出来源与可渲染的覆盖、缺失标高或不能提取的轮廓，不根据层数生成室内。下一层标高间距不是房间净高。
- GLB/glTF 接受静态自包含核心 2.0 三角网格，保留原节点变换、UV、源法线和核心材质。只支持 `TEXCOORD_0` 和 Repeat 环绕，动画、蒙皮、顶点颜色、外链资产或扩展需先在授权的原始工具里烘焙或重导出。OBJ 限几何，不加载外置 MTL；必须提供已审核的 `--scale`，源 Z-up 时加 `--z-up`。
- IFC 查看器可用原有表面颜色和透明度；未转换的 IFC 纹理引用留于审计。经授权的自包含 GLB/glTF 可带 Base Color、Normal、Metallic/Roughness、AO 与 Emissive；含剪裁或混合透明度。查看器生成 Mipmap，使用各向异性过滤。环境光、材质缺省值和透明片排序是渲染近似，不是实测材质或光照；未支持位移、真实折射或 KTX2/Basis 压缩运行时。
- RVT/DWG/DXF 优先从原工具导出 IFC，缺少 BIM 的 CAD 只能导出标明来源的网格；FBX/SKP/3D Tiles 先在授权的工具中预处理成静态 GLB，瓦片保持原始变换。RCP/RCS/E57/LAS/LAZ 先按权限导出/裁剪为已核查的网格或测量用 XYZ；网页不会解码这些原件。

## 3. 尺寸及点云对比

`--measurements` 接受经审核、可发布的 JSON。根对象填写 `buildingId`、`version`、`measurements`；每条数据填写：

- `scope` 为 `building` 或源楼层、房间、构件 ID；`metric` 为 `extentX/Y/Z`（分别写完整键名、与模型同轴包围范围）、`storeyCount`、`elevation`、`nextStoreySpacing`、`height`、`overallWidth`、`overallHeight` 或 `wallThickness`。最后三项仅在源 IFC 有对应的明示定义时比较。不用包围盒的最小边估算墙厚。
- `value`、`unit`（`m`/`cm`/`mm` 或 `count`）、`source`、`date`、`method` 与可选 `url`。核对测量对象、轴、垂直基准、量测定义及数据时间。测量基准用模型局部坐标（不加查看器的 `datum`）。
- `reference: "as-built-measurement"` 仅用于对得上的授权现状测量；运营方分期、OSM、宣传页或未核实的资料使用 `"reference-only"`。没有配对值或仅参考时，报告明确写未验证，不计算误差。有效配对报告绝对误差及相对误差，基准为零时相对误差不定义。没有自行设合格阈值。

要比对授权点云，另安装 `rtree>=1.3,<2` 和 `scipy>=1.13,<2`。`--scan-comparison` 的私有 JSON 填写 `buildingId`、`version`、`scope`（可选，默认整栋，也可指定可渲染构件）、`publishSummary: true`、`authorizationEvidence`、`source`、`url`、`license`、`date`、`method`、`unit`、`points`（三列、无表头的本地 XYZ CSV 文件）和该 CSV 的 `sha256`。`pairs` 每项为 `{ "scan": [X,Y,Z], "model": [X,Y,Z], "use": "fit" }` 或 `"check"`：至少三个不同且非共线的拟合点，以及独立检查点。`model` 点使用配准到 WGS84 平移**之前**的发布包米制轴。用刚体旋转和平移，不拟合尺寸；按模型原始三角面报告样本到表面的平均、P95、最大距离，独立报告检查点 RMSE。这不是全建筑精度验收；采样、遮挡、未配对立面和实际改造均需单独核查。

## 4. 部署及使用

确认审计、坐标、质量报告和脱敏结果后，只发布 `stage` 中通过审核的一个版本到 `public/kexing/models/<OSM 数字 ID>/<版本>/`，在索引 `models` 数组填入 `{"buildingId":"way/<OSM 数字 ID>","version":"<版本>"}`。新包采用 manifest schema 2；旧实验包须用审核后的原件重导出。几何按楼层拆成最多 8 MiB 的可校验块，最多叠加三层，运行时按选区加载、视锥剔除；纹理只为该选区加载，切换选区或关闭材质时释放显存。源几何、材质、家具和独立 D 级演示分别标识。

点击三维构件或构件索引可核对 ID，在私有审计里查询原始 IFC 属性。照片对比仅在浏览器内进行，手动调节画面和相机；全景以平面参考显示。可导出差异笔记和查看器视角，不包含图片本身，不自动改变尺寸验证状态。没有授权、可验证的通行数据时，发布的真实模型仅供检视和剖切；楼梯、电梯、门洞几何不构成允许通行的证据。

离线回归：`python -m unittest discover -s tests -p test_kexing_pipeline.py`；未安装点云可选依赖时仅跳过扫描用例。Web 端回归：`npm run build && LAB_PREVIEW=1 npm test`。
