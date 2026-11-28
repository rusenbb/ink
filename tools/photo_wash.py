#!/usr/bin/env python3
"""Watercolor wash for a photo drawing: the photo's own colors, pale and soft, under the ink.

    python3 tools/photo_wash.py <wide.png> <photo.jpg> <wide-color.png>

wide.png is the 1920x1080 still from tools/photos.ts (drawing 960 px high, centred).
Needs: opencv-python-headless, numpy.
"""
import sys, numpy as np, cv2
wide, photo, out = sys.argv[1:4]
W = cv2.imread(wide).astype(np.float32)/255; P = cv2.imread(photo)
H = 960; w = round(P.shape[1]*H/P.shape[0])
P = cv2.resize(P,(w,H),interpolation=cv2.INTER_AREA)
canvas = np.zeros((1080,1920,3),np.uint8); x0=(1920-w)//2; y0=60; canvas[y0:y0+H,x0:x0+w]=P
mask = np.zeros((1080,1920),np.float32); mask[y0:y0+H,x0:x0+w]=1
# soft watercolor: blur, raise saturation a little, lighten towards paper
c = cv2.bilateralFilter(canvas,15,60,15); c = cv2.GaussianBlur(c,(0,0),5)
hsv = cv2.cvtColor(c,cv2.COLOR_BGR2HSV).astype(np.float32); hsv[...,1]=np.clip(hsv[...,1]*1.05,0,255); hsv[...,2]=np.clip(hsv[...,2]*0.6+110,0,255)
c = cv2.cvtColor(hsv.astype(np.uint8),cv2.COLOR_HSV2BGR).astype(np.float32)/255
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
