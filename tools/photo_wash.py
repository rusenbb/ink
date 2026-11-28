#!/usr/bin/env python3
"""Watercolor wash for a photo drawing: the photo's own colors, pale and soft, under the ink.

    python3 tools/photo_wash.py <wide.png> <photo.jpg> <wide-color.png>
    python3 tools/photo_wash.py --full <cover.png> <cover-photo.png> <cover-color.png>

wide.png is the 1920x1080 still from tools/photos.ts (drawing 960 px high, centred).
--full: cover.png and cover-photo.png come from tools/photo_cover.ts (full-bleed, same size);
the wash then covers the whole frame, edge to edge, with no vignette.
Needs: opencv-python-headless, numpy.
"""
import sys, numpy as np, cv2

def soft(img, lift=110):
    """the photo as a soft watercolor: blur, a little more saturation, lightened towards paper"""
    c = cv2.bilateralFilter(img,15,60,15); c = cv2.GaussianBlur(c,(0,0),5)
    hsv = cv2.cvtColor(c,cv2.COLOR_BGR2HSV).astype(np.float32); hsv[...,1]=np.clip(hsv[...,1]*1.05,0,255); hsv[...,2]=np.clip(hsv[...,2]*0.6+lift,0,255)
    return cv2.cvtColor(hsv.astype(np.uint8),cv2.COLOR_HSV2BGR).astype(np.float32)/255

def blotch(h, w, seed, scales=(9, 23, 57)):
    """watercolor unevenness: smooth random field 0..1 (pigment pooling and thin spots)"""
    r = np.random.default_rng(seed); f = np.zeros((h, w), np.float32); t = 0
    for k, c in enumerate(scales):
        g = r.random((max(2, round(c * h / w)) + 1, c + 1)).astype(np.float32)
        f += cv2.resize(g, (w, h), interpolation=cv2.INTER_CUBIC) / (k + 1); t += 1 / (k + 1)
    f /= t
    return (f - f.min()) / (f.max() - f.min() + 1e-6)

def one_piece(edge):
    """The drawing's outline as alpha: one solid piece (largest part, holes filled), never touching
    the frame, with a soft anti-aliased wavy edge. No stray islands outside it, no holes inside."""
    h, w = edge.shape
    m = (edge > 0.5).astype(np.uint8)
    m[0, :] = m[-1, :] = m[:, 0] = m[:, -1] = 0
    # cut thin necks and specks, so nothing hangs on by a thread
    r = max(3, round(0.007 * w)) | 1
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (r, r)))
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m, 8)
    if n > 1:
        m = (lab == 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))).astype(np.uint8)
    # fill holes: everything not reachable from the frame's border is inside
    flood = m.copy(); mask = np.zeros((h + 2, w + 2), np.uint8)
    cv2.floodFill(flood, mask, (0, 0), 1)
    m = m | (1 - flood)
    a = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 1.2)
    a[:2, :] = a[-2:, :] = 0; a[:, :2] = a[:, -2:] = 0
    return a

if sys.argv[1] == "--full":
    cover, photo, out = sys.argv[2:5]
    W = cv2.imread(cover).astype(np.float32)/255
    h, w = W.shape[:2]
    P = cv2.resize(cv2.imread(photo),(w,h),interpolation=cv2.INTER_AREA)
    c = soft(P, 95)
    paper = np.median(W.reshape(-1,3),0)
    # the drawing's ragged edge (from photo_cover.ts), moved about so the color does not follow the ink exactly
    ep = cover.replace(".png", "-edge.png")
    try: edge = cv2.resize(cv2.imread(ep, cv2.IMREAD_GRAYSCALE), (w, h)).astype(np.float32)/255
    except Exception: edge = np.ones((h, w), np.float32)
    alpha = one_piece(edge)
    # uneven pigment: pools and thin spots, plus a fine grain; the wash fills the whole drawing
    grain = cv2.GaussianBlur(np.random.default_rng(5).random((h, w)).astype(np.float32), (0, 0), 1.2)
    a = (0.38 + 0.3 * blotch(h, w, 23, (6, 17, 41)) + 0.12 * (grain - 0.5))
    a = a[..., None]
    res = np.clip(W*((1-a) + a*(c/paper)),0,1)
    # outside the wavy edge there is no paper: transparent, so the page shows through
    rgba = np.dstack([res, alpha])
    cv2.imwrite(out,(rgba*255).astype(np.uint8))
    sys.exit()

wide, photo, out = sys.argv[1:4]
W = cv2.imread(wide).astype(np.float32)/255; P = cv2.imread(photo)
H = 960; w = round(P.shape[1]*H/P.shape[0])
P = cv2.resize(P,(w,H),interpolation=cv2.INTER_AREA)
canvas = np.zeros((1080,1920,3),np.uint8); x0=(1920-w)//2; y0=60; canvas[y0:y0+H,x0:x0+w]=P
mask = np.zeros((1080,1920),np.float32); mask[y0:y0+H,x0:x0+w]=1
c = soft(canvas)
# only where the drawing has ink nearby (keeps the vignette edge)
ink = 1-cv2.cvtColor((W*255).astype(np.uint8),cv2.COLOR_BGR2GRAY).astype(np.float32)/255
yy,xx=np.mgrid[0:1080,0:1920].astype(np.float32)
d=np.hypot(((xx-x0)/w-0.5)/0.56,((yy-y0)/H-0.5)/0.6)
vig=np.clip((1-d)/0.25,0,1)*mask
reach = cv2.GaussianBlur(np.clip(cv2.GaussianBlur(ink,(0,0),6)*4,0,1),(0,0),10)*vig
a = 0.42*reach[...,None]
paper = np.median(W.reshape(-1,3),0)
wash = (1-a) + a*(c/paper)
res = np.clip(W*wash,0,1)
cv2.imwrite(out,(res*255).astype(np.uint8))
