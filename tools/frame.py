#!/usr/bin/env python3
"""Frame a portrait photo as head and shoulders, and cut out the background.

    python3 tools/frame.py SOURCE OUTDIR [--zoom 1.0] [--face x,y,w,h] [--up 0]

Finds the largest face (OpenCV), crops a 4:5 box around it (face about 37% of
the width, eyes a bit above the middle), writes OUTDIR/photo.jpg and
OUTDIR/mask.png (U^2-Net, see mask.py) and prints the crop box as JSON.
--zoom > 1 frames tighter, < 1 looser. --face overrides detection (source px).
--up moves the box up (fraction of its height). Needs opencv-python, pillow,
numpy, onnxruntime.
"""
import argparse
import json
import os
import sys

import cv2
import numpy as np
from PIL import Image, ImageOps

sys.path.insert(0, os.path.dirname(__file__))
from mask import session  # noqa: E402


def detect(img):
    g = cv2.cvtColor(np.asarray(img), cv2.COLOR_RGB2GRAY)
    k = min(1.0, 1200 / max(g.shape))
    small = cv2.resize(g, None, fx=k, fy=k) if k < 1 else g
    found = []
    for name in ("haarcascade_frontalface_default.xml", "haarcascade_frontalface_alt2.xml", "haarcascade_profileface.xml"):
        c = cv2.CascadeClassifier(cv2.data.haarcascades + name)
        f = c.detectMultiScale(small, scaleFactor=1.08, minNeighbors=6, minSize=(40, 40))
        if len(f):
            found = f
            break
    if not len(found):
        return None
    x, y, w, h = max(found, key=lambda r: r[2] * r[3])
    return [int(x / k), int(y / k), int(w / k), int(h / k)]


def frame(src, out, zoom=1.0, face=None, up=0.0):
    img = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
    W, H = img.size
    face = face or detect(img)
    if not face:
        sys.exit(f"no face found in {src}; pass --face x,y,w,h")
    fx, fy, fw, fh = face
    bw = 2.7 * fw / zoom
    bh = bw * 1.25
    cx = fx + fw / 2
    top = fy - 0.62 * fh / zoom - up * bh
    # shrink (keeping 4:5) if the box is larger than the photo, then slide it inside
    s = min(1.0, W / bw, H / bh)
    bw, bh = bw * s, bh * s
    x0 = min(max(0, cx - bw / 2), W - bw)
    y0 = min(max(0, top), H - bh)
    box = [round(x0), round(y0), round(x0 + bw), round(y0 + bh)]
    crop = img.crop(box)
    # keep detail: at most 1600 px tall, and small sources are upsampled to 1000
    th = min(1600, max(1000, crop.height))
    crop = crop.resize((round(crop.width * th / crop.height), th), Image.LANCZOS)
    os.makedirs(out, exist_ok=True)
    crop.save(os.path.join(out, "photo.jpg"), quality=93)
    # mask on the framed photo (more pixels on the person than on the full shot)
    sess = session()
    x = np.asarray(crop.resize((320, 320), Image.LANCZOS), dtype=np.float32)
    x = x / max(x.max(), 1e-6)
    x = (x - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
    x = x.transpose(2, 0, 1)[None].astype(np.float32)
    m = sess.run(None, {sess.get_inputs()[0].name: x})[0][0, 0]
    m = (m - m.min()) / max(m.max() - m.min(), 1e-6)
    Image.fromarray((m * 255).astype(np.uint8)).resize(crop.size, Image.LANCZOS).save(os.path.join(out, "mask.png"))
    info = {"source": os.path.basename(src), "sourceSize": [W, H], "face": face, "box": box, "photoSize": list(crop.size), "facePx": round(fw * th / (box[3] - box[1]))}
    print(json.dumps(info))
    return info


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("source")
    a.add_argument("outdir")
    a.add_argument("--zoom", type=float, default=1.0)
    a.add_argument("--up", type=float, default=0.0)
    a.add_argument("--face", type=lambda s: [int(v) for v in s.split(",")])
    o = a.parse_args()
    frame(o.source, o.outdir, o.zoom, o.face, o.up)
