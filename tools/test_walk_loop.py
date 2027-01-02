"""A drawn walker whose loop and stride are known.  python tools/test_walk_loop.py"""
import unittest
import numpy as np
import walk_loop as wl


def walker(n, half, speed, hold=1, drift=0., moving=True):
    """Two feet take turns: one is on the ground for `half` frames and slides back `speed` px a frame, the other swings."""
    out = []
    for k in range(n):
        i = (k // hold) * hold if moving else 0
        f = np.zeros((420, 400, 4), np.uint8); x0 = int(200 + drift * i)
        f[60:240, x0 - 35: x0 + 35] = (90, 60, 40, 255); f[60:100, x0 - 10: x0 + 30] = (220, 180, 150, 255)
        for foot, color in ((0, (30, 30, 30, 255)), (1, (80, 80, 160, 255))):
            t = (i + foot * half) % (2 * half); reach = speed * half / 2
            if t < half: x, up = reach - speed * t, 0                                       # on the ground
            else: u = (t - half) / half; x, up = -reach + 2 * reach * u, int(40 * np.sin(np.pi * u)) + 4
            x = int(round(x0 + x)); f[240:396 - up, x - 9: x + 9] = color; f[380 - up:400 - up, x - 12: x + 26] = color
        out.append(f)
    return out


class Test(unittest.TestCase):
    def near(self, got, want, part): self.assertLess(abs(got / want - 1), part, f"{got} is not {want}")

    def test_loop_and_stride(self):
        w = wl.Walk(walker(90, 16, 6)); first, end, quality = wl.find_loop(w, 20, 60)
        self.assertEqual(end - first, 32); self.assertLess(quality, .1)
        stride, sure = wl.measure(w, first, end); self.near(stride, 32 * 6, .04); self.assertGreater(sure, .8)

    def test_pictures_held_for_two_frames(self):
        w = wl.Walk(walker(100, 20, 5, hold=2)); first, end, _ = wl.find_loop(w, 20, 60)
        self.assertEqual(end - first, 40); self.near(wl.measure(w, first, end)[0], 200, .05)

    def test_a_camera_that_lags_behind_counts(self):
        w = wl.Walk(walker(70, 16, 6, drift=.5)); self.near(wl.measure(w, 10, 42)[0], 32 * 6, .05)

    def test_nothing_to_measure(self):
        with self.assertRaises(ValueError): wl.measure(wl.Walk(walker(60, 16, 6, moving=False)), 5, 37)
        with self.assertRaises(ValueError): wl.measure(wl.Walk(walker(40, 16, 6)), 20, 52)
        with self.assertRaises(ValueError): wl.find_loop(wl.Walk(walker(20, 16, 6)), 30, 60)
        with self.assertRaises(ValueError): wl.Walk([np.zeros((50, 50, 4), np.uint8)] * 5)


if __name__ == "__main__":
    unittest.main()
