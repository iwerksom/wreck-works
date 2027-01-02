"""Every check has to fail on a mistake that is made here on purpose.  python3 tools/test_repo_checks.py"""
import contextlib, io, os, subprocess, tempfile, unittest
import repo_checks as rc

GOOD = {
    ".gitattributes": "*.png filter=lfs\n", "G/Assets/a.txt": "a", "G/Assets/a.txt.meta": "m", "G/Assets/Art.meta": "m",
    "G/Assets/Art/p.png": rc.POINTER.decode() + "\noid sha256:0\nsize 9\n", "G/Assets/Art/p.png.meta": "m",
    "G/Assets/Samples~/x.txt": "no meta needed", "data/a.json": "\ufeff{}", "æ ø.txt": "a name with letters and a space",
}
SETTINGS = {"assets": "G/Assets", "untracked": {"Images": "backups"}, "large_mb": 1, "large_ok": ["docs/"]}


class Test(unittest.TestCase):
    def check(self, files, settings=SETTINGS, **more):
        here = os.getcwd()
        with tempfile.TemporaryDirectory() as d:
            try:
                os.chdir(d)
                git = lambda *a: subprocess.run(["git", "-c", "filter.lfs.clean=", "-c", "filter.lfs.smudge=", "-c", "filter.lfs.process=", "-c", "filter.lfs.required=false", *a], check=True, capture_output=True)
                git("init", "-q")
                for name, text in files.items():
                    if text is None: continue
                    os.makedirs(os.path.dirname(name) or ".", exist_ok=True)
                    with open(name, "w", encoding="utf-8", newline="") as f: f.write(text)
                if files: git("add", "-A")
                out = io.StringIO()
                with contextlib.redirect_stdout(out): code = rc.run(settings, **more)
                return code, out.getvalue()
            finally:
                os.chdir(here)

    def test_good(self):
        code, out = self.check(GOOD); self.assertEqual(code, 0, out); self.assertIn(f"{len(GOOD)} tracked files checked.", out)

    def test_each_mistake_is_found(self):
        for name, mistake, words in (
            ("lfs", {"G/Assets/Art/p.png": "a picture"}, "not stored in LFS"),
            ("lfs", {"G/Assets/Art/p.png": "x" * 5000}, "not stored in LFS"),
            ("meta", {"G/Assets/a.txt.meta": None}, "missing .meta: G/Assets/a.txt.meta"),
            ("meta", {"G/Assets/Art.meta": None}, "missing .meta: G/Assets/Art.meta"),
            ("meta", {"G/Assets/gone.txt.meta": "m"}, "without its asset"),
            ("stray", {"Images/x.txt": "x"}, "Images is not tracked (backups)"),
            ("stray", {"m/best.safetensors": "x"}, "model weights"),
            ("stray", {"big.bin": "x" * 2_000_000}, "large file outside LFS (1 MB)"),
            ("json", {"data/a.json": "{"}, "invalid JSON: data/a.json"),
        ):
            with self.subTest(words):
                code, out = self.check({**GOOD, **mistake})
                self.assertEqual(code, 1, out); self.assertIn(f"FAIL {name}: 1\n", out); self.assertIn(words, out); self.assertEqual(out.count("FAIL"), 1, out)

    def test_settings(self):
        self.assertEqual(self.check({**GOOD, "docs/big.bin": "x" * 2_000_000})[0], 0)
        self.assertEqual(self.check({**GOOD, "data/a.json": "{"}, {**SETTINGS, "json_skip": ["data/"]})[0], 0)
        self.assertIn("skipped meta", self.check(GOOD, {})[1])
        self.assertEqual(self.check(GOOD, {"asets": "G"})[0], 2)
        self.assertEqual(self.check(GOOD, {"assets": "Wrong"})[0], 1)
        self.assertEqual(self.check({})[0], 2)

    def test_a_game_adds_its_own(self):
        code, out = self.check(GOOD, more={"names": lambda files: [f for f in files if " " in f]})
        self.assertEqual(code, 1); self.assertIn("FAIL names: 1", out)


if __name__ == "__main__":
    unittest.main()
