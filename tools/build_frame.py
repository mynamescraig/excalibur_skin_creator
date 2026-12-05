"""Assemble the UI frame (assets/program/frame.png) from Craig's pieces.

Pieces live in assets/program/frame/: four 4x4 corners, plus two edge strips:
  inbetween_horizon.png  its right column is the bottom edge (top edge = flipped)
  inbetween_side.png     its top row is the left edge (right edge = mirrored)
  border_cuts.png        1x2 cut (dark over light), run across the bottom one row above the screws,
                         as on Excalibur's generic54; flipped, across the top one row below them
The result is an 11x11 nine-slice image (5px corners, 1px edges, 1px centre) that
css/style.css draws with border-image (5 art px wide, over a 4 art px border). Re-run after editing a piece:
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

    # Corners are 4px, but the cuts sit a row further in, so the nine-slice has 5px corners
    # (S): an 11x11 image, the extra row/column coming from the edges and the body.
    S = C + 1
    n = 2 * S + 1
    out = Image.new("RGBA", (n, n), centre)
    for x in range(C, n - C):
        out.paste(top, (x, 0))
        out.paste(bottom, (x, n - C))
    for y in range(C, n - C):
        out.paste(left, (0, y))
        out.paste(right, (n - C, y))
    out.paste(load("corner_up_left"), (0, 0))
    out.paste(load("corner_up_right"), (n - C, 0))
    out.paste(load("corner_down_left"), (0, n - C))
    out.paste(load("corner_down_right"), (n - C, n - C))

    # the cuts, one row in from the screws, running from side to side (through the stretched edge,
    # so all the way across): lit from outside, so the top one has its light row on top and the
    # bottom one (border_cuts.png as drawn) its light row at the bottom.
    # Only plain body pixels are changed, so the screws (and their highlight) stay as drawn.
    cut = SRC / "border_cuts.png"
    if cut.exists():
        down = Image.open(cut).convert("RGBA")
        up = ImageOps.flip(down)
        for x in range(1, n - 1):
            for piece, y0 in ((up, 3), (down, n - 5)):     # below the top screws / above the bottom ones
                for j in range(piece.height):
                    p = piece.getpixel((0, j))
                    if p[3] and out.getpixel((x, y0 + j)) == centre:
                        out.putpixel((x, y0 + j), p)
    out.save(OUT)
    print(f"wrote {OUT.relative_to(ROOT)}  (centre #{centre[0]:02x}{centre[1]:02x}{centre[2]:02x})")


if __name__ == "__main__":
    main()
