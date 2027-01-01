# OXS-Format v1.0 完整标准与检查规则

本页分两部分：前面是数据标准，后面是提交前检查的每条规则。只想快速了解，看[简单版](precheck.html#format)就够了。

## 分级要求 {#levels}

为兼顾轻量级基准（如基础单臂操作）与高复杂度多模态数据集，OXS-Format v1.0 定义三级合规标准，且满足 **Level 0 ⊂ Level 1 ⊂ Level 2** 的严格超集兼容关系（**默认参与数据集均为 Level 1 起步**）：

| 合规等级 | 适用场景 | 必选文件与模块 | 可选扩展模块（均属 L2，不强求） |
| :--- | :--- | :--- | :--- |
| **Level 0：仅元数据索引** *(暂保留占位)*<br>(`closed_metadata_only`) | 暂保留，不做进一步细化设计；仅用于未来极少数纯闭源索引场景 | `meta/dataset_card.json`<br>`meta/episode_metadata.json`<br>`meta/tasks.parquet`（或 `.jsonl`） | — |
| **Level 1：核心轨迹合规** *(默认基准)*<br>(`core_compliant`) | 所有参与 OXS 平台数据集的**默认最低入库标准** | Level 0 全部文件 +<br>`meta/episodes/`（基础轨迹索引）<br>`data/`（分片 Parquet：仅常规观测与动作）<br>`videos/`（若含视觉模态，分片 MP4） | — |
| **Level 2：高阶仿真合规**<br>(`full_sim_compliant`) | 支持跨引擎重放、触觉/多模态预训练、R2S2R 与细粒度评测的数据集 | Level 1 全部文件 + 至少包含右侧任意 1 项标准扩展模块 | 触觉与力觉 (`tactile_spec`)、仿真特权信息 (`observation.privileged.*`)、轨迹谱系 (`lineage`)、细粒度标注 (`annotations/`)、复现与 R2S2R 资产清单 (`extensions/assets/`) |

**数据集许可。** Level 1 和 Level 2 的数据集必须在 `meta/dataset_card.json` 中将 [`license`](#card) 设为 `"CC-BY-NC-4.0"`。Level 0 仅作预留，暂不定义许可要求。

> **核心概念速览**：
> * **轨迹谱系 (`lineage`)**：记录“哪几条轨迹是亲戚关系”（如同一条动作换背景重渲染、反事实指令对照、成功 vs 失败纠偏），用于防止训练/测试切分时发生数据泄露。**属于 L2 可选**。
> * **细粒度标注 (`annotations/`)**：在整条轨迹的一句话指令之外，按时间段切分子任务、标注画面物体框（BBox）/抓取点或附带多轮对话。**属于 L2 可选**。
> * **仿真特权信息 (`observation.privileged.*`)**：只有仿真器“上帝视角”能直接读出、但真机传感器无法直接测得的真值（如物体精确 6D 位姿、碰撞接触对），单独分域存放以防策略训练作弊。**属于 L2 可选**。


## 文件夹与存储 {#storage}

为避免单轨迹单文件在数万/数十万条仿真轨迹下引发的碎文件 I/O 瓶颈，OXS-Format v1.0 底层直接对齐 **LeRobot v3.0 的合并分片存储架构（Sharded Parquet + Sharded MP4）**，将多条轨迹合并打包进大文件分片中，并通过 `meta/episodes/` 中的帧偏移/时间戳进行高效随机索引。

```text
dataset_root/
├── meta/
│   ├── dataset_card.json             # [L0 必选] 全局元数据、后台治理字段、引擎版本与宏观统计
│   ├── episode_metadata.json         # [L0 必选] 本体拓扑、控制映射、相机与触觉传感器基线规格
│   ├── tasks.parquet                 # [L0 必选] 任务定义、多语言指令、子技能图谱（兼容 tasks.jsonl）
│   ├── episodes/                     # [L1 必选] 轨迹级分片索引（L1 仅需基础字段；谱系/验真/R2S2R 为 L2 可选）
│   │   └── chunk-000/
│   │       └── file-000.parquet
│   ├── annotations/                  # [L2 可选] 细粒度过程标注
│   │   ├── subtasks.parquet          # 子任务起止帧与标签
│   │   ├── visual_prompts.parquet    # 2D/3D BBox、操作点、轨迹投影
│   │   └── dialogues.parquet         # 多轮对话 / CoT / RUA 推理链
│   └── tactile_refs/                 # [L2 可选] 触觉传感器的参考图和触点布局
├── data/
│   └── chunk-000/
│       ├── file-000.parquet          # [L1 必选] 多轨迹合并分片：时间对齐的状态、动作（L2 可含特权信息与低维触觉）
│       └── ...
├── videos/
│   └── observation.images.exterior_front/
│       └── chunk-000/
│           └── file-000.mp4          # [L1 视觉必选] 多轨迹合并分片 MP4（按时间戳索引）
└── arrays/                           # [L2 可选] 仅用于高频非对齐触觉流、16-bit 深度图或大规模点云
    └── observation.pointcloud.scene/
        └── chunk-000/
            └── file-000.zarr
└── extensions/                       # [L2 可选] 只用于复现场景，训练时不读取
    └── assets/
        ├── asset_manifest.json       # 机器人 URDF/USD、场景、3DGS/Mesh 的本地路径或外部 URI，以及校验哈希
        └── sim_physics_params.json   # [R2S2R 可选] 辨识后的摩擦、质量、PD 增益、延迟
```

**训练只需要 `meta/`、`data/`、`videos/` 和 `arrays/`。** 原始录制、轨迹或视频的备份不要放进数据集，放在 `extensions/` 里会被检查拒绝。旧位置 `meta/assets/` 仍能读取，下次导出时请移过去，并同步更新轨迹索引里的 `sim_repro.asset_manifest`。

### asset_manifest.json {#assets}

里面是一个 `assets` 列表，至少一项。路径从数据集根目录写起，并且都在 `extensions/` 之内。

| 字段 | 是否必填 | 说明 |
| :--- | :--- | :--- |
| `asset_id` | 是 | 在文件内唯一 |
| `path` 或 `uri` | 二选一 | `extensions/` 里的文件，或外部地址（检查时不会访问） |
| `kind`、`version`、`license` | 否 | 文本。用 `kind: "scene"` 列出多个场景时，每条轨迹要在 `sim_repro.scene_id` 里写明用哪个 |
| `sha256` | 否 | 会与本地文件核对 |

轨迹使用 `sim_repro.asset_manifest` 指定的清单，没有指定时用 `extensions/assets/asset_manifest.json`。只放模型、不写清单也可以，但不算 Level 2 的扩展。

### 多模态存储选型表

| 模态类型 | 存储载体 | 编码 / 压缩 | 时间对齐机制 |
| :--- | :--- | :--- | :--- |
| **本体状态与动作** | 分片 Apache Parquet | Snappy / ZSTD | 主时钟 `timestamp` (秒) 与 `frame_index` |
| **仿真特权信息 (L2)** | 分片 Apache Parquet | Snappy / ZSTD | 与主状态同频硬对齐 |
| **RGB 视觉流** | 分片 MP4 | H.264 / H.265 / AV1 (CRF 18–23) | 按分片内时间戳 / `frame_index` 对齐 |
| **视触觉 (Optical Tactile)** | 分片 MP4 | H.264 (无损或近无损) | 按分片内时间戳 / `frame_index` 对齐 |
| **阵列触觉 (Array Tactile)** | Parquet 嵌套列 / Zarr | Fixed-Size List / Blosc | 同频嵌入或高频独立时间轴（两者均支持） |
| **外部力/力矩 (Force/Torque)** | 分片 Apache Parquet / Zarr | Snappy (`float32`) / Blosc | 主时钟对齐或高频独立时间轴（两者均支持） |
| **深度图 / 点云 (L2)** | Zarr / 16-bit 视频 | Blosc (LZ4 / ZSTD) | 与对应相机 RGB 关键帧同步 |

> **关于 Zarr 格式的说明**：Zarr 是专为高维数组（3D 点云、16-bit 深度图、1000 Hz 高频波形）设计的开源分块压缩格式，被 **Diffusion Policy、UMI、3D Diffusion Policy (DP3)** 广泛采用。在 OXS 中，**常规数据集完全不需要用到 Zarr**（仅用 Parquet + MP4 即可），Zarr 仅作为高频触觉或点云数据的 L2 可选容器。

## dataset_card.json：数据集信息 {#card}

本文件直接映射 `open-x-simulation.com` 后台表单，避免团队二次填报，并实现**物理引擎与渲染引擎解耦**。

### 核心字段定义

[`stage`](#stage) · [`access_tier`](#access_tier) · [`domain_categories`](#domain_categories) · [`embodiment_types`](#embodiment_types) · [`generation_sources`](#generation_sources) · [`modalities_present`](#modalities_present)

| 字段名 | 类型 | 必选 | 规范说明 |
| :--- | :--- | :--- | :--- |
| `schema_version` | String | 是 | 固定为 `"OXS-Format-v1.0"` |
| `dataset_id` | String | 是 | 全局唯一 ID：`{affiliation_slug}/{dataset_slug}` |
| `submission_id` | String | 否 | OXS 平台后台提交流水号 |
| `display_name` | String | 是 | 数据集正式名称 |
| `affiliation` | String | 是 | 所属机构 / 实验室 / 企业 |
| `contact_email` | String | 是 | 维护者联系邮箱 |
| `submitter_account` | String | 否 | 提交账号标识（如 `"GitHub · lishanyqy"`） |
| `authors` | Array[Object] | 是 | 作者列表（1 到 5 位），每项含 `{name, email, openreview_id}` |
| `filed_at` / `updated_at` | String | 是 | 首次提交与更新时间（ISO-8601） |
| `license` | String | Level 1、Level 2 必填 | SPDX 许可标识固定为 `"CC-BY-NC-4.0"`，不随 `access_tier` 改变。Level 0 的许可要求暂不定义 |
| `physics_simulators` | Array[Object] | 是 | 物理引擎列表，如 `[{"name": "MuJoCo", "version": "3.2.0"}]` |
| `render_engines` | Array[Object] | 是 | 渲染引擎列表，如 `[{"name": "Isaac Sim", "version": "5.1"}]` |
| `compliance_level` | String | 是 | `"level_1"`（默认）, `"level_2"`（`"level_0"` 暂保留） |
| `statistics` | Object | 是 | `{total_episodes, total_frames, total_duration_hours, success_rate, modalities_present}` |
| `sim2real_benchmark` | Object | 否 | **[R2S2R 可选]** 真机迁移评测摘要（评测硬件、零样本/微调成功率、评测说明） |
| `extensions` | Object | 否 | 自定义的描述性元数据，例如采集批次。不能与标准字段重名，与根目录的 `extensions/` 无关 |

#### stage

| 字段名 | 类型 | 必选 | 规范说明 |
| :--- | :--- | :--- | :--- |
| `stage` | String | 是 | 流转阶段：`"1_eoi"`, `"2_schema_check"`, `"3_verified"`, `"deprecated"` |

#### access_tier

| 字段名 | 类型 | 必选 | 规范说明 |
| :--- | :--- | :--- | :--- |
| `access_tier` | String | 是 | 开放等级：`"open"`, `"gated"`, `"closed_metadata_only"`, `"commercial_api"` |

#### domain_categories

| 字段名 | 类型 | 必选 | 规范说明 |
| :--- | :--- | :--- | :--- |
| `domain_categories` | Array[String] | 是 | `"manipulation"`, `"locomanipulation"`, `"humanoid"`, `"dexterous"`, `"tactile"`, `"locomotion"`, `"navigation"`, `"real2sim"`, `"ego2sim"` |

#### embodiment_types

| 字段名 | 类型 | 必选 | 规范说明 |
| :--- | :--- | :--- | :--- |
| `embodiment_types` | Array[String] | 是 | `"single_arm"`, `"bimanual_arm"`, `"humanoid"`, `"mobile_manipulator"`, `"dexterous_hand"`, `"quadruped"` |


#### generation_sources

| 字段名 | 类型 | 必选 | 规范说明 |
| :--- | :--- | :--- | :--- |
| `generation_sources` | Array[String] | 是 | `"teleop"`, `"rl_policy"`, `"motion_planning"`, `"agent"`, `"real2sim"`, `"ego2sim"`, `"retargeted_human"` |

### modalities_present

字段路径为 `statistics.modalities_present`。

| 分类 | 标准枚举值 | 含义说明 |
| :--- | :--- | :--- |
| **视觉类** | `rgb` / `depth` / `pointcloud` / `segmentation` | 彩色视频 / 深度图 / 3D 点云 / 语义分割掩码 |
| **本体状态类** | `joint_pos` / `joint_vel` / `joint_torque` | 关节位置 / 关节角速度 / 关节内部力矩 |
| | `ee_pose` / `ee_vel` | 末端执行器 6D 位姿 / 末端速度 |
| | `base_vel` / `root_pose` | 移动底盘速度 / 人形浮动基座世界位姿 |
| | `imu` / `foot_contact` | 惯性测量单元（四元数+角速度+加速度） / 足端触地信号 |
| **触觉与力觉类** | `optical_tactile` | 光学视触觉图像（如 GelSight、DIGIT、TacTip） |
| | `array_tactile` | 阵列式压力分布矩阵（如 uSkin、Paxini、Sharpa） |
| | `force_torque` | 外部接触力/六维力矩（如腕部 F/T、指尖 3 维力、仿真接触合力） |
| **仿真与标注类** | `privileged_objects` / `privileged_contacts` | 仿真特权物体 6D 位姿与速度 / 精确碰撞接触对 |
| | `subtasks` / `visual_prompts` / `dialogues` | 子任务切分 / 2D-3D 视觉提示 / 多轮对话推理链 |

## episode_metadata.json：机器人与控制映射 {#robot}

全面对齐 RoboSandbox_API v2.0，通过 `robot_spec` 与 `control_mapping` 将逻辑控制空间与物理关节解耦。

### 强枚举标准部件词表 (`part`)

| 类别 | 标准 `part` 键名 | 物理含义与自由度说明 |
| :--- | :--- | :--- |
| **机械臂** | `arm`, `left_arm`, `right_arm` | 6–7 DoF 串联机械臂主体 |
| **夹爪** | `gripper`, `left_gripper`, `right_gripper` | 并联/连杆夹爪（强制区分 `joint_dim` 与 `control_dim`） |
| **灵巧手** | `hand`, `left_hand`, `right_hand` | 高自由度多指手（如 LinkerHand L20、Shadow Hand、Inspire Hand） |
| **躯干/头部/升降** | `torso`, `waist`, `pelvis`, `head`, `neck`, `lift` | 躯干、腰部、**骨盆 (`pelvis`，人形浮动基座中心)**、头部云台及**升降立柱 (`lift`)** |
| **下肢/底盘** | `left_leg`, `right_leg`, `base` | 双足下肢或轮式移动底盘 |
| **人手/动捕** | `human_body`, `human_left_hand`, `human_right_hand` | 用于 Ego2Sim / 人手-机器人配对数据的动捕骨架 |

### 为什么 `joint_dim` 和 `control_dim` 可能不同？

* **`joint_dim`**：该部件在物理上拥有/反馈的状态关节维度（例如二指夹爪有左右 2 个指节编码器，为 `2`；欠驱动灵巧手有 20 个弯曲关节，为 `20`；人形骨盆 `pelvis` 有 7 维世界位姿，为 `7`）。
* **`control_dim`**：该部件在动作控制端接收的独立驱动指令维度（例如二指夹爪只需 1 个开合指令联动两指，为 `1`；欠驱动灵巧手只有 16 个主动电机，为 `16`；人形骨盆无法直接施加外部推力驱动，为 `0`）。

### `parts` 与 `control_mapping` 的严格对齐规则

1. **1 对多关系**：`robot_spec.parts` 声明“机器人硬件上长了哪些部件”（每个部件 1 项）；`control_mapping` 声明“Parquet 数据表里实际录了哪些列”（同一个 `part` 可对应多条记录，如同时录 `joint_pos` 和 `ee_pose`）。
2. **完备性校验**：`control_mapping` 引用的每个 `part` 必须在 `robot_spec.parts` 中注册；`robot_spec.parts` 中声明的每个部件在 `control_mapping` 中至少须有 1 条映射记录。
3. **逻辑路径规则（去掉前缀）**：`control_mapping[].path` 统一写为逻辑路径 **`{part}.{field}`**（严禁硬编码 `action.` 或 `observation.state.` 前缀）：
   * 当 `in_state: true` 时，对应 Parquet 中的 **`observation.state.{path}`** 列；
   * 当 `in_action: true` 时，对应 Parquet 中的 **`action.{path}`** 列。
4. **状态与动作维度不同时必须拆条**：若某部件状态维度 ≠ 动作维度（如夹爪 2 维状态 vs 1 维动作，灵巧手 20 维状态 vs 16 维动作），必须在 `control_mapping` 中拆成两条独立记录（一条 `in_state: true, in_action: false`，一条 `in_state: false, in_action: true`），各自显式标明 `dim`。

## data/：逐帧数据 {#data}

### 强制物理与数学公理
1. **右手坐标系**：前向 +X、左向 +Y、天向 +Z。
2. **SI 国际单位制**：长度用米（m），角度用弧度（rad），力用牛顿（N），力矩用牛·米（N·m）。
3. **四元数顺序（强约束）**：全域强制实部在前 `[qw, qx, qy, qz]`（`wxyz`），严禁 `xyzw`；提交方须在导出时完成转换，规范不做混用兼容。
4. **夹爪归一化方向**：当 `unit` 为 `"normalized"` 时，1.0 代表完全张开，0.0 代表完全闭合。

### Parquet 命名空间隔离

```text
# 时间与索引列（L1 必选）
episode_index                                     # int64
frame_index                                       # int64
timestamp                                         # float64 (秒，相对轨迹起点)

# 常规本体观测（L1 必选，策略推理可见，由 control_mapping[in_state=true] 生成）
observation.state.{part}.{field}                  # 例: observation.state.left_arm.joint_pos (float32[7])
                                                  # 例: observation.state.pelvis.root_pose (float32[7])

# 动作指令（L1 必选，由 control_mapping[in_action=true] 生成，与 take_action_chunk() 对齐）
action.{part}.{field}                             # 例: action.left_arm.ee_pose (float32[7])

# 仿真特权信息（L2 可选，训练时按需屏蔽）
observation.privileged.objects.{obj_id}.pose      # float32[7] (物体 6D 位姿)
observation.privileged.objects.{obj_id}.vel       # float32[6] (物体线/角速度)
observation.privileged.contact_labels             # list<struct{body_a, body_b, force_norm}>

# 步级奖励与终止信号（L1 推荐）
next.reward_source                                # float32 (源环境步级奖励)
next.done                                         # bool
next.is_success_step                              # bool
```

对于 Action Chunking 模型（ACT / Diffusion Policy），离线轨迹以均匀步长每帧只记录一步动作，在线评测时再用滑动窗口把连续 K 步拼成动作块。

## meta/episodes/：轨迹索引 {#episodes}

### 轨迹级索引 (`meta/episodes/`) 逐键释义

| 字段 Key | 归属级别 | 中文含义与说明 |
| :--- | :--- | :--- |
| `episode_index` | **L1 必选** | 轨迹全局编号（从 0 递增的整数 ID） |
| `task_index` | **L1 必选** | 对应 `meta/tasks.parquet` 或 `meta/tasks.jsonl` 中的任务编号 |
| `length` | **L1 必选** | 该条轨迹的总帧数（步数） |
| `split` | **L1 必选** | 数据集切分标记：`train` / `val` / `test` |
| `videos/{相机目录}/chunk_index`、`file_index` | **含视频时必选** | 这条轨迹在哪个 MP4 分片里，如 `videos/observation.images.exterior_front/file_index` |
| `videos/{相机目录}/from_timestamp`、`to_timestamp` | **含视频时必选** | 这条轨迹在该 MP4 里的起止时间（秒），含起点、不含终点 |
| `dataset_from_index`、`dataset_to_index` | L1 推荐 | 这条轨迹在 `data/` 全部行中的起止行号，含起点、不含终点 |
| `generation_source` | **L1 推荐** | 生成方式：`teleop` / `rl_policy` / `motion_planning` / `real2sim` / `ego2sim` 等 |
| `verification.source_success` | **L1 推荐** | 提交方原始采集环境自报的“是否成功” |
| `eval_split_role` | L2 可选 | 评测泛化类型：`in_distribution` / `ood_visual` / `ood_object` / `zero_shot` |
| `controller_id` | L2 可选 | 底层控制器标识（如 `osc_pose_v2`、`wbc_pd_v3`） |
| `sim_repro.seed` / `scene_id` / `asset_manifest` | L2 可选 | 仿真复现锚点：随机种子、场景 ID、外部 3D 资产 URI 清单路径 |
| `real_source.*` | L2 可选 | **[R2S2R 专属]** 真机源数据集名、源轨迹 ID 及重建对齐误差 |
| `lineage.pair_group_id` | L2 可选 | 轨迹谱系配对组号：同组轨迹互为“亲戚”（切分集时应同进同出） |
| `lineage.variant_type` | L2 可选 | 变体类型强枚举：`primary` / `domain_randomized` / `counterfactual` / `failure` / `failure_recovery` / `human_paired` |
| `lineage.parent_episode_index` | L2 可选 | 父轨迹编号：标明该变体衍生自哪条原始轨迹 |
| `verification.return_source` | L2 可选 | 原始环境累计奖励总分 |
| `verification.replay_verified` / `replay_engine` | L2 可选 | 经独立仿真器重新回放验证是否成功及所用引擎版本（防假成功） |

## 相机 {#camera}

外层键名 `camera_id` 由提交方自定义（须与 `videos/` 下子目录名一致；新建数据集推荐语义化命名，如 `exterior_front`、`wrist_left`），每个相机对象内部字段规范如下：

| 字段名 | 类型 | 必选级别 | 规范说明 |
| :--- | :--- | :--- | :--- |
| `view_type` | `String` | **必选** | 视角语义强枚举：`"exterior"`（外部第三人称）、`"wrist"`（腕部/眼在手上）、`"ego"`（头部/第一人称）、`"body"`（躯干/底盘）、`"other"` |
| `mount_part` | `String` | **必选** | 全平台统一的挂载部位，复用[标准 `part` 词表](#robot)（如 `"left_arm"`、`"head"`、`"torso"`、`"base"`）；固定外部机位统一填 `"env"` |
| `resolution` | `Array[Int]` | **必选** | 图像分辨率 `[H, W]`（高 × 宽） |
| `fps` | `Number` | **必选** | 视频采样帧率（Hz） |
| `mount_link` | `String` | 条件必选 | 机器人自身 URDF / MJCF / USD 中的精确刚体连杆名（静态机位填 `"world"` 或 `"env"`）。**仅当提供静态 `extrinsics` 外参或需仿真器绑定连杆时必填，其余情况可选** |
| `intrinsics` | `Array[Array[Float]]` | 推荐 | 3 × 3 相机内参矩阵 `[[fx, 0, cx], [0, fy, cy], [0, 0, 1]]` |
| `extrinsics` | `Array[Array[Float]]` | 可选 | 4 × 4 齐次变换矩阵（相对 `mount_link`）；若相机每帧独立移动，改为在 Parquet 中记录 `observation.camera_pose.{camera_id}` |
| `depth_scale` | `Float` | 条件必选 | 仅含深度图时必填，表示整型深度像素值换算为米的比例系数（如 `0.001` 表示 1 mm） |


### 相机外参 (`extrinsics`) 统一约定与转换推荐
若数据集提供 `extrinsics`（或逐帧 `camera_pose`），必须严格遵守以下两条跨引擎公理：
1. **变换方向**：统一为 **`camera_to_mount`**（即相机坐标系在 `mount_link` / `world` 坐标系下的位姿矩阵）。
2. **相机局部坐标轴**：统一采用 **OpenCV 光学坐标系**（+X 向右、+Y 向下、+Z 沿镜头光轴向前）。
3. **推荐转换方式**：
   * 若源自 **Isaac Sim / Isaac Lab / MuJoCo / PyBullet** 等默认 OpenGL 相机坐标系（+X 右、+Y 上、−Z 前），只需将 4 × 4 外参矩阵**右乘翻转矩阵** `diag(1, -1, -1, 1)` 即可转换为 OpenCV 坐标系：`T_opencv = T_opengl · diag(1, -1, -1, 1)`。
   * 若源自 **Isaac Sim**，推荐直接调用 `camera.get_world_pose(camera_axes="ros")` 或 `camera_axes="opencv"` 原生接口获取；若使用 Python 脚本批处理，推荐使用 `scipy.spatial.transform.Rotation` 或 `pytransform3d` 统一完成矩阵组装与校验。

## 触觉与力觉 {#tactile}

### 触觉与力觉规范 (`tactile_spec.{sensor_id}`)

按**物理传感来源**明确划分：
* **关节内部力矩（`joint_torque`）**：由电机电流或关节扭矩传感器测得，归入**本体状态**（`observation.state.{part}.joint_torque`）。
* **外部接触力/六维力矩（如腕部 F/T、指尖 3 维力、仿真接触力）**：与 Open-X-Tactile 对齐，统一归入**广义触觉与力觉（`tactile_spec` 中的 `type: "state"`）**。

#### `tactile_spec.{sensor_id}` 字段定义表
外层键名 `sensor_id` 由提交方自定义（如 `gelsight_left_finger`、`wrist_ft_left`），每个传感器对象内部字段规范如下：

| 字段名 | 类型 | 必选级别 | 规范说明 |
| :--- | :--- | :--- | :--- |
| `type` | `String` | **必选** | 触觉/力觉大类强枚举：`"image"`（视触觉）、`"array"`（阵列压力）、`"state"`（外部力/力矩） |
| `sensor_model_id` | `String` | **必选** | 规范传感器注册表 ID（对齐 Open-X-Tactile，如 `"gelsight_mini"`、`"ati_axia80_m20"`、`"sharpa_tacmap_sim"`） |
| `mount_part` | `String` | **必选** | 全平台统一的挂载部位，复用[标准 `part` 词表](#robot)（如 `"left_gripper"`、`"right_hand"`、`"left_arm"`） |
| `mount_link` | `String` | 可选 | 机器人自身 URDF / MJCF 中的精确连杆名（仅需仿真绑定或计算局部变换时填写） |
| `resolution` / `fps` | `Array[Int]` / `Number` | 条件必选 | 仅 `type = "image"` 时必填：视触觉图像分辨率 `[H, W]` 与帧率 |
| `reference_image` | `String` | 推荐 | 适用于 `type = "image"`：无接触静息背景参考图路径（用于差分去底噪） |
| `shape` | `Array[Int]` | 条件必选 | 仅 `type = "array"` 或 `"state"` 时必填：单帧张量维度，如 `[H, W, 1]`、`[N_taxels, 3]`、`[6]` 或 `[1]` |
| `taxel_layout` | `String` | 可选 | 适用于 `type = "array"`：非共面触点 3D 坐标与受力法向定义文件路径 |
| `reference_link` / `unit` | `String` | 条件必选 | 仅 `type = "state"` 时必填：受力参考坐标系与物理单位（如 `"N_Nm"`、`"N"`） |
| `sampling_hz` | `Number` | 推荐 | 传感器原始采样频率（Hz，如 `500`） |
| `storage_mode` | `String` | 条件必选 | 高频传感器（原始频率 > 主控频率）时必填：`"parquet_downsampled"` 或 `"zarr_high_freq"`（两者均支持） |

#### 三类触觉模态速查表

| 模态类型 (`type`) | 张量形状 | 规范 `sensor_model_id` 示例 | 专属扩展字段 |
| :--- | :--- | :--- | :--- |
| **`image`** (视触觉) | `[H, W, 3]` | `gelsight_mini`, `digit`, `tactip`, `xense_wedge_r15` | `reference_image`（无接触静息参考图路径） |
| **`array`** (阵列压力) | `[H, W, 1]` 或 `[N_taxels, 3]` | `uskin_curved_hand`, `flexitac_12x32`, `paxini`, `sharpa_tacmap_sim` | `taxel_layout`（触点 3D 坐标与法向） |
| **`state`** (外部力/力矩) | `[6]` 或 `[1]` | `ati_axia80_m20`, `xarm_wrist_ft`, `isaac_physx_contact_force` | `reference_link`（受力参考系） |

### 异步多频采样策略（双模式均支持）
当触觉/力控采样率（如 500 Hz）高于主控/视觉频率（如 30 Hz）时，**规范同时支持以下两种落地方式**，由提交方按需选择并在 `storage_mode` 中显式声明：
1. **同步降采样嵌入 (`parquet_downsampled`)**：在主控步长内窗口聚合或取最近邻存入 Parquet。
2. **高频独立流 (`zarr_high_freq`)**：原始高频流存入 `arrays/.../file-*.zarr`，保留独立纳秒时间戳与主时钟对齐。

训练时按时间戳判断每次读数属于哪一步：恰好在下一条指令发出时采集的读数，归入下一步。例如指令 30 Hz、力传感器 500 Hz，同时开始记录，则 0 到 32 毫秒的 17 次读数属于第一步，34 毫秒的读数属于第二步。每步的读数数量可以不同。

### 检查工具能读取的 Zarr {#zarr}

Zarr v2 或 v3，规则分块，Blosc 压缩，不加 filter。只能沿第一个维度分块。

| 数据 | 文件夹 | 每个 `chunk-000/file-000.zarr` 里的数组 |
| :--- | :--- | :--- |
| **高频触觉和力觉** | `arrays/observation.tactile.{sensor_id}/` | `values`；`timestamp_ns`（64 位整数，在轨迹内递增）；多于一条轨迹时还要有 `episode_index` |
| **深度图** | `arrays/observation.depth.{camera_id}/` | `values`；`episode_index`；`frame_index`，与 `data/` 的行一一对应 |
| **点云** | `arrays/observation.pointcloud.{camera_id}/` | 同深度图；最后一维前三个是 x、y、z |

深度图也可以存成 16 位灰度视频，放在 `videos/observation.depth.{camera_id}/`（MP4、MKV 或 AVI）。高频流要写 `sampling_hz`。其他结构会得到 REVIEW。

## 完整模板 {#templates}

可以直接复制修改。模板 C 含深度图和独立 Zarr 流，存放方式见[检查工具能读取的 Zarr](#zarr)。

{{templates}}

## 提交前检查怎么判定 {#check}

检查由 OXS Verifier（DVC 1.3.2）在你的电脑上完成，不联网。每个问题有三种程度，**只要出现任何一个，就不会生成 token**。

| 程度 | 含义 | 结果 |
| :--- | :--- | :--- |
| `ERROR` | 不符合标准 | FAIL |
| `WARN` | 可能有问题，需要确认 | REVIEW |
| `GAP` | 工具无法判断 | REVIEW |

**分成两部分**：报告分别列出训练数据和 `extensions/` 里的复现资产。`preflight --training-only` 只检查训练数据；拿 token 必须检查完整文件夹。

**时长**：每条轨迹取最后一帧与第一帧的时间差，全部相加，至少 7,200 秒，不四舍五入。多个相机或传感器不重复计时。数据集卡片里声明的时长也要达到 2 小时。

**指纹**：对文件夹里的每个文件记录路径、大小和 SHA-256，再合成一个 SHA-256。改名、修改、增删任何文件（包括 `.DS_Store`）都会改变指纹，需要重新检查。文件夹里不能有符号链接。

**检查不了的内容**：画面和动作是否真的对应、标注是否正确、坐标轴方向是否正确、外部链接是否有效、仿真能否重放。请自己抽几条轨迹看一看。

### 暂时无法完成检查的数据 {#limits}

下面这些情况标准允许，但当前版本的检查会给出 REVIEW，拿不到 token。请在上传前联系组织团队。

- `modalities_present` 含 `segmentation`
- 深度图、点云或高频触觉没有按[能读取的结构](#zarr)存放
- `domain_categories` 含 `locomotion` 或 `navigation`，或者既没有 `manipulation` 也没有 `locomanipulation`
- 视频帧率与 `data/` 的记录频率不同

另外，标注的 `end_frame` 要小于轨迹长度；等于长度时会给出 WARN。作者人数以 1 到 5 位为准，检查工具本身允许到 12 位，但网站提交时会拒绝超过 5 位的数据集。

## 全部检查规则 {#rules}

报告里的编号对应下表。标有 W 的情况是 WARN，标有 G 的是 GAP，其余是 ERROR。

### 文件与数据集卡片

| 编号 | 检查什么 |
| :--- | :--- |
| FS01 | 必需的文件存在：`meta/dataset_card.json`、`meta/episode_metadata.json`、`meta/episodes/` 和 `data/` 里的 Parquet |
| FS02 | W：Parquet 路径写成 `chunk-000/file-000.parquet` 的形式 |
| FS03 | 文件能读取，字段类型符合预期。出现这条时，同一组的后续检查没有做完，先修好它 |
| MD01 | `schema_version` 是 `OXS-Format-v1.0`；`dataset_id` 是 `机构/数据集`，不含空格 |
| MD02 | `compliance_level` 是 `level_1` 或 `level_2`；`stage`、`access_tier` 是允许的值 |
| MD03 | 名称、机构、邮箱、许可证、两个日期都已填写，许可证是 `CC-BY-NC-4.0`，邮箱格式正确；可选字段类型正确 |
| MD04 | 日期是 ISO 8601。W：`updated_at` 早于 `filed_at` |
| MD05 | 每位作者有 `name`、`email`、`openreview_id`；每个物理引擎和渲染引擎有 `name`、`version` |
| MD06 | 领域、本体类型、生成方式、模态都不为空，且只用允许的值 |
| MD07 | 轨迹数和帧数是整数；`success_rate` 在 0 到 1 之间；时长是非负数 |
| MD08 | 数据集卡 `extensions` 里的自定义字段不与标准字段重名 |
| MG01 | W：用了旧字段 `verification.success_source`，应改为 `verification.source_success` |

### 机器人与控制映射

| 编号 | 检查什么 |
| :--- | :--- |
| RB01 | 部件名在标准词表里，`joint_dim`、`control_dim` 是非负整数 |
| RB02 | `robot_spec.parts` 与 `control_mapping` 里的部件完全一致 |
| RB03 | `path` 等于 `part.field`，不带 `action.` 或 `observation.state.` 前缀 |
| RB04 | `dim` 大于 0；`in_state`、`in_action` 是布尔值且至少一个为真；`control_dim` 为 0 的部件没有动作；状态与动作维度不同时拆成两条 |
| RB05 | 同一列只映射一次；至少有一个状态列和一个动作列 |
| PH01 | 单位不是 `mm`、`cm`、`deg`，四元数不是 `xyzw` |
| PH02 | 单位为 `normalized` 的夹爪数值在 0 到 1 之间 |
| PH03 | `ee_pose`、`root_pose`、`imu_quat` 的最后四个数是四元数，不全为 0。W：长度与 1 相差超过 0.001 |

### 任务、轨迹和逐帧数据

| 编号 | 检查什么 |
| :--- | :--- |
| IX01 | `tasks.parquet` 和 `tasks.jsonl` 恰好有一个；`task_index` 不重复。W：任务文字为空 |
| IX02 | `episode_index` 从 0 开始连续且不重复；`length` 大于 0；`split` 是 `train`、`val` 或 `test` |
| IX03 | `task_index` 在任务表里能找到 |
| IX04 | `source_success`、`replay_verified` 是布尔值，嵌套和展开两种写法不混用。W：有重放结果但没写 `replay_engine` |
| IX05 | `eval_split_role` 是允许的值。W：`generation_source` 没有列在数据集卡片里 |
| IX06 | `length` 等于 `data/` 里的实际行数；如填写起止行号，要与实际位置一致 |
| FR01 | 有 `episode_index`（int64）、`frame_index`（int64）、`timestamp`（float64），没有重复列 |
| FR02 | 映射的每一列都存在，也没有未映射的状态列或动作列。W：不是 float32 |
| FR03 | 每行的轨迹编号存在，帧号是整数，时间不为负 |
| FR04 | 每条轨迹内帧号和时间都递增。W：帧号跳号，或第一帧不是 0 |
| FR05 | 每行向量的长度等于 `dim` |
| FR06 | 没有 NaN、无穷或空值 |
| FR07 | `next.done`、`next.is_success_step` 是布尔值，`next.reward_source` 是数字 |
| FR08 | W：`data/` 的 Parquet 使用了 Snappy、ZSTD 以外的压缩 |
| ST01 | 卡片里的轨迹数和帧数与实际相同 |
| ST02 | W：声明的模态与实际内容不一致，例如有视频但没写 `rgb` |

### 相机与视频

| 编号 | 检查什么 |
| :--- | :--- |
| CA01 | 有 `rgb` 就要有 `camera_spec`；每台相机的 `view_type`、`mount_part`、`resolution`、`fps` 正确。W：`mount_part` 不是这台机器人的部件 |
| CA02 | 内参是 3 × 3，外参是 4 × 4 并写了 `mount_link`；外部固定相机的连杆是 `world` 或 `env`。W：外参的旋转部分不是标准旋转矩阵 |
| CA03 | 有深度图时填写了正的 `depth_scale` |
| CA04 | 每台相机恰好对应一个视频文件夹 `videos/observation.images.{camera_id}/`。视触觉缺少视频时为 G |
| CA05 | MP4 只有一条视频轨，编码是 H.264、H.265 或 AV1（视触觉只能用 H.264），每帧都能解码，分辨率与声明一致。W：帧率与声明相差超过 1% |
| CA06 | 每条轨迹在 MP4 里的起止时间正确，视频帧与数据行一一对应，没有多余的帧；深度图和点云每行数据一个样本。G：缺少起止时间、视频与数据频率不同、深度图或点云的结构无法识别，或含分割 |

### 触觉与力觉

| 编号 | 检查什么 |
| :--- | :--- |
| TC01 | `type`、`sensor_model_id`、`mount_part` 正确 |
| TC02 | 各类型的必填字段齐全。W：形状不常见 |
| TC03 | 采样率和存储方式正确；采样率高于控制频率时要写 `storage_mode`。G：无法得知控制频率 |
| TC04 | `observation.tactile.{sensor_id}` 每帧一个样本，形状与声明一致，类型是定长的 float32 列表。Zarr 流的纳秒时间递增，并覆盖每条轨迹。G：找不到这一列，或 Zarr 结构无法识别 |
| TC05 | `reference_image` 和 `taxel_layout` 是 `meta/` 下存在且不为空的文件 |

### Level 2 扩展

| 编号 | 检查什么 |
| :--- | :--- |
| LX01 | 同一 `pair_group_id` 的轨迹在同一个 `split` |
| LX02 | `variant_type` 是允许的值；父轨迹存在且不成环 |
| LX03 | 物体 `pose` 是 7 个数，`vel` 是 6 个数；接触标签有 `body_a`、`body_b` 和非负的 `force_norm`。G：其他特权列 |
| LX04 | 轨迹引用的资产清单存在且能读取；物理参数不为空；`meta/assets/` 里的旧清单前后一致 |
| LX05 | 标注的轨迹、帧、相机和物体都存在，标签不为空。W：`end_frame` 等于轨迹长度。G：无法识别的标注格式 |
| LX06 | 声明 `level_2` 时至少有一种扩展数据，或一份可用的资产清单 |
| EX01 | `extensions/` 里没有轨迹或视频（Parquet、MP4、Zarr）；模型放在 `extensions/assets/`，不放在 `meta/assets/` |
| AS01 | 资产路径从根目录写起，并在 `extensions/` 之内；`sim_repro` 的字段不互相矛盾 |
| AS02 | `assets` 不为空；每项有唯一的 `asset_id`，`path` 和 `uri` 恰好写一个 |
| AS03 | 本地资产存在；URI 格式正确 |
| AS04 | `sha256` 是 64 位，并与本地文件一致 |
| AS05 | 有多个场景时，每条轨迹的 `scene_id` 都对应其中一个 |

### 时长与领域

| 编号 | 检查什么 |
| :--- | :--- |
| EL01 | 实测时长至少 7,200 秒 |
| EL02 | G：没有声明时长，或实测已够但声明不足 2 小时 |
| EL03 | G：时间轴有错，无法计算时长。先修好 IX02、IX06、FR01、FR03、FR04 |
| EL04 | G：领域里没有操作类任务，或包含 `locomotion`、`navigation` |
