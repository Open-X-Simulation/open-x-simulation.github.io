# /// script
# requires-python = ">=3.10"
# dependencies = ["requests>=2.28", "modelscope-hub==0.7.3"]
# ///
"""For the organising team: what contributors handed in, and taking it into the organisation.

    uv run publish.py                 the list
    uv run publish.py --check         do the repositories still hold what was handed in?
    uv run publish.py 12              dataset 12: fetch it, check every SHA-256, run the verifier on it, copy it to the
                                      organisation, accept it
    uv run publish.py 12 --anyway     the same, even if the verifier does not pass it
    uv run publish.py 12 --no-copy    accept it as it stands in the contributor's repository
    uv run publish.py 12 --give-back  let the contributor change it again

Needs OXS_TEAM_KEY; copying also needs `uvx --from modelscope-hub==0.7.3 ms login` with an account that may write to the
organisation, a good connection to ModelScope and room for the dataset. Interrupted? Run it again: files already fetched
or copied are kept. Copies are private; making them public and adding them to the collection is done by hand on ModelScope.
"""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

API = os.environ.get("OXS_API", "https://upload.open-x-simulation.com")
HUB = os.environ.get("OXS_HUB", "https://www.modelscope.cn")
TOKEN_FILE = "oxs_token.txt"
ADDED = {".gitattributes", "README.md"}  # ModelScope puts these into every repository
VERIFIER = Path(__file__).resolve().parents[2] / "assets/precheck/oxs-validate-supplier-v1.zip"


def ask(method, path, body=None):
    r = requests.request(method, API + path, json=body, headers={"Authorization": "Bearer " + os.environ["OXS_TEAM_KEY"]}, timeout=(15, 120))
    if not r.ok:
        sys.exit(f"The submission service answered {r.status_code}: {r.text[:300]}")
    return r.json()


def listed(repo, revision):
    files, page = [], 1
    while True:
        r = requests.get(f"{HUB}/api/v1/datasets/{repo}/repo/tree", params={"Revision": revision, "Recursive": "True", "PageNumber": page, "PageSize": 500}, timeout=(15, 120))
        r.raise_for_status()
        got = r.json()["Data"]["Files"]
        files += [f for f in got if f["Type"] == "blob"]
        if len(got) < 500:
            return files
        page += 1


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        while block := fh.read(1 << 20):
            h.update(block)
    return h.hexdigest()


def fetch(root, repo, revision, f):
    path = root / f["Path"]
    if path.is_file() and sha256(path) == f["Sha256"]:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name("." + path.name + ".part")
    with requests.get(f"{HUB}/api/v1/datasets/{repo}/repo", params={"Revision": revision, "FilePath": f["Path"]}, stream=True, timeout=(30, 300)) as r, open(part, "wb") as out:
        r.raise_for_status()
        for block in r.iter_content(1 << 20):
            out.write(block)
    if sha256(part) != f["Sha256"]:
        sys.exit(f"{f['Path']} did not arrive as it is listed. Run this again.")
    part.rename(path)


def matching(files, digest):
    """The files of the repository that are the dataset: those the fingerprint fits (see matching in src/worker.js)."""
    files = sorted((f for f in files if f["Path"] != TOKEN_FILE), key=lambda f: f["Path"])
    for without in (set(), ADDED, {".gitattributes"}, {"README.md"}):
        some = [f for f in files if f["Path"] not in without]
        listing = json.dumps([[f["Path"], f["Size"], f["Sha256"]] for f in some], ensure_ascii=False, separators=(",", ":"))
        if hashlib.sha256(listing.encode()).hexdigest() == digest:
            return some
    sys.exit("The repository no longer has what was handed in. Ask the contributor to hand it in again.")


def verify(root, digest, work):
    """The contributor's token could be made up; this is our own run of the same verifier."""
    kit, out = work / "verifier", work / f"report-{root.name}"
    shutil.rmtree(kit, ignore_errors=True)
    shutil.rmtree(out, ignore_errors=True)
    zipfile.ZipFile(VERIFIER).extractall(kit)
    scripts = next(kit.rglob("oxs.py")).parent
    command = ["uv", "run", "--quiet", "--no-project", "--python", "3.12", "--with-requirements", str(scripts / "requirements.txt"), "python", str(scripts / "oxs.py")]
    run = subprocess.run([*command, "preflight", str(root), "--out", str(out)], stdout=subprocess.PIPE, text=True)
    if run.returncode not in (0, 2, 3):
        sys.exit("The verifier did not finish.")
    result = json.loads(run.stdout)
    print(f"Verifier: format {result['format_status']}, duration {result['eligibility']['status']}. {result['html_report_path']}")
    return result["format_status"] == "PASS" and result["eligibility"]["status"] == "ELIGIBLE" and result["dataset_sha256"] == digest


def copy(sub, target, work, anyway):
    from modelscope_hub import HubApi

    files = matching(listed(sub["repo"], sub["revision"]), sub["digest"])
    for f in files:
        if ".." in f["Path"].split("/"):
            sys.exit(f"Path not allowed: {f['Path']}")
    root = work / f"{sub['id']}-{sub['digest'][:12]}"
    print(f"{sub['repo']}@{sub['revision']} -> {target}: {len(files)} files, {sub['bytes'] / 1e9:.2f} GB")
    with ThreadPoolExecutor(4) as pool:
        for n, _ in enumerate(pool.map(lambda f: fetch(root, sub["repo"], sub["revision"], f), files), 1):
            if n % 100 == 0 or n == len(files):
                print(f"  fetched {n} of {len(files)}", flush=True)
    (root / TOKEN_FILE).unlink(missing_ok=True)  # there from an earlier run
    if not verify(root, sub["digest"], work) and not anyway:
        sys.exit("Not accepted. Send the contributor what the report says, or run this with --anyway.")
    (root / TOKEN_FILE).write_text(sub["token"] + "\n")

    api = HubApi()
    if not api.repo_exists(target, "dataset"):
        api.create_repo(target, "dataset", visibility="private")
    api.upload_folder(repo_id=target, repo_type="dataset", folder_path=str(root), commit_message=f"{sub['dataset_id']}, from {sub['repo']}@{sub['revision']}")
    there = {f.path: f.size for f in api.list_repo_files(target, "dataset", recursive=True)}
    missing = [f["Path"] for f in files if there.get(f["Path"]) != f["Size"]]
    if missing:
        sys.exit(f"{len(missing)} file(s) did not arrive, e.g. {missing[0]}. Run this again.")
    shutil.rmtree(root)
    print(f"Copied: https://modelscope.cn/datasets/{target} (private)")


def main():
    parser = argparse.ArgumentParser(description="Datasets handed in to OXS.")
    parser.add_argument("id", type=int, nargs="?")
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--anyway", action="store_true")
    parser.add_argument("--no-copy", action="store_true")
    parser.add_argument("--give-back", action="store_true")
    parser.add_argument("--org", default="Open-X-Simulation")
    parser.add_argument("--repo", help="another target than <org>/<affiliation>__<dataset>, for trying things out")
    parser.add_argument("--work", type=Path, default=Path("oxs-work"), help="where the files are kept in between")
    args = parser.parse_args()
    subs = ask("GET", "/team/submissions")["submissions"]
    if not args.id:
        for s in reversed(subs):
            note = ""
            if args.check:
                now = ask("POST", f"/team/submissions/{s['id']}/check")
                note = "  unchanged" if now["same"] else f"  CHANGED {now.get('problem', '')}"
            print(f"{s['id']:>5}  {s['state']:<9} {s['bytes'] / 1e9:>9.2f} GB  {s['files']:>6} files  {s['dataset_id']}  https://modelscope.cn/datasets/{s['repo']}  invited {s['invited'] or '-'}{note}")
        return
    sub = next((s for s in subs if s["id"] == args.id), None)
    if not sub:
        sys.exit(f"There is no dataset {args.id}.")
    if args.give_back:
        ask("POST", f"/team/submissions/{args.id}/state", {"state": "submitted"})
        return
    if not args.no_copy:
        copy(sub, args.repo or args.org + "/" + sub["dataset_id"].replace("/", "__"), args.work, args.anyway)
    ask("POST", f"/team/submissions/{args.id}/state", {"state": "accepted", "digest": sub["digest"]})
    print(f"Accepted: {sub['dataset_id']}")


if __name__ == "__main__":
    main()
