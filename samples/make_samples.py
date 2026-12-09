import os
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
FONT = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"


def font(size, bold=False):
    windows = FONT / ("arialbd.ttf" if bold else "arial.ttf")
    return ImageFont.truetype(str(windows if windows.is_file() else "DejaVuSans.ttf"), size)


def text(draw, xy, value, size, color, bold=True):
    draw.text(xy, value, fill=color, font=font(size, bold), anchor="mm")


def arrow(draw, x0, y0, x1, y1, color="#658493"):
    draw.line((x0, y0, x1, y1), fill=color, width=5)
    if x0 == x1:
        draw.polygon([(x1, y1), (x1-8, y1-12), (x1+8, y1-12)], fill=color)
    else:
        draw.polygon([(x1, y1), (x1-12, y1-8), (x1-12, y1+8)], fill=color)


def make_os():
    image = Image.new("RGB", (1100, 650), "#f4f9fb")
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 0, 1100, 123), fill="#123749")
    text(draw, (550, 65), "Operating System", 55, "#f8ffff")
    draw.rounded_rectangle((372, 165, 728, 243), 16, fill="#d8eef1", outline="#64939c", width=2)
    text(draw, (550, 205), "Applications", 36, "#123749")
    arrow(draw, 550, 244, 550, 302)
    draw.line((193, 276, 905, 276), fill="#658493", width=5)
    arrow(draw, 193, 276, 193, 302)
    arrow(draw, 905, 276, 905, 302)
    labels = ["Process Management", "Memory Management", "File System"]
    for x, label in zip((35, 392, 748), labels):
        draw.rounded_rectangle((x, 303, x+317, 398), 16, fill="#ffffff", outline="#a1bac7", width=2)
        text(draw, (x+158, 352), label, 26, "#123749")
        draw.line((x+158, 399, x+158, 450), fill="#658493", width=5)
    draw.line((193, 449, 906, 449), fill="#658493", width=5)
    arrow(draw, 550, 449, 550, 493)
    draw.rounded_rectangle((372, 496, 728, 582), 18, fill="#d8eef1", outline="#64939c", width=2)
    text(draw, (550, 540), "Hardware", 38, "#123749")
    image.save(ROOT / "os.png")


def make_data():
    image = Image.new("RGB", (1100, 600), "#f9f7f1")
    draw = ImageDraw.Draw(image)
    for row in range(170):
        draw.line((0, row, 1100, row), fill=(17 + row//12, 42 + row//8, 64 + row//7))
    text(draw, (550, 88), "Data Pipeline", 67, "#ffffff")
    labels = ["Collect Data", "Clean Data", "Train Model", "Review Results"]
    colors = ["#ffeaca", "#eee4fb", "#d8eded", "#f7dee5"]
    for index, (label, color) in enumerate(zip(labels, colors)):
        x = 24 + 272 * index
        draw.rounded_rectangle((x, 258, x+230, 475), 22, fill=color)
        draw.ellipse((x+95, 285, x+135, 325), fill="#344862")
        text(draw, (x+115, 305), str(index+1), 21, "#ffffff")
        text(draw, (x+115, 393), label, 26, "#233953")
        if index < 3:
            arrow(draw, x+234, 375, x+266, 375)
    image.save(ROOT / "data.jpg", quality=91)


if __name__ == "__main__":
    make_os()
    make_data()
