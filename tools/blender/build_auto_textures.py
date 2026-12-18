"""Generate high-resolution multi-map PBR texture atlases for the Patna CNG Auto-Rickshaw.

Produces 3 aligned PBR texture sets (Diffuse 2048px, Normal 1024px, Roughness 1024px):
  1. auto_body_*   : Patna green enamel (orange-peel micro-normal + lower road dust), side livery,
                     rear louvers, gauges, fare meter
  2. auto_canvas_* : Mustard-yellow woven tarpaulin/rexine with twill weave, tension creases,
                     weathering, stitched hems + brass snap studs, route board, rear motto banner
  3. auto_parts_*  : Tufted/stitched seat rexine, ribbed rubber floor mat, pebble-grain ABS plastic,
                     and 4.00-8 tyre tread + ribbed sidewall rubber

Run standalone with system Python:
    python3 tools/blender/build_auto_textures.py [--out tools/blender/auto_tex] [--size 2048]
"""

import argparse
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[2]
FONT_DEVA = ROOT / "assets" / "fonts" / "NotoSansDevanagari.ttf"
FONT_LATIN = ROOT / "assets" / "fonts" / "Overpass.ttf"


def load_font(path: Path, size: int) -> ImageFont.FreeTypeFont:
    try:
        return ImageFont.truetype(str(path), size, layout_engine=ImageFont.Layout.RAQM)
    except Exception:
        return ImageFont.truetype(str(path), size)


def draw_centered_text(draw: ImageDraw.ImageDraw, box, text: str, font, fill):
    x0, y0, x1, y1 = box
    draw.text(((x0 + x1) / 2, (y0 + y1) / 2), text, font=font, fill=fill, anchor="mm")


def save_pbr_maps(out_dir: Path, prefix: str, img: Image.Image, height: np.ndarray, rough: np.ndarray,
                  bump_strength: float = 1.6):
    S = img.width
    N_S = min(1024, S)
    img.save(out_dir / f"{prefix}_diff.png", optimize=True)

    h_small = np.array(Image.fromarray(height.astype(np.float32)).resize((N_S, N_S), Image.Resampling.BILINEAR), dtype=np.float32)
    dx = (np.roll(h_small, -1, axis=1) - np.roll(h_small, 1, axis=1)) * bump_strength
    dy = (np.roll(h_small, -1, axis=0) - np.roll(h_small, 1, axis=0)) * bump_strength
    nz = np.ones_like(dx)
    nl = np.sqrt(dx * dx + dy * dy + nz * nz)
    nor_rgb = np.stack(((-dx / nl * 0.5 + 0.5), (dy / nl * 0.5 + 0.5), (nz / nl * 0.5 + 0.5)), axis=2)
    Image.fromarray(np.clip(nor_rgb * 255, 0, 255).astype(np.uint8), mode="RGB").save(out_dir / f"{prefix}_nor.png", optimize=True)

    r_small = np.array(Image.fromarray(np.clip(rough * 255, 0, 255).astype(np.uint8)).resize((N_S, N_S), Image.Resampling.BILINEAR))
    Image.fromarray(r_small, mode="L").save(out_dir / f"{prefix}_rough.png", optimize=True)


def make_body_textures(out_dir: Path, size: int = 2048):
    S = size
    px = lambda u: int(round(u * S))
    py = lambda v: int(round((1.0 - v) * S))
    uv_rect = lambda u0, v0, u1, v1: (px(u0), py(v1), px(u1), py(v0))

    rng = np.random.default_rng(4826)
    coords = np.linspace(0, 1, S, endpoint=False, dtype=np.float32)
    u_g, v_g = np.meshgrid(coords, 1.0 - coords)

    # Authentic deep Bajaj RE bottle-emerald enamel (#0a4a22) — mirror-smooth automotive clearcoat over sheet metal
    micro_grain = rng.normal(0.0, 1.0, (S, S)).astype(np.float32)
    orange_peel = (
        np.sin(2 * np.pi * u_g * 180 + np.sin(2 * np.pi * v_g * 90)) * 0.5
        + np.sin(2 * np.pi * v_g * 180 + np.cos(2 * np.pi * u_g * 95)) * 0.5
    )
    base_rgb = np.zeros((S, S, 3), dtype=np.float32)
    base_rgb[..., 0] = 10.0 + micro_grain * 1.4
    base_rgb[..., 1] = 74.0 + micro_grain * 1.8
    base_rgb[..., 2] = 34.0 + micro_grain * 1.4

    height = orange_peel * 0.005 + micro_grain * 0.004
    rough = np.full((S, S), 0.24, dtype=np.float32) + orange_peel * 0.008

    img = Image.fromarray(np.clip(base_rgb, 0, 255).astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(img)

    # 1. Side livery stripe & "CNG ◆ पटना नगर" (u: 0.00..0.55, v: 0.25..0.45)
    r_liv = uv_rect(0.0, 0.25, 0.55, 0.45)
    draw.rectangle(r_liv, fill=(10, 74, 34))
    draw.rectangle(uv_rect(0.0, 0.424, 0.55, 0.444), fill=(242, 184, 20))
    draw.rectangle(uv_rect(0.0, 0.256, 0.55, 0.276), fill=(242, 184, 20))
    plaque = uv_rect(0.025, 0.292, 0.525, 0.408)
    draw.rounded_rectangle(plaque, radius=px(0.014), fill=(246, 224, 152), outline=(6, 68, 36), width=max(4, S // 256))
    px0, py0, px1, py1 = plaque
    pcy = (py0 + py1) / 2
    draw.text((px0 + (px1 - px0) * 0.21, pcy), "CNG", font=load_font(FONT_LATIN, int(S * 0.052)), fill=(7, 68, 38), anchor="mm")
    dcx, dr = px0 + (px1 - px0) * 0.39, int(S * 0.014)
    draw.polygon([(dcx, pcy - dr), (dcx + dr, pcy), (dcx, pcy + dr), (dcx - dr, pcy)], fill=(7, 68, 38))
    draw.text((px0 + (px1 - px0) * 0.70, pcy + int(S * 0.003)), "पटना नगर", font=load_font(FONT_DEVA, int(S * 0.054)), fill=(7, 68, 38), anchor="mm")
    height[py0:py1, px0:px1] += 0.05
    rough[py0:py1, px0:px1] = 0.24

    # 2. Rear Engine Louvers & Safety Tape (u: 0.55..1.00, v: 0.48..1.00)
    hx0, hy0, hx1, hy1 = uv_rect(0.575, 0.575, 0.975, 0.96)
    draw.rounded_rectangle((hx0, hy0, hx1, hy1), radius=px(0.012), fill=(10, 74, 34), outline=(4, 28, 13), width=max(4, S // 260))
    shut_mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(shut_mask).rounded_rectangle((hx0, hy0, hx1, hy1), radius=px(0.012), outline=255, width=max(7, S // 210))
    height -= (np.array(shut_mask, dtype=np.float32) / 255.0) * 0.28
    for rx in (hx0 + px(0.014), hx1 - px(0.014)):
        for ry in (hy0 + px(0.014), hy1 - px(0.014)):
            draw.ellipse((rx - 5, ry - 5, rx + 5, ry + 5), fill=(24, 92, 46), outline=(5, 30, 14))
    for col_u0, col_u1 in ((0.605, 0.760), (0.790, 0.945)):
        for k in range(6):
            lv0 = 0.625 + k * 0.045
            lv1 = lv0 + 0.023
            slot = uv_rect(col_u0, lv0, col_u1, lv1)
            draw.rounded_rectangle(slot, radius=px(0.004), fill=(4, 14, 7))
            lip = uv_rect(col_u0, lv0 - 0.007, col_u1, lv0)
            draw.rectangle(lip, fill=(22, 108, 54))
            sx0, sy0, sx1, sy1 = slot
            height[sy0:sy1, sx0:sx1] -= 0.58
            rough[sy0:sy1, sx0:sx1] = 0.78
    badge = uv_rect(0.715, 0.900, 0.835, 0.944)
    draw.rounded_rectangle(badge, radius=px(0.006), fill=(12, 62, 30), outline=(232, 236, 238), width=max(3, S // 340))
    draw_centered_text(draw, badge, "BAJAJ RE", load_font(FONT_LATIN, int(S * 0.022)), (242, 246, 248))

    # Reflective red/white chevron strip with diamond micro-prism texture
    r_ref = uv_rect(0.555, 0.482, 0.995, 0.548)
    rx0, ry0, rx1, ry1 = r_ref
    stripe_img = Image.new("RGB", (rx1 - rx0, ry1 - ry0), (236, 236, 232))
    sd = ImageDraw.Draw(stripe_img)
    step = max(24, (rx1 - rx0) // 9)
    for idx, sx in enumerate(range(-step, rx1 - rx0 + step, step)):
        if idx % 2 == 0:
            sd.polygon([(sx, ry1 - ry0), (sx + step // 2, ry1 - ry0), (sx + step, 0), (sx + step // 2, 0)], fill=(210, 22, 18))
    img.paste(stripe_img, (rx0, ry0))
    prism = np.sin(2 * np.pi * u_g[ry0:ry1, rx0:rx1] * 260) * np.sin(2 * np.pi * v_g[ry0:ry1, rx0:rx1] * 260)
    height[ry0:ry1, rx0:rx1] += prism * 0.06
    rough[ry0:ry1, rx0:rx1] = 0.14

    # 4. Cockpit Gauges, Fare Meter & CNG Triangle (u: 0.00..1.00, v: 0.00..0.25)
    r_bot = uv_rect(0.0, 0.0, 1.0, 0.25)
    draw.rectangle(r_bot, fill=(22, 23, 25))
    bx0, by0, bx1, by1 = r_bot
    rough[by0:by1, bx0:bx1] = 0.52

    sp_box = uv_rect(0.02, 0.02, 0.33, 0.23)
    sx0, sy0, sx1, sy1 = sp_box
    cx, cy = (sx0 + sx1) / 2 - int(S * 0.045), (sy0 + sy1) / 2
    rad = int(S * 0.088)
    draw.ellipse((cx - rad, cy - rad, cx + rad, cy + rad), fill=(12, 13, 15), outline=(105, 110, 115), width=max(3, S // 300))
    f_num = load_font(FONT_LATIN, max(10, int(S * 0.015)))
    for i, a_deg in enumerate(range(-210, 35, 15)):
        ar = np.radians(a_deg)
        r_in = rad * (0.72 if a_deg % 30 == 0 else 0.80)
        r_out = rad * 0.90
        col = (235, 70, 45) if a_deg >= 0 else (230, 235, 240)
        draw.line((cx + r_in * np.cos(ar), cy + r_in * np.sin(ar), cx + r_out * np.cos(ar), cy + r_out * np.sin(ar)), fill=col, width=max(2, S // 512))
        if i % 4 == 0:
            r_t = rad * 0.56
            draw.text((cx + r_t * np.cos(ar), cy + r_t * np.sin(ar)), str((i // 4) * 20), font=f_num, fill=(225, 230, 235), anchor="mm")
    draw.rectangle((cx - rad * 0.28, cy + rad * 0.26, cx + rad * 0.28, cy + rad * 0.44), fill=(32, 34, 36), outline=(80, 84, 88), width=1)
    draw.text((cx, cy + rad * 0.35), "04826", font=load_font(FONT_LATIN, max(9, int(S * 0.012))), fill=(235, 238, 230), anchor="mm")
    na = np.radians(-222)
    draw.line((cx, cy, cx + rad * 0.68 * np.cos(na), cy + rad * 0.68 * np.sin(na)), fill=(255, 85, 30), width=max(3, S // 340))
    draw.ellipse((cx - 8, cy - 8, cx + 8, cy + 8), fill=(170, 175, 180))
    draw.text((cx, cy + rad * 0.62), "km/h", font=load_font(FONT_LATIN, max(12, int(S * 0.014))), fill=(180, 185, 190), anchor="mm")

    gx, gy, gr = (sx0 + sx1) / 2 + int(S * 0.095), cy, int(S * 0.044)
    draw.ellipse((gx - gr, gy - gr, gx + gr, gy + gr), fill=(12, 13, 15), outline=(85, 90, 95), width=max(2, S // 400))
    for i, c in enumerate(((45, 210, 75), (45, 210, 75), (45, 210, 75), (245, 190, 30))):
        by = gy + gr * 0.42 - i * gr * 0.28
        draw.rectangle((gx - gr * 0.35, by - 4, gx + gr * 0.35, by + 4), fill=c)
    draw.text((gx, gy + gr * 0.70), "CNG", font=load_font(FONT_LATIN, max(10, int(S * 0.013))), fill=(120, 230, 140), anchor="mm")
    rough[sy0:sy1, sx0:sx1] = 0.12

    fm_box = uv_rect(0.37, 0.03, 0.63, 0.22)
    fx0, fy0, fx1, fy1 = fm_box
    draw.rounded_rectangle(fm_box, radius=px(0.012), fill=(26, 28, 30), outline=(120, 124, 128), width=max(3, S // 340))
    lcd = (fx0 + int((fx1 - fx0) * 0.08), fy0 + int((fy1 - fy0) * 0.16), fx1 - int((fx1 - fx0) * 0.08), fy0 + int((fy1 - fy0) * 0.68))
    draw.rounded_rectangle(lcd, radius=px(0.006), fill=(10, 34, 18), outline=(50, 56, 52), width=2)
    draw_centered_text(draw, lcd, "Rs. 20.00", load_font(FONT_LATIN, int(S * 0.034)), (70, 255, 115))
    draw.text((fx0 + (fx1 - fx0) * 0.24, fy1 - (fy1 - fy0) * 0.16), "HIRED", font=load_font(FONT_LATIN, int(S * 0.014)), fill=(255, 95, 70), anchor="mm")
    draw.text((fx0 + (fx1 - fx0) * 0.66, fy1 - (fy1 - fy0) * 0.16), "AUTO METER", font=load_font(FONT_LATIN, int(S * 0.015)), fill=(210, 215, 220), anchor="mm")

    tri_box = uv_rect(0.69, 0.03, 0.96, 0.22)
    tx0, ty0, tx1, ty1 = tri_box
    draw.rectangle(tri_box, fill=(10, 74, 34))
    tcx, tcy = (tx0 + tx1) / 2, (ty0 + ty1) / 2
    tr = int(S * 0.072)
    draw.polygon([(tcx, tcy - tr), (tcx - tr * 0.95, tcy + tr * 0.72), (tcx + tr * 0.95, tcy + tr * 0.72)],
                 fill=(16, 128, 56), outline=(248, 228, 120), width=max(4, S // 256))
    draw.text((tcx, tcy + tr * 0.24), "CNG", font=load_font(FONT_LATIN, int(S * 0.032)), fill=(255, 245, 175), anchor="mm")

    save_pbr_maps(out_dir, "auto_body", img, height, rough, bump_strength=1.4)


def make_canvas_textures(out_dir: Path, size: int = 2048):
    S = size
    px = lambda u: int(round(u * S))
    py = lambda v: int(round((1.0 - v) * S))
    uv_rect = lambda u0, v0, u1, v1: (px(u0), py(v1), px(u1), py(v0))

    rng = np.random.default_rng(1947)
    coords = np.linspace(0, 1, S, endpoint=False, dtype=np.float32)
    u, v = np.meshgrid(coords, 1.0 - coords)

    # Heavy PVC-coated mustard tarpaulin weave + soft semi-gloss coated rexine sheen
    warp = np.sin(2 * np.pi * u * 240)
    weft = np.sin(2 * np.pi * v * 240)
    twill = np.sin(2 * np.pi * (u * 165 + v * 165)) * 0.40 + (warp + weft) * 0.30
    drape = np.cos(2 * np.pi * u * 2.0) * 0.25 * (1.0 - 0.5 * np.clip((v - 0.48) / 0.50, 0.0, 1.0))
    grain = rng.normal(0.0, 0.18, (S, S)).astype(np.float32)
    height = twill * 0.055 + drape * 0.022 + grain * 0.018

    base = np.zeros((S, S, 3), dtype=np.float32)
    base[..., 0] = 232.0 + twill * 6.5 + drape * 3.0 + grain * 3.2
    base[..., 1] = 172.0 + twill * 5.2 + drape * 2.5 + grain * 2.8
    base[..., 2] = 18.0 + twill * 2.5 + drape * 1.2 + grain * 1.6

    # Weathering: warm sun-faded sheen near upper roof (v > 0.72) + mild road dust along bottom hem (v in 0.46..0.54)
    sun_fade = np.clip((v - 0.74) / 0.26, 0.0, 1.0)
    base += sun_fade[..., None] * 9.0
    hem_dust = np.clip((0.54 - v) / 0.08, 0.0, 1.0) * (v >= 0.455)
    speckle = np.clip(rng.normal(0.45, 0.35, (S, S)), 0.0, 1.0)
    base[..., 0] -= hem_dust * (20.0 + 14.0 * speckle)
    base[..., 1] -= hem_dust * (18.0 + 12.0 * speckle)
    base[..., 2] -= hem_dust * (3.0 + 4.0 * speckle)

    # Real coated PVC tarpaulin has semi-gloss sheen (~0.40), duller along dusty lower skirt & twill troughs
    rough = np.full((S, S), 0.41, dtype=np.float32) - twill * 0.03 + hem_dust * 0.24 - sun_fade * 0.04

    img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(img)

    # Stitched black vinyl hem + yellow thread dashes + brass/steel snap-button rivets (v: 0.40..0.46)
    seam_band = uv_rect(0.0, 0.40, 1.0, 0.458)
    sx0, sy0, sx1, sy1 = seam_band
    draw.rectangle(seam_band, fill=(30, 28, 25))
    y_mid = (sy0 + sy1) // 2
    for sx in range(0, S, max(16, S // 85)):
        draw.line((sx, y_mid - 4, sx + S // 170, y_mid - 4), fill=(224, 174, 48), width=max(2, S // 512))
    # Metallic snap fasteners every ~128px along the hem
    for sx in range(S // 16, S, S // 8):
        r_snap = max(6, S // 170)
        draw.ellipse((sx - r_snap, y_mid + 6 - r_snap, sx + r_snap, y_mid + 6 + r_snap),
                     fill=(185, 178, 152), outline=(45, 42, 38), width=2)
        height[y_mid + 6 - r_snap:y_mid + 6 + r_snap, sx - r_snap:sx + r_snap] += 0.18
        rough[y_mid + 6 - r_snap:y_mid + 6 + r_snap, sx - r_snap:sx + r_snap] = 0.25
    rough[sy0:sy1, sx0:sx1] = 0.56

    # Front Canopy Route Board: "पटना जंक्शन  •  कंकड़बाग" (u: 0.00..1.00, v: 0.20..0.40)
    rx0, ry0, rx1, ry1 = uv_rect(0.0, 0.20, 1.0, 0.40)
    draw.rectangle((rx0, ry0, rx1, ry1), fill=(18, 63, 50))
    route_box = uv_rect(0.02, 0.215, 0.98, 0.385)
    draw.rounded_rectangle(route_box, radius=px(0.012), fill=(18, 63, 50), outline=(255, 229, 155), width=max(5, S // 180))
    draw_centered_text(draw, route_box, "पटना जंक्शन  •  कंकड़बाग", load_font(FONT_DEVA, int(S * 0.088)), (255, 229, 155))
    rough[ry0:ry1, rx0:rx1] = 0.52

    # Rear Banner: "शुभ यात्रा" (u: 0.00..1.00, v: 0.00..0.20)
    bx0, by0, bx1, by1 = uv_rect(0.0, 0.0, 1.0, 0.20)
    draw.rectangle((bx0, by0, bx1, by1), fill=(142, 37, 28))
    shubh_box = uv_rect(0.02, 0.015, 0.98, 0.185)
    draw.rounded_rectangle(shubh_box, radius=px(0.012), fill=(142, 37, 28), outline=(255, 241, 189), width=max(5, S // 180))
    draw_centered_text(draw, shubh_box, "शुभ यात्रा", load_font(FONT_DEVA, int(S * 0.095)), (255, 241, 189))
    rough[by0:by1, bx0:bx1] = 0.54

    save_pbr_maps(out_dir, "auto_canvas", img, height, rough, bump_strength=1.9)


def make_parts_textures(out_dir: Path, size: int = 2048):
    """Build packed 4-quadrant PBR atlas for seats, floor mat, black ABS/chassis, and tyre rubber."""
    S = size
    H2 = S // 2
    rng = np.random.default_rng(2026)

    coords = np.linspace(0, 1, H2, endpoint=False, dtype=np.float32)
    qx, qy = np.meshgrid(coords, 1.0 - coords)

    base = np.zeros((S, S, 3), dtype=np.float32)
    height = np.zeros((S, S), dtype=np.float32)
    rough = np.full((S, S), 0.65, dtype=np.float32)

    # Quadrant 1 (Top-Left, u:[0..0.5], v:[0.5..1.0]): Stitched Seat Rexine Vinyl
    l_grain = (
        np.sin(2 * np.pi * qx * 160 + np.sin(2 * np.pi * qy * 90)) * 0.35
        + rng.normal(0.0, 0.25, (H2, H2)).astype(np.float32)
    )
    # 4 vertical pleated cushion channels + recessed stitched seams
    pleats = np.abs(np.sin(np.pi * qx * 4.0))
    puff = np.power(pleats, 0.35)
    seam = np.exp(-pleats * 22.0)
    wear = np.exp(-((qx - 0.5) ** 2 + (qy - 0.45) ** 2) * 5.0)
    q1 = np.zeros((H2, H2, 3), dtype=np.float32)
    q1[..., 0] = 44.0 + puff * 12.0 + wear * 10.0 - seam * 22.0 + l_grain * 3.0
    q1[..., 1] = 33.0 + puff * 9.0 + wear * 8.0 - seam * 17.0 + l_grain * 2.5
    q1[..., 2] = 27.0 + puff * 7.0 + wear * 6.0 - seam * 13.0 + l_grain * 2.0
    # Cream/tan stitched edge piping stripe near bottom of quadrant
    piping = (qy < 0.045)
    q1[piping] = np.array([162.0, 138.0, 96.0])
    base[0:H2, 0:H2] = q1
    height[0:H2, 0:H2] = puff * 0.38 - seam * 0.30 + l_grain * 0.05
    rough[0:H2, 0:H2] = 0.42 - wear * 0.14 + seam * 0.32

    # Quadrant 2 (Top-Right, u:[0.5..1.0], v:[0.5..1.0]): Ribbed Rubber Floor Mat
    rib_wave = np.sin(2 * np.pi * qy * 28)
    diamond = np.sin(2 * np.pi * (qx * 48 + qy * 48)) * np.sin(2 * np.pi * (qx * 48 - qy * 48))
    rib_h = np.clip(rib_wave, -0.4, 0.8) * 0.45 + diamond * 0.12
    dust_mat = np.clip(rng.normal(0.35, 0.35, (H2, H2)), 0.0, 1.0) * np.exp(-((qx - 0.5) ** 2 + (qy - 0.5) ** 2) * 3.5)
    q2 = np.zeros((H2, H2, 3), dtype=np.float32)
    q2[..., 0] = 22.0 + rib_h * 8.0 + dust_mat * 20.0
    q2[..., 1] = 23.0 + rib_h * 8.0 + dust_mat * 18.0
    q2[..., 2] = 24.0 + rib_h * 8.0 + dust_mat * 15.0
    base[0:H2, H2:S] = q2
    height[0:H2, H2:S] = rib_h
    rough[0:H2, H2:S] = 0.84 + dust_mat * 0.08

    # Quadrant 3 (Bottom-Left, u:[0..0.5], v:[0..0.5]): Pebble-Grain Black ABS & Powder-Coat
    pebble = (
        np.sin(2 * np.pi * qx * 190 + rng.normal(0, 0.6, (H2, H2))) * 0.35
        + np.sin(2 * np.pi * qy * 190) * 0.35
        + rng.normal(0.0, 0.3, (H2, H2)).astype(np.float32)
    )
    q3 = np.zeros((H2, H2, 3), dtype=np.float32)
    q3[..., 0] = 24.0 + pebble * 2.8
    q3[..., 1] = 25.0 + pebble * 2.8
    q3[..., 2] = 28.0 + pebble * 3.0
    base[H2:S, 0:H2] = q3
    height[H2:S, 0:H2] = pebble * 0.055
    rough[H2:S, 0:H2] = 0.58 + pebble * 0.05

    # Quadrant 4 (Bottom-Right, u:[0.5..1.0], v:[0..0.5]): 4.00-8 Tyre Tread (top half) & Sidewall (bottom half)
    q4 = np.zeros((H2, H2, 3), dtype=np.float32)
    q4_h = np.zeros((H2, H2), dtype=np.float32)
    q4_r = np.full((H2, H2), 0.86, dtype=np.float32)

    # Top half of Q4 (qy >= 0.5): circumferential highway grooves + diagonal shoulder lugs
    tread_mask = qy >= 0.5
    # 3 longitudinal grooves across x (center + two shoulder grooves)
    grooves = (
        (np.abs(qx - 0.50) < 0.035)
        | (np.abs(qx - 0.32) < 0.030)
        | (np.abs(qx - 0.68) < 0.030)
    )
    # Diagonal shoulder sipes on |qx - 0.5| > 0.18
    sipe_phase = (qy * 18.0 + np.abs(qx - 0.5) * 14.0) % 1.0
    sipes = (np.abs(qx - 0.5) > 0.16) & (sipe_phase < 0.24)
    cut = tread_mask & (grooves | sipes)
    # Bottom half of Q4 (qy < 0.5): concentric sidewall bead rings & fine radial ribs
    side_mask = ~tread_mask
    radial_ribs = np.sin(2 * np.pi * qx * 48) * (qy > 0.15) * (qy < 0.42)
    bead_rings = (np.abs(qy - 0.14) < 0.014) | (np.abs(qy - 0.42) < 0.014)

    tyre_dust = np.clip(rng.normal(0.42, 0.32, (H2, H2)), 0.0, 1.0)
    q4[..., 0] = 60.0 + tyre_dust * 12.0 + radial_ribs * 5.0
    q4[..., 1] = 60.0 + tyre_dust * 11.0 + radial_ribs * 5.0
    q4[..., 2] = 63.0 + tyre_dust * 10.0 + radial_ribs * 5.0
    q4[bead_rings] += 10.0
    q4[cut] -= 30.0
    q4_h[tread_mask] = 0.26
    q4_h[cut] = -0.52
    q4_h[side_mask] = radial_ribs[side_mask] * 0.13 + bead_rings[side_mask].astype(np.float32) * 0.22
    q4_r[cut] = 0.94

    base[H2:S, H2:S] = q4
    height[H2:S, H2:S] = q4_h
    rough[H2:S, H2:S] = q4_r

    img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), mode="RGB")
    save_pbr_maps(out_dir, "auto_parts", img, height, rough, bump_strength=2.0)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--out", type=Path, default=Path(__file__).resolve().parent / "auto_tex")
    p.add_argument("--size", type=int, default=2048)
    args = p.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    make_body_textures(args.out, args.size)
    make_canvas_textures(args.out, args.size)
    make_parts_textures(args.out, args.size)
    print(f"Generated 3 full PBR texture sets in {args.out} ({args.size}px)")


if __name__ == "__main__":
    main()
