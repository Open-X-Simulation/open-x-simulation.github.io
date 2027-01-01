# /// script
# requires-python = ">=3.10"
# dependencies = ["pyarrow>=19", "av>=13.1", "numpy>=1.26"]
# ///
"""Makes a small dataset in OXS-Format v1.0 that the verifier passes:  uv run sample.py FOLDER
10 seconds long: the example to download on precheck.html. With --long exactly two hours, at one frame per second:
what the tests hand in."""
import json
import sys
from pathlib import Path

import av
import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

EPISODES = 2


def vectors(values):
    return pa.FixedSizeListArray.from_arrays(pa.array(values.astype("float32").ravel()), values.shape[1])


def video(path, frames, fps):
    path.parent.mkdir(parents=True)
    with av.open(str(path), "w") as out:
        stream = out.add_stream("h264", rate=fps)
        stream.width, stream.height, stream.pix_fmt = 64, 48, "yuv420p"
        for i in range(frames):
            image = np.full((48, 64, 3), 40, "uint8")
            x = i * 2 % 56
            image[20:28, x : x + 8] = (240, 180, 40)
            out.mux(stream.encode(av.VideoFrame.from_ndarray(image, format="rgb24")))
        out.mux(stream.encode())


def make(root, long=False):
    fps, length = (1, 3601) if long else (10, 51)
    total, span = EPISODES * length, length / fps
    hours = EPISODES * (length - 1) / fps / 3600

    def entry(path, dim, state, action, unit):
        part, field = path.split(".")
        return {"path": path, "part": part, "field": field, "dim": dim, "in_state": state, "in_action": action, "unit": unit}

    card = {
        "schema_version": "OXS-Format-v1.0",
        "dataset_id": "ExampleLab/drawer",
        "display_name": "Open the drawer",
        "stage": "2_schema_check",
        "affiliation": "Example Lab",
        "contact_email": "data@example.edu",
        "authors": [{"name": "Ada Example", "email": "ada@example.edu", "openreview_id": "~Ada_Example1"}],
        "filed_at": "2026-12-20T10:00:00Z",
        "updated_at": "2026-12-24T12:00:00Z",
        "access_tier": "open",
        "license": "CC-BY-NC-4.0",
        "physics_simulators": [{"name": "MuJoCo", "version": "3.2.0"}],
        "render_engines": [{"name": "MuJoCo", "version": "3.2.0"}],
        "domain_categories": ["manipulation"],
        "embodiment_types": ["single_arm"],
        "generation_sources": ["teleop"],
        "compliance_level": "level_1",
        "statistics": {
            "total_episodes": EPISODES,
            "total_frames": total,
            "total_duration_hours": round(hours, 4),
            "success_rate": 1.0,
            "modalities_present": ["rgb", "joint_pos"],
        },
    }
    meta = {
        "robot_spec": {"robot_name": "example_arm", "parts": {"arm": {"joint_dim": 7, "control_dim": 7}, "gripper": {"joint_dim": 2, "control_dim": 1}}},
        "control_mapping": [
            entry("arm.joint_pos", 7, True, True, "rad"),
            entry("gripper.joint_pos", 2, True, False, "m"),
            entry("gripper.gripper_pos", 1, False, True, "normalized"),
        ],
        "camera_spec": {"exterior_front": {"view_type": "exterior", "mount_part": "env", "resolution": [48, 64], "fps": fps}},
    }
    (root / "meta/episodes/chunk-000").mkdir(parents=True)
    (root / "data/chunk-000").mkdir(parents=True)
    (root / "meta/dataset_card.json").write_text(json.dumps(card, indent=2) + "\n")
    (root / "meta/episode_metadata.json").write_text(json.dumps(meta, indent=2) + "\n")
    (root / "meta/tasks.jsonl").write_text(json.dumps({"task_index": 0, "task": {"en": "Open the drawer", "zh": "打开抽屉"}}, ensure_ascii=False) + "\n")

    camera = "videos/observation.images.exterior_front/"
    episodes = [
        {
            "episode_index": e, "task_index": 0, "length": length, "split": "train",
            "generation_source": "teleop", "verification.source_success": True,
            "dataset_from_index": e * length, "dataset_to_index": (e + 1) * length,
            camera + "chunk_index": 0, camera + "file_index": 0,
            camera + "from_timestamp": e * span, camera + "to_timestamp": (e + 1) * span,
        }
        for e in range(EPISODES)
    ]  # fmt: skip
    pq.write_table(pa.Table.from_pylist(episodes), root / "meta/episodes/chunk-000/file-000.parquet")

    step = np.tile(np.arange(length), EPISODES)
    share = step / (length - 1)
    joints = np.sin(share[:, None] * np.arange(1, 8))
    data = {
        "episode_index": pa.array(np.repeat(np.arange(EPISODES), length), pa.int64()),
        "frame_index": pa.array(step, pa.int64()),
        "timestamp": pa.array(step / fps, pa.float64()),
        "observation.state.arm.joint_pos": vectors(joints),
        "observation.state.gripper.joint_pos": vectors(np.stack([share, share], 1) * 0.04),
        "action.arm.joint_pos": vectors(joints),
        "action.gripper.gripper_pos": vectors(share[:, None]),
    }
    pq.write_table(pa.table(data), root / "data/chunk-000/file-000.parquet")
    video(root / camera / "chunk-000/file-000.mp4", total, fps)


if __name__ == "__main__":
    make(Path(sys.argv[1]), "--long" in sys.argv)
