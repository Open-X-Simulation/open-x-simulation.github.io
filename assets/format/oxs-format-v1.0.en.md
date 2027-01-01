# OXS-Format v1.0: full standard and checks

This page has two parts: first the data standard, then every rule of the pre-submission check. For a quick start, the [short version](precheck.html#format) is enough.

## Levels {#levels}

OXS-Format v1.0 has three levels, each including the one before: Level 0 ⊂ Level 1 ⊂ Level 2. **Every dataset starts at Level 1.**

| Level | For | Required | Optional (Level 2) |
| :--- | :--- | :--- | :--- |
| **Level 0: metadata only** *(reserved)*<br>(`closed_metadata_only`) | Reserved for a few closed datasets that are only listed; not worked out further | `meta/dataset_card.json`<br>`meta/episode_metadata.json`<br>`meta/tasks.parquet` (or `.jsonl`) | — |
| **Level 1: core episodes** *(default)*<br>(`core_compliant`) | The **minimum for every dataset** in OXS | Everything in Level 0 and<br>`meta/episodes/` (episode index)<br>`data/` (sharded Parquet: observations and actions)<br>`videos/` (sharded MP4, if there are images) | — |
| **Level 2: full simulation**<br>(`full_sim_compliant`) | Datasets for replay in other engines, tactile or multimodal pre-training, real-to-sim-to-real (R2S2R) and detailed evaluation | Everything in Level 1 and at least one extension from the right | Touch and force (`tactile_spec`), privileged simulation state (`observation.privileged.*`), lineage (`lineage`), annotations (`annotations/`), assets for replay and R2S2R (`extensions/assets/`) |

**Licence.** Every Level 1 and Level 2 dataset must set [`license`](#card) to `"CC-BY-NC-4.0"` in `meta/dataset_card.json`. Level 0 is only reserved; its licence is not defined yet.

> **Terms**
>
> * **Lineage (`lineage`)** records which episodes are related: the same motion rendered with another background, a counterfactual instruction, a failure and its correction. It prevents leaks between training and test splits. **Optional, Level 2.**
> * **Annotations (`annotations/`)** go beyond the one instruction per episode: subtasks over time, boxes or grasp points in the image, dialogues. **Optional, Level 2.**
> * **Privileged state (`observation.privileged.*`)** is what only the simulator knows and real sensors cannot measure, such as exact object poses and contact pairs. It is kept apart so that policies do not cheat with it. **Optional, Level 2.**

## Folders and storage {#storage}

With one file per episode, hundreds of thousands of episodes become slow to read. OXS-Format v1.0 therefore follows the **sharded storage of LeRobot v3.0 (sharded Parquet and sharded MP4)**: many episodes share a large file, and `meta/episodes/` says where each one is.

```text
dataset_root/
├── meta/
│   ├── dataset_card.json             # [L0 required] who, what, engines and totals
│   ├── episode_metadata.json         # [L0 required] robot parts, control mapping, cameras and tactile sensors
│   ├── tasks.parquet                 # [L0 required] tasks and instructions (or tasks.jsonl)
│   ├── episodes/                     # [L1 required] episode index (lineage, replay and R2S2R fields are L2)
│   │   └── chunk-000/
│   │       └── file-000.parquet
│   ├── annotations/                  # [L2 optional]
│   │   ├── subtasks.parquet          # subtasks with first and last frame
│   │   ├── visual_prompts.parquet    # 2D/3D boxes, interaction points, projected paths
│   │   └── dialogues.parquet         # dialogues and reasoning
│   └── tactile_refs/                 # [L2 optional] reference images and taxel layouts of tactile sensors
├── data/
│   └── chunk-000/
│       ├── file-000.parquet          # [L1 required] states and actions of many episodes (L2: privileged state, touch)
│       └── ...
├── videos/
│   └── observation.images.exterior_front/
│       └── chunk-000/
│           └── file-000.mp4          # [L1 required with images] video of many episodes
└── arrays/                           # [L2 optional] only for fast tactile streams, 16-bit depth, large point clouds
    └── observation.pointcloud.scene/
        └── chunk-000/
            └── file-000.zarr
└── extensions/                       # [L2 optional] only to rebuild the scene; training never reads it
    └── assets/
        ├── asset_manifest.json       # robot (URDF/USD), scene, 3DGS/mesh: local path or URI, and hash
        └── sim_physics_params.json   # [R2S2R optional] identified friction, mass, PD gains, delay
```

**Training needs only `meta/`, `data/`, `videos/` and `arrays/`.** Keep copies of the original recordings, episodes or videos out of the dataset; the check refuses them in `extensions/`. The older place `meta/assets/` is still read, but move it when you export again, and update `sim_repro.asset_manifest` in the episode index.

### asset_manifest.json {#assets}

A list `assets` with at least one entry. Paths start at the root of the dataset and stay inside `extensions/`.

| Field | Required | Meaning |
| :--- | :--- | :--- |
| `asset_id` | yes | Unique within the file |
| `path` or `uri` | exactly one | A file in `extensions/`, or an external address (not opened by the check) |
| `kind`, `version`, `license` | no | Text. With `kind: "scene"` for several scenes, every episode names its own in `sim_repro.scene_id` |
| `sha256` | no | Compared with the local file |

An episode uses the list in `sim_repro.asset_manifest`, or else `extensions/assets/asset_manifest.json`. Models without a list are allowed, but do not count for Level 2.

### Where each modality goes

| Modality | Container | Encoding | Aligned by |
| :--- | :--- | :--- | :--- |
| **Robot state and action** | Sharded Parquet | Snappy / ZSTD | `timestamp` (seconds) and `frame_index` |
| **Privileged state (L2)** | Sharded Parquet | Snappy / ZSTD | Same rows as the state |
| **RGB video** | Sharded MP4 | H.264 / H.265 / AV1 (CRF 18–23) | Time in the shard / `frame_index` |
| **Optical tactile** | Sharded MP4 | H.264 (lossless or nearly) | Time in the shard / `frame_index` |
| **Tactile arrays** | Nested Parquet column / Zarr | Fixed-size list / Blosc | Same rows, or a faster clock of its own |
| **External force and torque** | Sharded Parquet / Zarr | Snappy (`float32`) / Blosc | Same rows, or a faster clock of its own |
| **Depth, point clouds (L2)** | Zarr / 16-bit video | Blosc (LZ4 / ZSTD) | RGB frames of the same camera |

> **About Zarr**: an open, chunked format for large arrays (point clouds, 16-bit depth, 1000 Hz signals), used by **Diffusion Policy, UMI and 3D Diffusion Policy (DP3)**. **Most datasets do not need it**: Parquet and MP4 are enough.

## dataset_card.json: about the dataset {#card}

This file carries the same information as the forms on `open-x-simulation.com`. **Physics engine and renderer are listed separately.**

### Fields

[`stage`](#stage) · [`access_tier`](#access_tier) · [`domain_categories`](#domain_categories) · [`embodiment_types`](#embodiment_types) · [`generation_sources`](#generation_sources) · [`modalities_present`](#modalities_present)

| Field | Type | Required | Meaning |
| :--- | :--- | :--- | :--- |
| `schema_version` | String | yes | Always `"OXS-Format-v1.0"` |
| `dataset_id` | String | yes | Unique ID: `{affiliation_slug}/{dataset_slug}` |
| `submission_id` | String | no | Submission number on the OXS site |
| `display_name` | String | yes | Name of the dataset |
| `affiliation` | String | yes | Institution, lab or company |
| `contact_email` | String | yes | Maintainer's e-mail |
| `submitter_account` | String | no | Submitting account, such as `"GitHub · lishanyqy"` |
| `authors` | Array[Object] | yes | 1 to 5 authors, each `{name, email, openreview_id}` |
| `filed_at` / `updated_at` | String | yes | First submission and last update (ISO 8601) |
| `license` | String | Level 1 and Level 2 | Always the SPDX identifier `"CC-BY-NC-4.0"`, whatever the `access_tier`. Not defined yet for Level 0 |
| `physics_simulators` | Array[Object] | yes | Physics engines, such as `[{"name": "MuJoCo", "version": "3.2.0"}]` |
| `render_engines` | Array[Object] | yes | Renderers, such as `[{"name": "Isaac Sim", "version": "5.1"}]` |
| `compliance_level` | String | yes | `"level_1"` (default) or `"level_2"` (`"level_0"` is reserved) |
| `statistics` | Object | yes | `{total_episodes, total_frames, total_duration_hours, success_rate, modalities_present}` |
| `sim2real_benchmark` | Object | no | **[R2S2R]** summary of a test on real robots (hardware, zero-shot and fine-tuned success rate, notes) |
| `extensions` | Object | no | Your own descriptive fields, such as the collection batch. They may not repeat the name of a standard field, and have nothing to do with the folder `extensions/` |

#### stage

| Field | Type | Required | Values |
| :--- | :--- | :--- | :--- |
| `stage` | String | yes | `"1_eoi"`, `"2_schema_check"`, `"3_verified"`, `"deprecated"` |

#### access_tier

| Field | Type | Required | Values |
| :--- | :--- | :--- | :--- |
| `access_tier` | String | yes | `"open"`, `"gated"`, `"closed_metadata_only"`, `"commercial_api"` |

#### domain_categories

| Field | Type | Required | Values |
| :--- | :--- | :--- | :--- |
| `domain_categories` | Array[String] | yes | `"manipulation"`, `"locomanipulation"`, `"humanoid"`, `"dexterous"`, `"tactile"`, `"locomotion"`, `"navigation"`, `"real2sim"`, `"ego2sim"` |

#### embodiment_types

| Field | Type | Required | Values |
| :--- | :--- | :--- | :--- |
| `embodiment_types` | Array[String] | yes | `"single_arm"`, `"bimanual_arm"`, `"humanoid"`, `"mobile_manipulator"`, `"dexterous_hand"`, `"quadruped"` |

#### generation_sources

| Field | Type | Required | Values |
| :--- | :--- | :--- | :--- |
| `generation_sources` | Array[String] | yes | `"teleop"`, `"rl_policy"`, `"motion_planning"`, `"agent"`, `"real2sim"`, `"ego2sim"`, `"retargeted_human"` |

### modalities_present

The field is `statistics.modalities_present`.

| Kind | Value | Meaning |
| :--- | :--- | :--- |
| **Vision** | `rgb` / `depth` / `pointcloud` / `segmentation` | Colour video / depth images / 3D point clouds / segmentation masks |
| **Robot state** | `joint_pos` / `joint_vel` / `joint_torque` | Joint position / velocity / internal torque |
| | `ee_pose` / `ee_vel` | End-effector 6D pose / velocity |
| | `base_vel` / `root_pose` | Velocity of the mobile base / world pose of the floating base |
| | `imu` / `foot_contact` | Inertial unit (quaternion, angular velocity, acceleration) / foot contact |
| **Touch and force** | `optical_tactile` | Optical tactile images (GelSight, DIGIT, TacTip) |
| | `array_tactile` | Pressure arrays (uSkin, Paxini, Sharpa) |
| | `force_torque` | External contact force or wrench (wrist F/T, 3-axis fingertip force, simulated contact force) |
| **Simulation and labels** | `privileged_objects` / `privileged_contacts` | Exact object poses and velocities / exact contact pairs |
| | `subtasks` / `visual_prompts` / `dialogues` | Subtasks / 2D and 3D visual prompts / dialogues |

## episode_metadata.json: robot and control mapping {#robot}

Compatible with RoboSandbox_API v2.0. `robot_spec` describes the hardware, `control_mapping` the recorded columns.

### Standard part names (`part`)

| Kind | `part` | Meaning |
| :--- | :--- | :--- |
| **Arm** | `arm`, `left_arm`, `right_arm` | Serial arm with 6 or 7 DoF |
| **Gripper** | `gripper`, `left_gripper`, `right_gripper` | Parallel or linkage gripper (`joint_dim` and `control_dim` are separate) |
| **Dexterous hand** | `hand`, `left_hand`, `right_hand` | Multi-finger hand (LinkerHand L20, Shadow Hand, Inspire Hand) |
| **Torso, head, lift** | `torso`, `waist`, `pelvis`, `head`, `neck`, `lift` | Torso, waist, **pelvis (centre of a humanoid's floating base)**, head and **lift column** |
| **Legs, base** | `left_leg`, `right_leg`, `base` | Legs or wheeled base |
| **Human motion** | `human_body`, `human_left_hand`, `human_right_hand` | Motion-capture skeleton for Ego2Sim or paired human data |

### Why `joint_dim` and `control_dim` can differ

* **`joint_dim`** is how many state values the part has or reports: 2 for a gripper with two fingers, 20 for an underactuated hand with 20 joints, 7 for the world pose of a pelvis.
* **`control_dim`** is how many independent commands it takes: 1 for that gripper, 16 for that hand with 16 motors, 0 for the pelvis, which cannot be driven directly.

### How `parts` and `control_mapping` fit together

1. **One part, many columns.** `robot_spec.parts` lists each part once. `control_mapping` lists what was recorded; one part can have several entries, such as `joint_pos` and `ee_pose`.
2. **Complete on both sides.** Every `part` in `control_mapping` is declared in `robot_spec.parts`, and every declared part has at least one entry in `control_mapping`.
3. **Paths without a prefix.** `control_mapping[].path` is **`{part}.{field}`**, never with `action.` or `observation.state.` in front:
    * with `in_state: true` it stands for the column **`observation.state.{path}`**;
    * with `in_action: true` it stands for the column **`action.{path}`**.
4. **Split when the sizes differ.** If state and action have different sizes (gripper: 2 and 1; hand: 20 and 16), write two entries, one with `in_state: true, in_action: false` and one with `in_state: false, in_action: true`, each with its own `dim`.

## data/: one row per frame {#data}

### Physical conventions

1. **Right-handed axes**: +X forward, +Y left, +Z up.
2. **SI units**: metres (m), radians (rad), newtons (N), newton metres (N·m).
3. **Quaternions** are always `[qw, qx, qy, qz]` (`wxyz`), never `xyzw`. Convert them when you export.
4. **Grippers**: with the unit `"normalized"`, 1.0 is fully open and 0.0 fully closed.

### Column names

```text
# 1. Time and index (L1 required)
episode_index                                     # int64
frame_index                                       # int64
timestamp                                         # float64 (seconds from the start of the episode)

# 2. Robot state (L1 required, visible to the policy; from control_mapping[in_state=true])
observation.state.{part}.{field}                  # e.g. observation.state.left_arm.joint_pos (float32[7])
                                                  # e.g. observation.state.pelvis.root_pose (float32[7])

# 3. Actions (L1 required; from control_mapping[in_action=true])
action.{part}.{field}                             # e.g. action.left_arm.ee_pose (float32[7])

# 4. Privileged state (L2 optional; hide it in training if needed)
observation.privileged.objects.{obj_id}.pose      # float32[7] (6D pose of the object)
observation.privileged.objects.{obj_id}.vel       # float32[6] (linear and angular velocity)
observation.privileged.contact_labels             # list<struct{body_a, body_b, force_norm}>

# 5. Reward and end of episode (L1 recommended)
next.reward_source                                # float32 (reward of the source environment)
next.done                                         # bool
next.is_success_step                              # bool
```

For models with action chunks (ACT, Diffusion Policy), record one action per frame at a constant rate. Chunks of K steps are put together with a sliding window later.

## meta/episodes/: the episode index {#episodes}

### Fields

| Field | Level | Meaning |
| :--- | :--- | :--- |
| `episode_index` | **L1 required** | Number of the episode, counting from 0 |
| `task_index` | **L1 required** | Number of the task in `meta/tasks.parquet` or `meta/tasks.jsonl` |
| `length` | **L1 required** | Number of frames |
| `split` | **L1 required** | `train` / `val` / `test` |
| `videos/{camera folder}/chunk_index`, `file_index` | **required with video** | The MP4 shard that holds this episode, e.g. `videos/observation.images.exterior_front/file_index` |
| `videos/{camera folder}/from_timestamp`, `to_timestamp` | **required with video** | Start and end in that MP4, in seconds; the end is not included |
| `dataset_from_index`, `dataset_to_index` | L1 recommended | First and last row of the episode among all rows of `data/`; the end is not included |
| `generation_source` | L1 recommended | `teleop` / `rl_policy` / `motion_planning` / `real2sim` / `ego2sim` and so on |
| `verification.source_success` | L1 recommended | Whether the episode succeeded, as recorded by the source environment |
| `eval_split_role` | L2 optional | `in_distribution` / `ood_visual` / `ood_object` / `zero_shot` |
| `controller_id` | L2 optional | Low-level controller, such as `osc_pose_v2` or `wbc_pd_v3` |
| `sim_repro.seed` / `scene_id` / `asset_manifest` | L2 optional | To reproduce the simulation: random seed, scene, path of the asset list |
| `real_source.*` | L2 optional | **[R2S2R]** real source dataset, source episode and reconstruction error |
| `lineage.pair_group_id` | L2 optional | Related episodes share this ID and belong in the same split |
| `lineage.variant_type` | L2 optional | `primary` / `domain_randomized` / `counterfactual` / `failure` / `failure_recovery` / `human_paired` |
| `lineage.parent_episode_index` | L2 optional | The episode this one was derived from |
| `verification.return_source` | L2 optional | Total reward in the source environment |
| `verification.replay_verified` / `replay_engine` | L2 optional | Whether a replay in an independent simulator succeeded, and in which version |

## Cameras {#camera}

You choose the `camera_id`; it is also the name of the folder under `videos/`. Telling names such as `exterior_front` or `wrist_left` are best. Fields of `camera_spec.{camera_id}`:

| Field | Type | Required | Meaning |
| :--- | :--- | :--- | :--- |
| `view_type` | `String` | **yes** | `"exterior"` (third person), `"wrist"` (on the hand), `"ego"` (head, first person), `"body"` (torso or base), `"other"` |
| `mount_part` | `String` | **yes** | Where it is mounted, one of the [standard part names](#robot); `"env"` for a fixed external camera |
| `resolution` | `Array[Int]` | **yes** | `[H, W]`, height first |
| `fps` | `Number` | **yes** | Frames per second |
| `mount_link` | `String` | sometimes | Exact link name in your URDF, MJCF or USD (`"world"` or `"env"` for a fixed camera). **Only needed with static `extrinsics` or to attach the camera in a simulator** |
| `intrinsics` | `Array[Array[Float]]` | recommended | 3 × 3 matrix `[[fx, 0, cx], [0, fy, cy], [0, 0, 1]]` |
| `extrinsics` | `Array[Array[Float]]` | no | 4 × 4 transform relative to `mount_link`. For a camera that moves on its own, record `observation.camera_pose.{camera_id}` in Parquet instead |
| `depth_scale` | `Float` | with depth | Factor from pixel value to metres, such as `0.001` for 1 mm |

### Camera poses (`extrinsics`)

1. **Direction**: **`camera_to_mount`**, the pose of the camera in the frame of `mount_link` or `world`.
2. **Camera axes**: **OpenCV**, +X right, +Y down, +Z forward along the lens.
3. **Converting**:
    * From **Isaac Sim, Isaac Lab, MuJoCo or PyBullet** with OpenGL axes (+X right, +Y up, −Z forward), multiply the 4 × 4 matrix on the right: `T_opencv = T_opengl · diag(1, -1, -1, 1)`.
    * In **Isaac Sim** you can also ask for the pose directly with `camera.get_world_pose(camera_axes="ros")`. In Python scripts, `scipy.spatial.transform.Rotation` or `pytransform3d` help to build and check the matrices.

## Touch and force {#tactile}

### What belongs here

* **Internal joint torque (`joint_torque`)**, from motor current or joint sensors, is **robot state**: `observation.state.{part}.joint_torque`.
* **External contact force or wrench** (wrist F/T, fingertip force, simulated contact force) belongs in **`tactile_spec` with `type: "state"`**, as in Open-X-Tactile.

#### Fields of `tactile_spec.{sensor_id}`

You choose the `sensor_id`, such as `gelsight_left_finger` or `wrist_ft_left`.

| Field | Type | Required | Meaning |
| :--- | :--- | :--- | :--- |
| `type` | `String` | **yes** | `"image"` (optical), `"array"` (pressure array), `"state"` (external force or torque) |
| `sensor_model_id` | `String` | **yes** | Sensor model as in Open-X-Tactile, such as `"gelsight_mini"`, `"ati_axia80_m20"`, `"sharpa_tacmap_sim"` |
| `mount_part` | `String` | **yes** | Where it is mounted, one of the [standard part names](#robot) |
| `mount_link` | `String` | no | Exact link name in your URDF or MJCF |
| `resolution` / `fps` | `Array[Int]` / `Number` | for `image` | `[H, W]` and frames per second |
| `reference_image` | `String` | recommended | For `image`: path of a picture without contact |
| `shape` | `Array[Int]` | for `array`, `state` | Shape of one sample: `[H, W, 1]`, `[N_taxels, 3]`, `[6]` or `[1]` |
| `taxel_layout` | `String` | no | For `array`: file with position and normal of each taxel |
| `reference_link` / `unit` | `String` | for `state` | Frame and unit of the force, such as `"N_Nm"` or `"N"` |
| `sampling_hz` | `Number` | recommended | Original sampling rate, such as `500` |
| `storage_mode` | `String` | for fast sensors | If the sensor is faster than the control rate: `"parquet_downsampled"` or `"zarr_high_freq"` |

#### The three types

| `type` | Shape | Example `sensor_model_id` | Extra field |
| :--- | :--- | :--- | :--- |
| **`image`** | `[H, W, 3]` | `gelsight_mini`, `digit`, `tactip`, `xense_wedge_r15` | `reference_image` |
| **`array`** | `[H, W, 1]` or `[N_taxels, 3]` | `uskin_curved_hand`, `flexitac_12x32`, `paxini`, `sharpa_tacmap_sim` | `taxel_layout` |
| **`state`** | `[6]` or `[1]` | `ati_axia80_m20`, `xarm_wrist_ft`, `isaac_physx_contact_force` | `reference_link` |

### Sensors faster than the control rate

If touch or force is sampled faster (say 500 Hz) than control and video (say 30 Hz), choose one of two ways and name it in `storage_mode`:

1. **`parquet_downsampled`**: aggregate or take the nearest sample for each frame and store it in Parquet.
2. **`zarr_high_freq`**: keep the original stream in `arrays/.../file-*.zarr`, with nanosecond timestamps that can be aligned with the main clock.

In training, the timestamp decides which step a reading belongs to; a reading taken exactly when the next command is sent belongs to the next step. For example, with commands at 30 Hz and a force sensor at 500 Hz that start together, the 17 readings from 0 to 32 ms belong to the first step and the one at 34 ms to the second. Steps may have different numbers of readings.

### Zarr the check can read {#zarr}

Zarr v2 or v3, regular chunks compressed with Blosc, no filters. A chunk may only divide the first axis.

| Data | Folder | Arrays in each `chunk-000/file-000.zarr` |
| :--- | :--- | :--- |
| **Fast touch and force** | `arrays/observation.tactile.{sensor_id}/` | `values`; `timestamp_ns` (64-bit integers, rising within an episode); `episode_index` if there is more than one episode |
| **Depth** | `arrays/observation.depth.{camera_id}/` | `values`; `episode_index`; `frame_index`, one per row in `data/` |
| **Point clouds** | `arrays/observation.pointcloud.{camera_id}/` | As for depth; the last axis starts with x, y, z |

Depth may also be a 16-bit grey video in `videos/observation.depth.{camera_id}/` (MP4, MKV or AVI). Fast streams need `sampling_hz`. Another layout gives REVIEW.

## Complete templates {#templates}

Copy and adapt them. Template C has depth images and separate Zarr streams; see [Zarr the check can read](#zarr).

{{templates}}

## How the check decides {#check}

The OXS Verifier (DVC 1.3.2) runs on your computer and does not use the network. A problem has one of three degrees, and **any of them means no token**.

| Degree | Meaning | Result |
| :--- | :--- | :--- |
| `ERROR` | Against the standard | FAIL |
| `WARN` | Possibly wrong, please confirm | REVIEW |
| `GAP` | The tool cannot tell | REVIEW |

**Two parts**: the report lists the training data and the scene assets in `extensions/` separately. `preflight --training-only` looks at the training data alone; a token always needs the whole folder.

**Duration**: the time from the first to the last frame of each episode, all added up. At least 7,200 seconds, without rounding. More cameras or sensors do not add time. The duration on the dataset card must also be at least 2 hours.

**Fingerprint**: path, size and SHA-256 of every file in the folder, combined into one SHA-256. Renaming, changing, adding or removing any file, even a `.DS_Store`, changes it, and the check has to be run again. The folder may not contain symbolic links.

**What it cannot see**: whether images and actions belong together, whether labels are right, whether axes point the right way, whether external links work, and whether the simulation can be replayed. Please look at a few episodes yourself.

### Data the check cannot finish {#limits}

The standard allows the following, but this version of the check answers REVIEW and makes no token. Write to the organising team before you upload.

- `modalities_present` with `segmentation`
- depth, point clouds or fast touch in another layout than [the one it can read](#zarr)
- `domain_categories` with `locomotion` or `navigation`, or with neither `manipulation` nor `locomanipulation`
- video at another rate than the rows in `data/`

Also, `end_frame` in annotations must be smaller than the length of the episode; if it is equal, you get a WARN. The limit for authors is 5. The tool itself lets up to 12 pass, but the site refuses datasets with more than 5.

## All rules {#rules}

The report uses these numbers. Cases marked W are a WARN, those marked G a GAP; everything else is an ERROR.

### Files and dataset card

| Rule | What is checked |
| :--- | :--- |
| FS01 | The required files are there: `meta/dataset_card.json`, `meta/episode_metadata.json`, and Parquet in `meta/episodes/` and `data/` |
| FS02 | W: Parquet paths look like `chunk-000/file-000.parquet` |
| FS03 | Files can be read and fields have the expected types. After this one the rest of the same group was not checked: fix it first |
| MD01 | `schema_version` is `OXS-Format-v1.0`; `dataset_id` is `affiliation/dataset` without spaces |
| MD02 | `compliance_level` is `level_1` or `level_2`; `stage` and `access_tier` have allowed values |
| MD03 | Name, affiliation, e-mail, licence and both dates are filled in, the licence is `CC-BY-NC-4.0`, the e-mail is valid; optional fields have the right type |
| MD04 | Dates are ISO 8601. W: `updated_at` is before `filed_at` |
| MD05 | Every author has `name`, `email` and `openreview_id`; every physics engine and renderer has `name` and `version` |
| MD06 | Domains, embodiments, sources and modalities are not empty and use allowed values only |
| MD07 | Episodes and frames are whole numbers; `success_rate` is between 0 and 1; the duration is not negative |
| MD08 | Your own fields in `extensions` of the card do not have the name of a standard field |
| MG01 | W: the old field `verification.success_source` is used; rename it to `verification.source_success` |

### Robot and control mapping

| Rule | What is checked |
| :--- | :--- |
| RB01 | Part names are standard; `joint_dim` and `control_dim` are whole numbers |
| RB02 | `robot_spec.parts` and `control_mapping` name exactly the same parts |
| RB03 | `path` is `part.field`, without `action.` or `observation.state.` |
| RB04 | `dim` is above 0; `in_state` and `in_action` are booleans and at least one is true; a part with `control_dim` 0 has no action; different state and action sizes are split |
| RB05 | No column is mapped twice; there is at least one state and one action column |
| PH01 | No `mm`, `cm` or `deg` as unit, no `xyzw` quaternions |
| PH02 | Gripper values with the unit `normalized` are between 0 and 1 |
| PH03 | The last four numbers of `ee_pose`, `root_pose` and `imu_quat` are a quaternion and not all 0. W: its length differs from 1 by more than 0.001 |

### Tasks, episodes and frames

| Rule | What is checked |
| :--- | :--- |
| IX01 | There is exactly one of `tasks.parquet` and `tasks.jsonl`; `task_index` is unique. W: a task has no text |
| IX02 | `episode_index` counts from 0 without gaps or repeats; `length` is above 0; `split` is `train`, `val` or `test` |
| IX03 | `task_index` is in the task table |
| IX04 | `source_success` and `replay_verified` are booleans; nested and flat columns are not mixed. W: a replay result without `replay_engine` |
| IX05 | `eval_split_role` has an allowed value. W: `generation_source` is not on the dataset card |
| IX06 | `length` is the number of rows in `data/`; row ranges, if given, are where the rows are |
| FR01 | `episode_index` (int64), `frame_index` (int64) and `timestamp` (float64) are there; no column appears twice |
| FR02 | Every mapped column exists, and no state or action column is unmapped. W: not float32 |
| FR03 | Every row belongs to a known episode, has a whole frame number and no negative time |
| FR04 | Frame number and time rise within an episode. W: frame numbers skip, or the first is not 0 |
| FR05 | Every vector has `dim` values |
| FR06 | No NaN, infinite or missing values |
| FR07 | `next.done` and `next.is_success_step` are booleans, `next.reward_source` is a number |
| FR08 | W: Parquet in `data/` is compressed with something other than Snappy or ZSTD |
| ST01 | Episodes and frames on the card are those in the data |
| ST02 | W: declared modalities and content disagree, such as videos without `rgb` |

### Cameras and video

| Rule | What is checked |
| :--- | :--- |
| CA01 | With `rgb` there is a `camera_spec`; `view_type`, `mount_part`, `resolution` and `fps` are right for every camera. W: `mount_part` is not a part of this robot |
| CA02 | Intrinsics are 3 × 3; extrinsics are 4 × 4 and come with `mount_link`; a fixed external camera is linked to `world` or `env`. W: the rotation in the extrinsics is not a proper rotation |
| CA03 | With depth images there is a positive `depth_scale` |
| CA04 | Every camera has exactly one video folder, `videos/observation.images.{camera_id}/`. G: an optical tactile sensor has none |
| CA05 | Each MP4 has one video track in H.264, H.265 or AV1 (optical tactile: H.264 only), every frame decodes, and the resolution is as declared. W: the frame rate is off by more than 1% |
| CA06 | Each episode's start and end in the MP4 are right, video frames and data rows match one to one, and no frame is left over. Depth and point clouds have one sample per row. G: start and end are missing, video and data have different rates, depth or point clouds have an unknown layout, or there is segmentation |

### Touch and force

| Rule | What is checked |
| :--- | :--- |
| TC01 | `type`, `sensor_model_id` and `mount_part` are right |
| TC02 | The fields each type needs are there. W: an unusual shape |
| TC03 | Sampling rate and storage mode are valid; a sensor faster than the control rate has a `storage_mode`. G: the control rate is unknown |
| TC04 | `observation.tactile.{sensor_id}` has one sample per frame in the declared shape, as a fixed-size list of float32. Zarr streams have rising nanosecond times and cover every episode. G: there is no such column, or the Zarr layout is unknown |
| TC05 | `reference_image` and `taxel_layout` are files under `meta/` that exist and are not empty |

### Level 2 extensions

| Rule | What is checked |
| :--- | :--- |
| LX01 | Episodes with the same `pair_group_id` are in the same `split` |
| LX02 | `variant_type` has an allowed value; parent episodes exist and do not form a circle |
| LX03 | Object `pose` has 7 numbers and `vel` 6; contact labels have `body_a`, `body_b` and a `force_norm` that is not negative. G: other privileged columns |
| LX04 | The asset list an episode names exists and can be read; the physics parameters are not empty; older lists in `meta/assets/` are consistent |
| LX05 | Episodes, frames, cameras and objects in annotations exist, labels are not empty. W: `end_frame` equals the length of the episode. G: an unknown kind of annotation |
| LX06 | `level_2` comes with at least one extension, or a usable asset list |
| EX01 | `extensions/` holds no episodes or videos (Parquet, MP4, Zarr); models are in `extensions/assets/`, not `meta/assets/` |
| AS01 | Asset paths start at the root and stay inside `extensions/`; `sim_repro` fields do not contradict each other |
| AS02 | `assets` is not empty; every entry has a unique `asset_id` and exactly one of `path` and `uri` |
| AS03 | Local assets exist; URIs are well formed |
| AS04 | `sha256` has 64 digits and fits the local file |
| AS05 | With several scenes, `scene_id` of every episode names one of them |

### Duration and domain

| Rule | What is checked |
| :--- | :--- |
| EL01 | The measured duration is at least 7,200 seconds |
| EL02 | G: no duration is declared, or enough was measured but less than 2 hours declared |
| EL03 | G: the duration cannot be measured because of errors in the timeline. Fix IX02, IX06, FR01, FR03 and FR04 first |
| EL04 | G: no manipulation among the domains, or `locomotion` or `navigation` is |
