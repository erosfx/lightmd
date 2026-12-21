#!/usr/bin/env python3
"""生成 LightMD 应用图标源图 app-icon.png（1024x1024）。

用法：python scripts/generate_icon.py && npx tauri icon app-icon.png
CI 中同样执行，生成的 src-tauri/icons/ 不入库。
"""
from PIL import Image, ImageDraw, ImageFont
import os

SIZE = 1024
img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(img)

# 苹果风圆角方形 + 蓝色渐变（逐行插值）
top = (47, 155, 255)     # #2F9BFF
bottom = (0, 96, 223)    # #0060DF
gradient = Image.new("RGBA", (SIZE, SIZE))
gdraw = ImageDraw.Draw(gradient)
for y in range(SIZE):
    t = y / SIZE
    color = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)) + (255,)
    gdraw.line([(0, y), (SIZE, y)], fill=color)

mask = Image.new("L", (SIZE, SIZE), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, SIZE, SIZE], radius=225, fill=255)
img.paste(gradient, (0, 0), mask)
draw = ImageDraw.Draw(img)

# 白色粗体 M（优先系统字体，找不到用 PIL 默认字体放大绘制）
font = None
for candidate in (
    "C:/Windows/Fonts/segoeuib.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
):
    if os.path.exists(candidate):
        font = ImageFont.truetype(candidate, 620)
        break
if font is None:
    font = ImageFont.load_default(size=620)

draw.text((SIZE / 2, SIZE / 2 + 24), "M", font=font, fill=(255, 255, 255, 255), anchor="mm")

out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "app-icon.png")
img.save(out)
print(f"icon written: {out}")
