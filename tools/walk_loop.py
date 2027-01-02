#!/usr/bin/env python3
"""Find the loop in a walk clip, and measure how far it walks.

    python tools/walk_loop.py FRAMES            a folder of cut-out PNGs, one per frame, in order of name
    python tools/walk_loop.py FRAMES --loop 50 127 --scale 0.857

The figure walks in place, to the right, while the camera follows. The foot on the ground then slides back exactly as
far as the figure should move in the game, or its feet slide. This measures that, and nothing else: cutting out, choosing
frames, starts, stops and hit frames are for the game.

Prints JSON. Lengths are in pixels of the clip times --scale:
  loop     [first, end]: play first up to but not including end; the frame at end is the first one again
  quality  how well it closes: 0 is perfect, 1 is no better than any two frames
  stride   how far one loop walks
  speed    the same per frame of the clip
  sure     the part of the steps that it goes by: below about 0.6, look at the feet yourself

Exit code: 0 measured, 2 nothing could be measured. Needs numpy and Pillow. It knows no game: what differs is an option.
"""
import argparse, glob, json, os, sys
import numpy as np
from PIL import Image

VERSION = 1
SOLID = 60                 # alpha from here on is figure


def read(folder, inverted=False):
    """The frames as RGBA arrays. inverted: ComfyUI saves a mask the other way round."""
    out = []
    for f in sorted(glob.glob(os.path.join(glob.escape(folder), "*.png"))):
        a = np.array(Image.open(f).convert("RGBA"))
        if inverted: a[..., 3] = 255 - a[..., 3]
        out.append(a)
    if len({a.shape for a in out}) > 1: raise ValueError("the frames are not one size")
    return out


class Walk:
    """What is needed to know about each frame."""
    def __init__(self, frames):
        if len(frames) < 3: raise ValueError(f"{len(frames)} frames: too few for a walk")
        self.n = len(frames); M = [f[..., 3] > SOLID for f in frames]
        self.h, self.w = M[0].shape
        self.ok = [bool(m.sum() > 50) for m in M]
        if not all(self.ok): raise ValueError(f"frame {self.ok.index(False)} is empty")
        rows = [np.where(m.any(1))[0] for m in M]
        self.top = [int(r[0]) for r in rows]; self.foot = [int(r[-1]) for r in rows]
        self.tall = float(np.median([b - t for t, b in zip(self.top, self.foot)]))
        self.body = self._body(M)
        self.small = self._small(frames)
        self.ground = [self._ground(m, b) for m, b in zip(M, self.foot)]

    def _body(self, M):
        """The middle of the trunk. It barely moves in a walk in place, so what it does move is the camera's doing."""
        x = []
        for m, t in zip(M, self.top):
            xs = np.where(m[int(t + .25 * self.tall): int(t + .5 * self.tall)])[1]
            x.append(float(np.median(xs)) if len(xs) else np.nan)
        x = np.array(x); bad = np.isnan(x)
        if bad.all(): raise ValueError("no body found")
        x[bad] = np.interp(np.where(bad)[0], np.where(~bad)[0], x[~bad])
        return np.convolve(np.pad(x, 3, mode="edge"), np.ones(7) / 7, mode="valid")

    def _small(self, frames):
        """Small pictures with the trunk in the middle and the feet at the bottom, so a camera that drifts doesn't count."""
        half, tall = int(self.tall * .6), int(self.tall * 1.1); k = 72 / tall; out = []
        for f, b, x in zip(frames, self.foot, self.body):
            box = (int(round(x)) - half, b - tall, int(round(x)) + half, b)
            im = Image.fromarray(f).crop(box).resize((max(8, int(2 * half * k)), 72), Image.BILINEAR)
            a = np.asarray(im).astype(np.float32); out.append(np.dstack([a[..., :3] * a[..., 3:] / 255, a[..., 3]]))
        return np.stack(out)

    def _ground(self, m, foot):
        """Which columns touch the ground, weighted by how much."""
        return m[max(0, foot - max(4, int(self.tall * .022))): foot + 1].sum(0).astype(np.float32)

    def apart(self, i, j): return float(np.abs(self.small[i] - self.small[j]).mean())


def find_loop(walk, shortest, longest, begin=0):
    """(first, end, quality) of the stretch whose end runs into its beginning."""
    last = walk.n - 2; longest = min(longest, last - begin)
    if longest < shortest: raise ValueError(f"{walk.n} frames from {begin} on hold no loop of {shortest} or more")
    # two frames in a row, so that it also moves on in the same way
    cost = {}
    for a in range(begin, last - shortest + 1):
        for L in range(shortest, min(longest, last - a) + 1): cost[a, L] = (2 * walk.apart(a, a + L) + walk.apart(a + 1, a + L + 1)) / 3
    usual = float(np.median(list(cost.values()))); best = min(cost, key=cost.get)
    # A loop of two rounds closes as well as one: take the shortest that is nearly as good.
    for L in range(shortest, int(best[1] * .6) + 1):
        a = min((a for a, l in cost if l == L), key=lambda a: cost[a, L])
        if cost[a, L] <= cost[best] * 1.15 + usual * .04: best = (a, L); break
    return best[0], best[0] + best[1], cost[best] / max(usual, 1e-6)


def slide(a, b, far):
    """How far the ground moved back from one frame to the next, to a part of a pixel: the shift where the feet fit best."""
    fit = np.array([float(np.dot(a[s:], b[:len(b) - s])) for s in range(far + 2)]); k = int(np.argmax(fit[:far + 1]))
    if fit[k] <= 0: return None
    if k == 0: return 0.
    l, m, r = fit[k - 1], fit[k], fit[k + 1]; bend = l - 2 * m + r
    return k + (0. if bend == 0 else float(np.clip(.5 * (l - r) / bend, -.5, .5)))


def measure(walk, first, end):
    """(stride, sure): how far the figure walks from frame first to frame end, in pixels of the clip, and the part of the
    steps that it goes by.

    The planted foot slides back evenly. Where the feet change over, the picture of the ground jumps and a step means
    nothing. So take the value that most steps agree on, and the average of those near it."""
    if not 0 <= first < end < walk.n: raise ValueError(f"the loop {first} to {end} is not inside the {walk.n} frames")
    still = np.array([walk.apart(i, i + 1) for i in range(first, end)])
    # Drafts hold each picture for a frame or two; then look two frames ahead, or every other step is nothing.
    ahead = 2 if (still < .45 * np.percentile(still, 70)).mean() > .3 else 1
    far = int(walk.tall * (.12 + .03 * ahead)); steps = []
    for i in range(first, min(end, walk.n - ahead)):
        s = slide(walk.ground[i], walk.ground[i + ahead], far)
        if s is not None: steps.append(s + walk.body[i + ahead] - walk.body[i])      # a camera that lags behind adds to it
    seen = np.array([s for s in steps if s > .5 * ahead])
    if len(seen) < 3: raise ValueError("the feet don't slide back, so there is no walk to measure")
    usual = max(seen, key=lambda m: int(((seen > m * .85) & (seen < m * 1.15)).sum()))
    near = seen[(seen > usual * .6) & (seen < usual * 1.5)]
    return float(near.mean()) / ahead * (end - first), len(near) / (end - first)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("frames"); p.add_argument("--inverted", action="store_true", help="the alpha is the wrong way round, as ComfyUI saves it")
    p.add_argument("--loop", nargs=2, type=int, metavar=("FIRST", "END"), help="measure this one instead of looking for it")
    p.add_argument("--begin", type=int, default=0, help="a loop may start from this frame, after setting off")
    p.add_argument("--shortest", type=int, default=20, help="frames in a loop at least (default 20)")
    p.add_argument("--longest", type=int, default=90, help="and at most (default 90)")
    p.add_argument("--scale", type=float, default=1., help="pixels in the game for one in the clip")
    o = p.parse_args()
    try:
        walk = Walk(read(o.frames, o.inverted))
        if o.loop: first, end = o.loop; quality = None
        else: first, end, quality = find_loop(walk, o.shortest, o.longest, o.begin)
        stride, sure = measure(walk, first, end)
    except (ValueError, OSError) as e:
        print(f"nothing measured: {e}", file=sys.stderr); return 2
    print(json.dumps({"loop": [first, end], "quality": None if quality is None else round(quality, 3), "stride": round(stride * o.scale, 1),
                      "speed": round(stride * o.scale / (end - first), 2), "sure": round(sure, 2), "frames": walk.n, "version": VERSION}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
