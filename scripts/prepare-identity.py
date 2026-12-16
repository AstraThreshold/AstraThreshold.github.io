"""Generate WoooLAB Pixel Bold from the two original grids below (fonttools[woff])."""

from hashlib import sha256
from io import BytesIO
from pathlib import Path

from fontTools.agl import UV2AGL
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

# One glyph per column. The baseline follows row 13, leaving three rows for tails.
NAME = """
H           Z           e          n         g          h         a          .
..........  ..........  .........  ........  .........  ........  .........  ...
###....###  ##########  .........  ........  .........  ###.....  .........  ...
###....###  ##########  .........  ........  .........  ###.....  .........  ...
###....###  .......###  .........  ........  .........  ###.....  .........  ...
###....###  ......###.  .#######.  ###.###.  .#####.##  ###.###.  .#######.  ...
###....###  .....###..  #########  ########  #########  ########  .########  ...
##########  ....###...  ###....##  ####..##  ###...###  ####..##  .......##  ...
##########  ...###....  ###....##  ###...##  ###....##  ###...##  .########  ...
###....###  ..###.....  #########  ###...##  ###....##  ###...##  #########  ...
###....###  .###......  #########  ###...##  ###....##  ###...##  ###....##  ...
###....###  ###.......  ###......  ###...##  ###....##  ###...##  ###....##  ###
###....###  ##########  #########  ###...##  #########  ###...##  #########  ###
###....###  ##########  .#######.  ###...##  .########  ###...##  .#####.##  ###
..........  ..........  .........  ........  .......##  ........  .........  ...
..........  ..........  .........  ........  .########  ........  .........  ...
..........  ..........  .........  ........  .#######.  ........  .........  ...
"""

EMAIL = """
f        i    r        @                l      v          t
.......  ...  .......  ...............  .....  .........  .......
...####  ###  .......  ....#######....  ###..  .........  .###...
..#####  ###  .......  ..###########..  ###..  .........  .###...
.###...  ...  .......  .###.......###.  ###..  .........  .###...
.###...  ###  ###.###  .##.........##.  ###..  ###...###  #######
#######  ###  #######  ##...#####...##  ###..  ###...###  #######
#######  ###  ####...  ##..######...##  ###..  ###...###  .###...
.###...  ###  ###....  ##..##..##...##  ###..  ###...###  .###...
.###...  ###  ###....  ##..##..##...##  ###..  .###.###.  .###...
.###...  ###  ###....  ##..##..##..###  ###..  .###.###.  .###...
.###...  ###  ###....  ##..##########.  ###..  ..#####..  .###...
.###...  ###  ###....  .##..###.####..  #####  ..#####..  .######
.###...  ###  ###....  .###...........  .####  ...###...  ..#####
.......  ...  .......  ..#########....  .....  .........  .......
.......  ...  .......  ....#######....  .....  .........  .......
.......  ...  .......  ...............  .....  .........  .......
"""

CELL = 64
ASCENT = 13 * CELL
DESCENT = 3 * CELL


def outline(rows):
    """Cancel shared pixel edges so scaled glyphs have no seams between cells."""
    edges = set()
    for y, row in enumerate(reversed(rows), start=-3):
        for x, cell in enumerate(row):
            if cell == ".":
                continue
            corners = [(x, y), (x, y + 1), (x + 1, y + 1), (x + 1, y), (x, y)]
            for a, b in zip(corners, corners[1:]):
                if (b, a) in edges:
                    edges.remove((b, a))
                else:
                    edges.add((a, b))

    # Each corner in these drawings has a single outgoing edge.
    following = dict(edges)
    if len(following) != len(edges):
        raise ValueError("Join diagonally touching pixels with a solid edge.")
    pen = TTGlyphPen(None)
    while following:
        points = [min(following)]
        while (point := following.pop(points[-1])) != points[0]:
            points.append(point)
        for i, (x, y) in enumerate(points):
            before, after = points[i - 1], points[(i + 1) % len(points)]
            if before[0] != after[0] and before[1] != after[1]:
                draw = pen.moveTo if i == 0 else pen.lineTo
                draw((x * CELL, y * CELL))
        pen.closePath()
    return pen.glyph()


def main():
    glyphs = {".notdef": outline(["####", "#..#", "#..#", "####"] + ["...."] * 3),
              "space": outline([])}
    metrics = {name: (5 * CELL, 0) for name in glyphs}
    cmap = {32: "space"}
    for grid in (NAME, EMAIL):
        columns = zip(*(line.split() for line in grid.strip().splitlines()), strict=True)
        for character, *rows in columns:
            if len(rows) != 16 or len(set(map(len, rows))) != 1 or set("".join(rows)) != {"#", "."}:
                raise ValueError(f"Invalid 16-row pixel grid for {character}")
            name = UV2AGL[ord(character)]
            cmap[ord(character)] = name
            glyphs[name] = outline(rows)
            metrics[name] = ((len(rows[0]) + 1) * CELL, 0)

    fb = FontBuilder(16 * CELL, isTTF=True)
    fb.font.recalcTimestamp = False
    fb.font["head"].created = fb.font["head"].modified = 3880051200  # 2026-12-14
    fb.font["head"].macStyle = 1
    fb.setupGlyphOrder(list(glyphs))
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=ASCENT, descent=-DESCENT)
    fb.setupNameTable({
        "familyName": "WoooLAB Pixel", "styleName": "Bold",
        "fullName": "WoooLAB Pixel Bold", "psName": "WoooLABPixel-Bold",
        "uniqueFontIdentifier": "WoooLABPixel-Bold 1.000", "version": "Version 1.000",
    })
    fb.setupOS2(sTypoAscender=ASCENT, sTypoDescender=-DESCENT, sTypoLineGap=0,
                usWinAscent=ASCENT, usWinDescent=DESCENT, sxHeight=9 * CELL,
                sCapHeight=12 * CELL, usWeightClass=700, fsSelection=0x20, fsType=0)
    fb.setupPost()
    fb.font.flavor = "woff2"
    buf = BytesIO()
    fb.save(buf)
    data = buf.getvalue()
    filename = f"wooolab-pixel-bold.{sha256(data).hexdigest()[:12]}.woff2"
    output = Path(__file__).resolve().parents[1] / "assets" / "fonts" / filename
    output.write_bytes(data)
    print(filename, len(data), "bytes")


if __name__ == "__main__":
    main()
