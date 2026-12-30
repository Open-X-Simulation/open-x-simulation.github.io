"""Which files on ModelScope are not the ones that were checked?

    python oxs_compare.py RESULT/local/manifest.json OWNER/NAME

RESULT is the folder the verifier wrote. The dataset must be public. Nothing is sent but the name of the dataset."""
import json
import sys
from urllib.parse import quote, urlencode
from urllib.request import urlopen

SITE = "https://www.modelscope.cn"
OURS = {"oxs_token.txt"}  # goes with the dataset, is not part of it
ADDED = {"README.md", ".gitattributes"}  # ModelScope puts these into every repository


def on_modelscope(site, repo):
    files, page, seen = {}, 1, 0
    while True:
        query = urlencode({"Revision": "master", "Recursive": "True", "PageNumber": page, "PageSize": 500})
        with urlopen(f"{site}/api/v1/datasets/{quote(repo)}/repo/tree?{query}", timeout=120) as answer:
            data = json.load(answer)["Data"]
        files.update({f["Path"]: (f["Size"], f["Sha256"]) for f in data["Files"] if f["Type"] == "blob"})
        seen, page = seen + len(data["Files"]), page + 1
        if not data["Files"] or seen >= data["TotalCount"]:
            return files


def main():
    args = sys.argv[1:]
    site = args.pop(args.index("--site") + 1) if "--site" in args else SITE
    args = [a for a in args if a != "--site"]
    if len(args) != 2:
        sys.exit(__doc__)
    with open(args[0], encoding="utf-8") as fh:
        checked = {path: (size, sha) for path, size, sha in json.load(fh)}
    there = on_modelscope(site, args[1])
    lines = [f"missing    {p}" for p in checked if p not in there]
    lines += [f"different  {p}" for p in checked if p in there and there[p] != checked[p]]
    lines += [f"extra      {p}" for p in there if p not in checked and p not in OURS | ADDED]
    for line in sorted(lines)[:200]:
        print(line)
    if lines:
        sys.exit(f"{len(lines)} file(s) differ. Upload the folder again, or run the check again if the change was meant.")
    print(f"The same {len(checked)} files.")


if __name__ == "__main__":
    main()
