#!/usr/bin/env python3
"""Fast checks on what is committed in a Unity game's repository. Standard library and git only; never needs the LFS files.

    python tools/repo_checks.py [repo-checks.json]      from anywhere in the game's repository

The settings are the game's (see repo-checks.example.json). A check without its setting is skipped, and says so.

  lfs     every file that .gitattributes sends to Git LFS is stored as an LFS pointer
  meta    every file and folder under "assets" has its .meta, and no .meta is left without its asset
  stray   nothing from a folder that isn't tracked, no model weights, and no large file outside LFS
  json    every .json file parses

It looks at the index: what is committed or staged, not what you haven't added. A game that checks more can import this
file and call run() with its own checks. Exit code: 0 everything passed, 1 a check failed, 2 nothing could be checked.
"""
import json
import os
import re
import subprocess
import sys

VERSION = 1
POINTER = b"version https://git-lfs.github.com/spec/v1"
WEIGHTS = re.compile(r"\.(safetensors|ckpt|pt|pth|onnx|gguf)$", re.I)
KNOWN = {"assets", "untracked", "large_mb", "large_ok", "weights", "json_skip"}


def git(*args, given=None):
    return subprocess.run(["git", *args], check=True, capture_output=True, input=given).stdout


class Repo:
    def __init__(self):
        self.sha = {}
        for entry in git("ls-files", "-s", "-z").decode("utf-8", "surrogateescape").split("\0"):
            if entry:
                about, path = entry.split("\t", 1)
                mode, sha, _stage = about.split()
                if mode != "160000":            # a submodule is a repository of its own
                    self.sha[path] = sha
        self.files = sorted(self.sha)
        out = git("check-attr", "--cached", "-z", "filter", "--stdin", given="\0".join(self.files).encode("utf-8", "surrogateescape")).decode("utf-8", "surrogateescape").split("\0")
        self.lfs = {path for path, value in zip(out[0::3], out[2::3]) if value == "lfs"}
        sizes = git("cat-file", "--batch-check=%(objectsize)", given="\n".join(self.sha[f] for f in self.files).encode() + b"\n").split()
        self.size = {f: int(s) for f, s in zip(self.files, sizes)} if self.files else {}

    def read(self, files):
        """{path: bytes} from the index, so a file that is changed but not added doesn't count."""
        files = list(files)
        if not files:
            return {}
        raw = git("cat-file", "--batch", given="\n".join(self.sha[f] for f in files).encode() + b"\n")
        out, pos = {}, 0
        for f in files:
            line = raw.index(b"\n", pos)
            size = int(raw[pos:line].split()[2])
            out[f] = raw[line + 1:line + 1 + size]
            pos = line + 1 + size + 1
        return out


def check_lfs(repo, _settings):
    # a pointer is about 130 bytes, so a larger one needs no reading
    small = repo.read(f for f in repo.files if f in repo.lfs and 0 < repo.size[f] < 1024)
    return [f"not stored in LFS (commit it with git-lfs installed): {f}"
            for f in repo.files if f in repo.lfs and repo.size[f] and not small.get(f, b"").startswith(POINTER)]


def check_meta(repo, settings):
    top = settings["assets"].strip("/") + "/"
    # Unity skips names that start with "." or end with "~", and everything inside such folders
    under = [f[len(top):] for f in repo.files if f.startswith(top)]
    under = [f for f in under if not any(p.startswith(".") or p.endswith("~") for p in f.split("/"))]
    if not under:
        return [f'no files under "{top}": is "assets" right?']
    metas = {f[:-5] for f in under if f.endswith(".meta")}
    things = {f for f in under if not f.endswith(".meta")}
    for f in list(things):
        parts = f.split("/")[:-1]
        things.update("/".join(parts[:i]) for i in range(1, len(parts) + 1))
    return ([f"missing .meta: {top}{t}.meta" for t in sorted(things - metas)]
            + [f".meta without its asset (delete it, or commit the asset): {top}{m}.meta" for m in sorted(metas - things)])


def check_stray(repo, settings):
    errors, limit = [], settings.get("large_mb", 10)
    for f in repo.files:
        for folder, why in settings.get("untracked", {}).items():
            if f.startswith(folder.strip("/") + "/"):
                errors.append(f"{folder} is not tracked ({why}): {f}")
        if WEIGHTS.search(f) and not settings.get("weights", False):
            errors.append(f"model weights are not tracked: {f}")
        elif f not in repo.lfs and repo.size[f] > limit * 1024 * 1024 and not f.startswith(tuple(settings.get("large_ok", []))):
            errors.append(f"large file outside LFS ({repo.size[f] // (1024 * 1024)} MB): {f}")
    return errors


def check_json(repo, settings):
    errors = []
    skip = tuple(settings.get("json_skip", []))
    for f, raw in repo.read(f for f in repo.files if f.lower().endswith(".json") and f not in repo.lfs and not f.startswith(skip or ("\0",))).items():
        try:
            json.loads(raw.decode("utf-8-sig"))
        except ValueError as e:
            errors.append(f"invalid JSON: {f}: {e}")
    return errors


def run(settings, more=None):
    """Runs the checks, and those in `more`: {name: function(files) -> list of errors}. Returns the exit code."""
    unknown = set(settings) - KNOWN - {"_about"}
    if unknown:
        print(f"unknown settings: {', '.join(sorted(unknown))}. Known: {', '.join(sorted(KNOWN))}")
        return 2
    os.chdir(git("rev-parse", "--show-toplevel").decode().strip())
    repo = Repo()
    if not repo.files:
        print("nothing is committed or added here, so nothing was checked.")
        return 2
    results = {"lfs": check_lfs(repo, settings), "meta": check_meta(repo, settings) if settings.get("assets") else None,
               "stray": check_stray(repo, settings), "json": check_json(repo, settings)}
    for name, check in (more or {}).items():
        results[name] = check(repo.files)
    for name, errors in results.items():
        if errors is None:
            print(f'skipped {name}: no "assets" in the settings')
            continue
        print(f"FAIL {name}: {len(errors)}" if errors else f"ok   {name}")
        for e in errors[:200]:
            print(f"  {e}")
            if os.environ.get("GITHUB_ACTIONS"):
                print(f"::error title=check {name}::{e}")
        if len(errors) > 200:
            print(f"  and {len(errors) - 200} more")
    print(f"{len(repo.files)} tracked files checked.")
    return 1 if any(results.values()) else 0


def main(argv):
    try:
        file = argv[0] if argv else os.path.join(git("rev-parse", "--show-toplevel").decode().strip(), "repo-checks.json")
        with open(file, encoding="utf-8-sig") as f:
            settings = json.load(f)
        if not isinstance(settings, dict):
            raise ValueError("the settings are not an object")
        return run(settings)
    except (OSError, ValueError, subprocess.CalledProcessError) as e:
        print(f"nothing checked: {e}")
        return 2


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace")
    sys.exit(main(sys.argv[1:]))
