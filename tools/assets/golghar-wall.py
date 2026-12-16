"""Bake Golghar's weathered wall finish from Shambhavivats's 2026 CC0 photo.

Run from the repository root with the 1080x1920 original as the only argument.
The crops sample surface detail. The bake removes the photo's illumination
gradients and reconstructs circumferential weathering in the dome's UVs.
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter


OUTPUT = Path("assets/models/landmarks")
WIDTH, HEIGHT = 2048, 1024

# Sunlit surface crops in the original file. They avoid railings and silhouettes.
DRY_CROP = (843, 659, 1053, 893)
LOWER_CROP = (809, 1260, 1050, 1484)


def periodic_field(rng, x, y, columns, rows):
    grid = rng.random((rows + 1, columns))
    u, v = x * columns, y * rows
    col, row = u.astype(int), v.astype(int)
    a, b = u - col, v - row
    a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b)
    next_col = (col + 1) % columns
    return ((1 - a) * grid[row, col] + a * grid[row, next_col]) * (1 - b) + (
        (1 - a) * grid[row + 1, col] + a * grid[row + 1, next_col]) * b


def sample_surface(photo, crop, x, y, across, vertical, offset):
    # Extract photographic grit and flaked plaster while removing curves in
    # exposure. Mirrored edges make the small sample continuous when repeated.
    patch = photo.crop(crop)
    rgb = np.asarray(patch, np.float32)
    soft = np.asarray(patch.filter(ImageFilter.GaussianBlur(11)), np.float32)
    detail = np.clip((rgb - soft) / np.maximum(30, soft), -.30, .32)
    width, height = patch.size
    u = 1 - np.abs(np.mod(x * across + offset, 2) - 1)
    v = 1 - np.abs(np.mod(y * vertical + offset, 2) - 1)
    return detail[(v * (height - 1)).astype(int), (u * (width - 1)).astype(int)]


def bake(photo):
    rng = np.random.default_rng(763882)
    y, x = np.indices((HEIGHT, WIDTH), dtype=np.float32)
    x /= WIDTH
    y /= HEIGHT
    # V runs from the top of the granary to the plinth. Tall irregular stains
    # are strongest at the wall-foot and below the two curved stone stair runs.
    blotch = periodic_field(rng, x, y, 17, 18)
    streak = periodic_field(rng, x, y, 112, 7)
    coarse = periodic_field(rng, x, y, 7, 5)
    fine = periodic_field(rng, x, y, 85, 76)
    winding = .23 + .73 * (np.abs((x + .082 + .5) % 1 - .5) / .5) ** .92
    below_stair = np.exp(-((y - winding - .062) * 8.6) ** 2)
    foot = np.clip((y - .80 + .10 * blotch) * 4.5, 0, 1)
    rain = np.clip(.20 * coarse + .39 * streak * below_stair + .48 * foot * (.3 + blotch)
                   + .10 * fine, 0, .73)
    warm = np.clip(.34 * coarse + .17 * blotch + .36 * y, 0, 1)
    base = np.array([144, 115, 94]) * (1 - warm[..., None]) + np.array([169, 117, 86]) * warm[..., None]
    base = base * (1 - rain[..., None]) + np.array([72, 63, 50]) * rain[..., None]
    flakes = np.clip((fine * .65 + blotch * .35 - .67) * 2.2, 0, .45)
    base += flakes[..., None] * np.array([35, 32, 27])

    dry = sample_surface(photo, DRY_CROP, x, y, 28, 7, .31)
    lower = sample_surface(photo, LOWER_CROP, x, y, 36, 9, .72)
    blend = (.3 + .55 * blotch)[..., None]
    surface = dry * (1 - blend) + lower * blend
    albedo = np.clip(base * (1 + .72 * surface), 0, 255).astype(np.uint8)

    # Preserve plaster grit and shallow flakes in the normal without embossing
    # the broad stains or cutting artificial brick courses across the dome.
    relief = surface.mean(axis=2) * 1.55 + flakes * .09
    dx = (np.roll(relief, 1, axis=1) - np.roll(relief, -1, axis=1)) * .5
    dy = np.gradient(relief, axis=0)
    normal = np.stack([dx, dy, np.ones_like(dx)], axis=-1)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    normal = np.clip(np.rint((normal * .5 + .5) * 255), 0, 255).astype(np.uint8)

    Image.fromarray(albedo).save(OUTPUT / "golghar-wall-albedo.webp", quality=91, method=6)
    Image.fromarray(normal).save(OUTPUT / "golghar-wall-normal.webp", quality=89, method=6)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("photo", type=Path)
    args = parser.parse_args()
    with Image.open(args.photo) as source:
        if source.size != (1080, 1920):
            parser.error("use the 1080x1920 original of Golghar, Patna 2026.jpg")
        bake(source.convert("RGB"))
