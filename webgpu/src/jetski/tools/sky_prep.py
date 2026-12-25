"""Sky photos (Poly Haven, CC0) -> upper-half panoramas turned so the sun stands where the
baked light comes from.  python sky_prep.py IN.png OUT.webp SUN_U SUN_X SUN_Z"""
import sys, numpy as np
from PIL import Image
from scipy import ndimage as ndi
Image.MAX_IMAGE_PIXELS = None
a = Image.open(sys.argv[1]).convert('RGB').resize((4096, 2048), Image.LANCZOS); a = np.asarray(a)
u = float(sys.argv[3]); az = np.arctan2(float(sys.argv[5]), float(sys.argv[4]))/(2*np.pi)+.5       # u of a direction = atan2(z, x)/2pi + .5
a = np.roll(a, int(round((az-u)*4096)), 1)[:1024]
Image.fromarray(a).save(sys.argv[2], quality=90)
b = Image.fromarray(a).resize((256, 64), Image.BOX); print(np.asarray(b)[[10, 40, 60]].mean(1).round())
