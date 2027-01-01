# OXS-Format v1.0: templates

## Template A: Manipulation + Tactile

### meta/dataset_card.json

```json
{
  "schema_version": "OXS-Format-v1.0",
  "dataset_id": "PartnerLab/bimanual_tactile_assembly",
  "submission_id": "oxs-2026-0042",
  "display_name": "Bimanual Tactile Peg-in-Hole Simulation Dataset",
  "stage": "1_eoi",
  "affiliation": "Partner Robotics Lab",
  "contact_email": "lead@partnerlab.edu",
  "submitter_account": "GitHub · partner_dev",
  "authors": [
    {"name": "Alice Chen", "email": "alice@partnerlab.edu", "openreview_id": "~Alice_Chen1"},
    {"name": "Bob Li", "email": "bob@partnerlab.edu", "openreview_id": "~Bob_Li1"}
  ],
  "filed_at": "2026-12-20T10:00:00Z",
  "updated_at": "2026-12-24T12:00:00Z",
  "access_tier": "open",
  "license": "CC-BY-NC-4.0",
  "physics_simulators": [{"name": "Isaac Sim", "version": "5.1"}],
  "render_engines": [{"name": "Isaac Sim", "version": "5.1"}],
  "domain_categories": ["manipulation", "tactile"],
  "embodiment_types": ["bimanual_arm"],
  "generation_sources": ["teleop", "rl_policy"],
  "compliance_level": "level_2",
  "statistics": {
    "total_episodes": 1200,
    "total_frames": 360000,
    "total_duration_hours": 3.33,
    "success_rate": 0.91,
    "modalities_present": ["rgb", "optical_tactile", "force_torque", "joint_pos", "ee_pose"]
  }
}
```

### meta/episode_metadata.json

```json
{
  "robot_spec": {
    "robot_name": "dual_franka_panda_gelsight",
    "parts": {
      "left_arm":      { "joint_dim": 7, "control_dim": 7 },
      "left_gripper":  { "joint_dim": 2, "control_dim": 1 },
      "right_arm":     { "joint_dim": 7, "control_dim": 7 },
      "right_gripper": { "joint_dim": 2, "control_dim": 1 }
    }
  },
  "control_mapping": [
    {
      "path": "left_arm.joint_pos",
      "part": "left_arm",
      "field": "joint_pos",
      "dim": 7,
      "in_state": true,
      "in_action": false,
      "joints": ["left_panda_joint1", "left_panda_joint2", "left_panda_joint3", "left_panda_joint4", "left_panda_joint5", "left_panda_joint6", "left_panda_joint7"],
      "unit": "rad",
      "mode": "absolute"
    },
    {
      "path": "left_arm.ee_pose",
      "part": "left_arm",
      "field": "ee_pose",
      "dim": 7,
      "in_state": true,
      "in_action": true,
      "reference_link": "base_link",
      "unit": "m_wxyz",
      "mode": "absolute"
    },
    {
      "path": "left_gripper.joint_pos",
      "part": "left_gripper",
      "field": "joint_pos",
      "dim": 2,
      "in_state": true,
      "in_action": false,
      "joints": ["left_panda_finger_joint1", "left_panda_finger_joint2"],
      "unit": "m",
      "mode": "absolute"
    },
    {
      "path": "left_gripper.gripper_pos",
      "part": "left_gripper",
      "field": "gripper_pos",
      "dim": 1,
      "in_state": false,
      "in_action": true,
      "joints": ["left_panda_finger_joint1", "left_panda_finger_joint2"],
      "unit": "normalized",
      "mode": "absolute"
    },
    {
      "path": "right_arm.joint_pos",
      "part": "right_arm",
      "field": "joint_pos",
      "dim": 7,
      "in_state": true,
      "in_action": false,
      "joints": ["right_panda_joint1", "right_panda_joint2", "right_panda_joint3", "right_panda_joint4", "right_panda_joint5", "right_panda_joint6", "right_panda_joint7"],
      "unit": "rad",
      "mode": "absolute"
    },
    {
      "path": "right_arm.ee_pose",
      "part": "right_arm",
      "field": "ee_pose",
      "dim": 7,
      "in_state": true,
      "in_action": true,
      "reference_link": "base_link",
      "unit": "m_wxyz",
      "mode": "absolute"
    },
    {
      "path": "right_gripper.joint_pos",
      "part": "right_gripper",
      "field": "joint_pos",
      "dim": 2,
      "in_state": true,
      "in_action": false,
      "joints": ["right_panda_finger_joint1", "right_panda_finger_joint2"],
      "unit": "m",
      "mode": "absolute"
    },
    {
      "path": "right_gripper.gripper_pos",
      "part": "right_gripper",
      "field": "gripper_pos",
      "dim": 1,
      "in_state": false,
      "in_action": true,
      "joints": ["right_panda_finger_joint1", "right_panda_finger_joint2"],
      "unit": "normalized",
      "mode": "absolute"
    }
  ],
  "camera_spec": {
    "exterior_front": {
      "view_type": "exterior",
      "mount_part": "env",
      "mount_link": "world",
      "resolution": [480, 640],
      "fps": 30,
      "intrinsics": [[615.0, 0.0, 320.0], [0.0, 615.0, 240.0], [0.0, 0.0, 1.0]]
    },
    "wrist_left": {
      "view_type": "wrist",
      "mount_part": "left_arm",
      "mount_link": "left_hand_link",
      "resolution": [240, 320],
      "fps": 30
    },
    "wrist_right": {
      "view_type": "wrist",
      "mount_part": "right_arm",
      "mount_link": "right_hand_link",
      "resolution": [240, 320],
      "fps": 30
    }
  },
  "tactile_spec": {
    "gelsight_left_finger": {
      "type": "image",
      "sensor_model_id": "gelsight_mini",
      "mount_part": "left_gripper",
      "mount_link": "left_finger_pad",
      "resolution": [240, 320],
      "fps": 30,
      "reference_image": "meta/tactile_refs/gelsight_left_ref.png"
    },
    "gelsight_right_finger": {
      "type": "image",
      "sensor_model_id": "gelsight_mini",
      "mount_part": "right_gripper",
      "mount_link": "right_finger_pad",
      "resolution": [240, 320],
      "fps": 30,
      "reference_image": "meta/tactile_refs/gelsight_right_ref.png"
    },
    "wrist_ft_left": {
      "type": "state",
      "sensor_model_id": "ati_axia80_m20",
      "mount_part": "left_arm",
      "mount_link": "left_wrist_link",
      "reference_link": "left_wrist_link",
      "shape": [6],
      "unit": "N_Nm",
      "sampling_hz": 500,
      "storage_mode": "parquet_downsampled"
    },
    "wrist_ft_right": {
      "type": "state",
      "sensor_model_id": "ati_axia80_m20",
      "mount_part": "right_arm",
      "mount_link": "right_wrist_link",
      "reference_link": "right_wrist_link",
      "shape": [6],
      "unit": "N_Nm",
      "sampling_hz": 500,
      "storage_mode": "parquet_downsampled"
    }
  }
}
```

### meta/tasks.parquet, meta/episodes/

```json
// meta/tasks.parquet
{"task_index": 0, "task": {"en": "Insert the peg into the square hole using both hands", "zh": "双手配合将销钉插入方形孔中"}}

// meta/episodes/chunk-000/file-000.parquet
{
  "episode_index": 0,
  "task_index": 0,
  "length": 300,
  "split": "train",
  "generation_source": "teleop",
  "controller_id": "osc_pose_v2",
  "verification": {"source_success": true, "replay_verified": true, "replay_engine": "Isaac Sim 5.1"}
}
```

## Template B: Loco-Manipulation

### meta/dataset_card.json

```json
{
  "schema_version": "OXS-Format-v1.0",
  "dataset_id": "PartnerLab/locomanilab_photoreal",
  "submission_id": "oxs-2026-0018",
  "display_name": "LocoManiLab Photorealistic Whole-Body Dataset",
  "stage": "1_eoi",
  "affiliation": "Whole-Body AI Group",
  "contact_email": "wbc@partnerlab.edu",
  "submitter_account": "GitHub · wbc_admin",
  "authors": [
    {"name": "David Wang", "email": "david@partnerlab.edu", "openreview_id": "~David_Wang1"}
  ],
  "filed_at": "2026-12-15T08:00:00Z",
  "updated_at": "2026-12-24T12:00:00Z",
  "access_tier": "open",
  "license": "CC-BY-NC-4.0",
  "physics_simulators": [{"name": "MuJoCo", "version": "3.2.0"}],
  "render_engines": [{"name": "Isaac Sim", "version": "5.1"}],
  "domain_categories": ["locomanipulation", "humanoid"],
  "embodiment_types": ["humanoid"],
  "generation_sources": ["rl_policy", "motion_planning"],
  "compliance_level": "level_2",
  "statistics": {
    "total_episodes": 4200,
    "total_frames": 1260000,
    "total_duration_hours": 11.67,
    "success_rate": 0.88,
    "modalities_present": ["rgb", "joint_pos", "root_pose", "imu", "foot_contact"]
  },
  "extensions": {
    "partner_lab": {
      "collection_batch": "batch_03"
    }
  }
}
```

### meta/episode_metadata.json

```json
{
  "robot_spec": {
    "robot_name": "unitree_g1_29dof",
    "parts": {
      "pelvis":    { "joint_dim": 7, "control_dim": 0 },
      "torso":     { "joint_dim": 3, "control_dim": 3 },
      "left_arm":  { "joint_dim": 7, "control_dim": 7 },
      "right_arm": { "joint_dim": 7, "control_dim": 7 },
      "left_leg":  { "joint_dim": 6, "control_dim": 6 },
      "right_leg": { "joint_dim": 6, "control_dim": 6 }
    }
  },
  "control_mapping": [
    {
      "path": "pelvis.root_pose",
      "part": "pelvis",
      "field": "root_pose",
      "dim": 7,
      "in_state": true,
      "in_action": false,
      "reference_link": "world",
      "unit": "m_wxyz",
      "mode": "absolute"
    },
    {
      "path": "pelvis.imu_quat",
      "part": "pelvis",
      "field": "imu_quat",
      "dim": 4,
      "in_state": true,
      "in_action": false,
      "reference_link": "world",
      "unit": "wxyz",
      "mode": "absolute"
    },
    {
      "path": "torso.joint_pos",
      "part": "torso",
      "field": "joint_pos",
      "dim": 3,
      "in_state": true,
      "in_action": true,
      "joints": ["waist_yaw_joint", "waist_roll_joint", "waist_pitch_joint"],
      "unit": "rad",
      "mode": "absolute"
    },
    {
      "path": "left_arm.joint_pos",
      "part": "left_arm",
      "field": "joint_pos",
      "dim": 7,
      "in_state": true,
      "in_action": true,
      "joints": ["left_shoulder_pitch", "left_shoulder_roll", "left_shoulder_yaw", "left_elbow", "left_wrist_roll", "left_wrist_pitch", "left_wrist_yaw"],
      "unit": "rad",
      "mode": "absolute"
    },
    {
      "path": "right_arm.joint_pos",
      "part": "right_arm",
      "field": "joint_pos",
      "dim": 7,
      "in_state": true,
      "in_action": true,
      "joints": ["right_shoulder_pitch", "right_shoulder_roll", "right_shoulder_yaw", "right_elbow", "right_wrist_roll", "right_wrist_pitch", "right_wrist_yaw"],
      "unit": "rad",
      "mode": "absolute"
    },
    {
      "path": "left_leg.joint_pos",
      "part": "left_leg",
      "field": "joint_pos",
      "dim": 6,
      "in_state": true,
      "in_action": true,
      "joints": ["left_hip_pitch", "left_hip_roll", "left_hip_yaw", "left_knee", "left_ankle_pitch", "left_ankle_roll"],
      "unit": "rad",
      "mode": "absolute"
    },
    {
      "path": "right_leg.joint_pos",
      "part": "right_leg",
      "field": "joint_pos",
      "dim": 6,
      "in_state": true,
      "in_action": true,
      "joints": ["right_hip_pitch", "right_hip_roll", "right_hip_yaw", "right_knee", "right_ankle_pitch", "right_ankle_roll"],
      "unit": "rad",
      "mode": "absolute"
    }
  ],
  "camera_spec": {
    "head_rgb": {
      "view_type": "ego",
      "mount_part": "head",
      "resolution": [480, 640],
      "fps": 30
    }
  }
}
```

### meta/episodes/

```json
{
  "episode_index": 105,
  "task_index": 2,
  "length": 300,
  "split": "train",
  "eval_split_role": "ood_visual",
  "generation_source": "rl_policy",
  "controller_id": "wbc_pd_v3",
  "sim_repro": {
    "seed": 4096,
    "scene_id": "warehouse_aisle_02",
    "asset_manifest": "extensions/assets/asset_manifest.json"
  },
  "lineage": {
    "pair_group_id": "grp_loco_0018",
    "variant_type": "domain_randomized",
    "parent_episode_index": 100
  },
  "verification": {
    "source_success": true,
    "return_source": 14.2,
    "replay_verified": true,
    "replay_engine": "MuJoCo 3.2.0"
  }
}
```

### extensions/assets/asset_manifest.json

```json
{
  "assets": [
    {
      "asset_id": "unitree_g1_29dof",
      "kind": "robot",
      "path": "extensions/assets/robots/g1/robot.xml"
    },
    {
      "asset_id": "warehouse_aisle_02",
      "kind": "scene",
      "uri": "https://assets.example.org/scenes/warehouse_aisle_02/v2/scene.usd",
      "version": "2"
    },
    {
      "asset_id": "g1_physics",
      "kind": "physics_params",
      "path": "extensions/assets/sim_physics_params.json"
    }
  ]
}
```

## Template C: Loco-Manipulation + Dexterous + Tactile + Annotations

### meta/dataset_card.json

```json
{
  "schema_version": "OXS-Format-v1.0",
  "dataset_id": "PartnerLab/omni_humanoid_dex_tactile",
  "submission_id": "oxs-2026-0099",
  "display_name": "Omni-Humanoid Dexterous & Tactile Loco-Manipulation",
  "stage": "1_eoi",
  "affiliation": "Omni Embodied Lab",
  "contact_email": "omni@partnerlab.edu",
  "submitter_account": "GitHub · omni_lead",
  "authors": [
    {"name": "Grace Zhao", "email": "grace@partnerlab.edu", "openreview_id": "~Grace_Zhao1"}
  ],
  "filed_at": "2026-12-18T14:30:00Z",
  "updated_at": "2026-12-24T12:00:00Z",
  "access_tier": "gated",
  "license": "CC-BY-NC-4.0",
  "physics_simulators": [{"name": "Isaac Lab", "version": "2.0"}],
  "render_engines": [{"name": "Isaac Sim", "version": "5.1"}],
  "domain_categories": ["locomanipulation", "humanoid", "dexterous", "tactile"],
  "embodiment_types": ["mobile_manipulator", "dexterous_hand"],
  "generation_sources": ["teleop", "agent", "retargeted_human"],
  "compliance_level": "level_2",
  "statistics": {
    "total_episodes": 5000,
    "total_frames": 2000000,
    "total_duration_hours": 18.52,
    "success_rate": 0.85,
    "modalities_present": [
      "rgb", "depth", "array_tactile", "force_torque",
      "joint_pos", "base_vel", "privileged_objects", "subtasks", "dialogues"
    ]
  }
}
```

### meta/episode_metadata.json

```json
{
  "robot_spec": {
    "robot_name": "mobile_tower_dual_linkerhand_l20",
    "parts": {
      "base":       { "joint_dim": 3,  "control_dim": 3 },
      "lift":       { "joint_dim": 1,  "control_dim": 1 },
      "head":       { "joint_dim": 2,  "control_dim": 2 },
      "left_arm":   { "joint_dim": 7,  "control_dim": 7 },
      "left_hand":  { "joint_dim": 20, "control_dim": 16 },
      "right_arm":  { "joint_dim": 7,  "control_dim": 7 },
      "right_hand": { "joint_dim": 20, "control_dim": 16 }
    }
  },
  "control_mapping": [
    {
      "path": "base.base_vel",
      "part": "base",
      "field": "base_vel",
      "dim": 3,
      "in_state": true,
      "in_action": true,
      "reference_link": "base_link",
      "unit": "m_s_rad_s",
      "mode": "velocity"
    },
    {
      "path": "lift.joint_pos",
      "part": "lift",
      "field": "joint_pos",
      "dim": 1,
      "in_state": true,
      "in_action": true,
      "joints": ["torso_lift_joint"],
      "unit": "m",
      "mode": "absolute"
    },
    {
      "path": "head.joint_pos",
      "part": "head",
      "field": "joint_pos",
      "dim": 2,
      "in_state": true,
      "in_action": true,
      "joints": ["head_pan_joint", "head_tilt_joint"],
      "unit": "rad",
      "mode": "absolute"
    },
    {
      "path": "left_arm.joint_pos",
      "part": "left_arm",
      "field": "joint_pos",
      "dim": 7,
      "in_state": true,
      "in_action": true,
      "joints": ["left_arm_j1", "left_arm_j2", "left_arm_j3", "left_arm_j4", "left_arm_j5", "left_arm_j6", "left_arm_j7"],
      "unit": "rad",
      "mode": "absolute"
    },
    {
      "path": "left_hand.hand_joint_pos",
      "part": "left_hand",
      "field": "hand_joint_pos",
      "dim": 20,
      "in_state": true,
      "in_action": false,
      "unit": "rad",
      "mode": "absolute"
    },
    {
      "path": "left_hand.hand_actuator_pos",
      "part": "left_hand",
      "field": "hand_actuator_pos",
      "dim": 16,
      "in_state": false,
      "in_action": true,
      "unit": "rad",
      "mode": "absolute"
    },
    {
      "path": "right_arm.joint_pos",
      "part": "right_arm",
      "field": "joint_pos",
      "dim": 7,
      "in_state": true,
      "in_action": true,
      "joints": ["right_arm_j1", "right_arm_j2", "right_arm_j3", "right_arm_j4", "right_arm_j5", "right_arm_j6", "right_arm_j7"],
      "unit": "rad",
      "mode": "absolute"
    },
    {
      "path": "right_hand.hand_joint_pos",
      "part": "right_hand",
      "field": "hand_joint_pos",
      "dim": 20,
      "in_state": true,
      "in_action": false,
      "unit": "rad",
      "mode": "absolute"
    },
    {
      "path": "right_hand.hand_actuator_pos",
      "part": "right_hand",
      "field": "hand_actuator_pos",
      "dim": 16,
      "in_state": false,
      "in_action": true,
      "unit": "rad",
      "mode": "absolute"
    }
  ],
  "camera_spec": {
    "head_rgbd": {
      "view_type": "ego",
      "mount_part": "head",
      "mount_link": "head_link",
      "resolution": [720, 1280],
      "fps": 30,
      "depth_scale": 0.001
    },
    "exterior_third_person": {
      "view_type": "exterior",
      "mount_part": "env",
      "resolution": [720, 1280],
      "fps": 30
    }
  },
  "tactile_spec": {
    "left_hand_array": {
      "type": "array",
      "sensor_model_id": "sharpa_tacmap_sim",
      "mount_part": "left_hand",
      "mount_link": "left_hand_palm",
      "shape": [120, 3],
      "sampling_hz": 200,
      "storage_mode": "zarr_high_freq",
      "taxel_layout": "meta/tactile_refs/left_hand_taxels_3d.json"
    },
    "right_hand_array": {
      "type": "array",
      "sensor_model_id": "sharpa_tacmap_sim",
      "mount_part": "right_hand",
      "mount_link": "right_hand_palm",
      "shape": [120, 3],
      "sampling_hz": 200,
      "storage_mode": "zarr_high_freq",
      "taxel_layout": "meta/tactile_refs/right_hand_taxels_3d.json"
    }
  }
}
```

### meta/annotations/subtasks.parquet

```json
{"episode_index": 0, "start_frame": 0,  "end_frame": 85,  "label": "navigate_to_table",     "description": {"en": "Move base to kitchen counter", "zh": "移动底盘至厨房台面前"}}
{"episode_index": 0, "start_frame": 86, "end_frame": 140, "label": "adjust_lift_and_grasp", "description": {"en": "Raise lift and grasp mug with tactile feedback", "zh": "升高立柱并借助触觉反馈抓起马克杯"}}
```
