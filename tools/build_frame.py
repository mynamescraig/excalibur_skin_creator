"""Assemble the UI frame (assets/program/frame.png) from Craig's pieces.

Pieces live in assets/program/frame/: four 4x4 corners, plus two edge strips:
  inbetween_horizon.png  its right column is the bottom edge (top edge = flipped)
  inbetween_side.png     its top row is the left edge (right edge = mirrored)
  border_cuts.png        1x2 cut (dark over light), run across the top just below the screws,
                         as on Excalibur's generic54; flipped, across the bottom above them
The result is a 9x9 nine-slice image (4px corners, 1px edges, 1px centre) that
css/style.css draws with border-image. Re-run after editing a piece:
    python tools/build_frame.py
"""
from pathlib import Path
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets/program/frame"
OUT = ROOT / "assets/program/frame.png"
C = 4  # corner size


def load(name):
    return Image.open(SRC / f"{name}.png").convert("RGBA")


def main():
    bottom = load("inbetween_horizon").crop((C - 1, 0, C, C))   # 1 x 4, outer edge at the bottom
    top = ImageOps.flip(bottom)
    left = load("inbetween_side").crop((0, 0, C, 1))           # 4 x 1, outer edge on the left
    right = ImageOps.mirror(left)
    centre = left.getpixel((C - 1, 0))                         # body colour, inside the edge

    out = Image.new("RGBA", (2 * C + 1, 2 * C + 1), centre)
    out.paste(load("corner_up_left"), (0, 0))
    out.paste(load("corner_up_right"), (C + 1, 0))
    out.paste(load("corner_down_left"), (0, C + 1))
    out.paste(load("corner_down_right"), (C + 1, C + 1))
    out.paste(top, (C, 0))
    out.paste(bottom, (C, C + 1))
    out.paste(left, (0, C))
    out.paste(right, (C + 1, C))

    # the cuts: the piece's dark pixel lines up with the screw's edge row, the light one just
    # past it, running from side to side (through the stretched edge, so all the way across).
    # Only plain body pixels are changed, so the screws (and their highlight) stay as drawn.
    cut = SRC / "border_cuts.png"
    if cut.exists():
        down = Image.open(cut).convert("RGBA")
        up = ImageOps.flip(down)
        n = 2 * C + 1
        for x in range(1, n - 1):
            for piece, y0 in ((down, 2), (up, n - 4)):     # below the top screws / above the bottom ones
                for j in range(piece.height):
                    p = piece.getpixel((0, j))
                    if p[3] and out.getpixel((x, y0 + j)) == centre:
                        out.putpixel((x, y0 + j), p)
    out.save(OUT)
    print(f"wrote {OUT.relative_to(ROOT)}  (centre #{centre[0]:02x}{centre[1]:02x}{centre[2]:02x})")


if __name__ == "__main__":
    main()
