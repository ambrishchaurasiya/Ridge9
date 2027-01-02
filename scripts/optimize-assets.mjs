/**
 * Ridge 9 — One-Time Asset RAM & Disk Optimizer (Milestone 15)
 *
 * Cuts peak Electron RAM from ~5.4 GB down to < 1.2 GB while preserving
 * razor-sharp 16x Anisotropic Filtering clarity:
 * - public/textures/:
 *   - Hero close-up PBRs (forest_floor, cliff_rock, wood_planks, cabin_siding): 1024x1024 max
 *   - All other PBR sets: 1024x1024 albedo, 512x512 normal/rough/ao
 * - public/models/ (39 static props):
 *   - Cap all JPG/PNG textures at 512x512 max (filenames preserved so zero .gltf rewrites!)
 * - public/hdri/ (6 Radiance RGBE .hdr files):
 *   - Linear-space box-filter downscale 2048x1024 -> 512x256 (PMREM bakes to 256px anyway!)
 *
 * Usage: node scripts/optimize-assets.mjs
 */
import { spawnSync } from 'node:child_process';

const PY_SCRIPT = String.raw`
import os, glob, math, struct
from PIL import Image

HERO_SETS = {"forest_floor", "cliff_rock", "wood_planks", "cabin_siding"}

def file_ram_rgba_mip(w, h):
    return w * h * 4 * 4 // 3

def optimize_jpg(path, max_dim, quality):
    before_disk = os.path.getsize(path)
    with Image.open(path) as im:
        bw, bh = im.size
        before_ram = file_ram_rgba_mip(bw, bh)
        mode = im.mode
        if mode not in ("RGB", "L"):
            im = im.convert("RGB")
        if max(bw, bh) > max_dim:
            scale = max_dim / float(max(bw, bh))
            nw = max(1, int(round(bw * scale)))
            nh = max(1, int(round(bh * scale)))
            im = im.resize((nw, nh), Image.Resampling.LANCZOS)
        else:
            nw, nh = bw, bh
        im.save(path, format="JPEG", quality=quality, optimize=True, progressive=False)
    after_disk = os.path.getsize(path)
    after_ram = file_ram_rgba_mip(nw, nh)
    return before_disk, after_disk, before_ram, after_ram, (bw, bh), (nw, nh)

def rgbe_to_rgb_float(data):
    n = len(data) // 4
    out = [0.0] * (n * 3)
    for i in range(n):
        r = data[i*4]; g = data[i*4+1]; b = data[i*4+2]; e = data[i*4+3]
        if e > 0:
            f = math.ldexp(1.0, e - (128 + 8))
            out[i*3] = r * f
            out[i*3+1] = g * f
            out[i*3+2] = b * f
    return out

def rgb_float_to_rgbe(rgb):
    n = len(rgb) // 3
    out = bytearray(n * 4)
    for i in range(n):
        r = rgb[i*3]; g = rgb[i*3+1]; b = rgb[i*3+2]
        v = max(r, g, b)
        if v < 1e-32:
            continue
        m, e = math.frexp(v)
        scale = (m * 256.0) / v
        out[i*4] = max(0, min(255, int(r * scale)))
        out[i*4+1] = max(0, min(255, int(g * scale)))
        out[i*4+2] = max(0, min(255, int(b * scale)))
        out[i*4+3] = max(0, min(255, e + 128))
    return out

def read_rgbe_scanline(fp, width):
    # Check new-style RLE header: 0x02 0x02 hi lo
    b = fp.read(4)
    if len(b) < 4:
        raise ValueError("Truncated HDR scanline")
    if b[0] == 2 and b[1] == 2 and (b[2] & 0x80) == 0:
        lw = (b[2] << 8) | b[3]
        if lw != width:
            raise ValueError(f"HDR width mismatch {lw} != {width}")
        scan = bytearray(width * 4)
        for ch in range(4):
            ptr = 0
            while ptr < width:
                cnt_b = fp.read(1)
                if not cnt_b:
                    raise ValueError("Truncated RLE")
                cnt = cnt_b[0]
                if cnt > 128:
                    run = cnt - 128
                    val = fp.read(1)[0]
                    for k in range(run):
                        scan[(ptr + k) * 4 + ch] = val
                    ptr += run
                else:
                    raw = fp.read(cnt)
                    for k in range(cnt):
                        scan[(ptr + k) * 4 + ch] = raw[k]
                    ptr += cnt
        return scan
    else:
        rest = fp.read((width - 1) * 4)
        return bytearray(b + rest)

def downscale_hdr(path, target_w=512, target_h=256):
    before_disk = os.path.getsize(path)
    with open(path, "rb") as fp:
        header_lines = []
        while True:
            line = fp.readline()
            if not line:
                raise ValueError("Bad HDR header")
            if line in (b"\n", b"\r\n"):
                break
            header_lines.append(line)
        res_line = fp.readline().decode("ascii").strip()
        parts = res_line.split()
        h = int(parts[1]); w = int(parts[3])
        before_ram = w * h * 16
        if w <= target_w and h <= target_h:
            return before_disk, before_disk, before_ram, before_ram, (w, h), (w, h)
        # Read all scanlines into float RGB
        src = bytearray(w * h * 4)
        for y in range(h):
            sl = read_rgbe_scanline(fp, w)
            src[y * w * 4 : (y + 1) * w * 4] = sl
    f_src = rgbe_to_rgb_float(src)
    sx = w // target_w
    sy = h // target_h
    inv = 1.0 / float(sx * sy)
    f_dst = [0.0] * (target_w * target_h * 3)
    for dy in range(target_h):
        for dx in range(target_w):
            sr = sg = sb = 0.0
            for oy in range(sy):
                row = ((dy * sy + oy) * w + dx * sx) * 3
                for ox in range(sx):
                    idx = row + ox * 3
                    sr += f_src[idx]
                    sg += f_src[idx + 1]
                    sb += f_src[idx + 2]
            di = (dy * target_w + dx) * 3
            f_dst[di] = sr * inv
            f_dst[di + 1] = sg * inv
            f_dst[di + 2] = sb * inv
    rgbe_out = rgb_float_to_rgbe(f_dst)
    # Write clean uncompressed Radiance RGBE file (100% RGBELoader compatible & ultra-fast decode!)
    tmp_path = path + ".tmp"
    with open(tmp_path, "wb") as fp:
        fp.write(b"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n")
        fp.write(f"-Y {target_h} +X {target_w}\n".encode("ascii"))
        fp.write(rgbe_out)
    os.replace(tmp_path, path)
    after_disk = os.path.getsize(path)
    after_ram = target_w * target_h * 16
    return before_disk, after_disk, before_ram, after_ram, (w, h), (target_w, target_h)

tot = {"td_b": 0, "td_a": 0, "tr_b": 0, "tr_a": 0, "md_b": 0, "md_a": 0, "mr_b": 0, "mr_a": 0, "hd_b": 0, "hd_a": 0, "hr_b": 0, "hr_a": 0}

for p in sorted(glob.glob("public/textures/*/*.jpg")):
    slot = os.path.basename(os.path.dirname(p))
    base = os.path.basename(p)
    is_hero = slot in HERO_SETS
    is_diff = base.startswith("diff")
    is_nor = base.startswith("nor")
    if is_hero:
        max_d = 1024
        q = 90 if is_nor else (88 if is_diff else 84)
    else:
        max_d = 1024 if is_diff else 512
        q = 88 if is_nor else (86 if is_diff else 82)
    bd, ad, br, ar, bsz, asz = optimize_jpg(p, max_d, q)
    tot["td_b"] += bd; tot["td_a"] += ad; tot["tr_b"] += br; tot["tr_a"] += ar

for p in sorted(glob.glob("public/models/**/textures/*.jpg", recursive=True)):
    base = os.path.basename(p)
    q = 88 if "nor" in base else 84
    bd, ad, br, ar, bsz, asz = optimize_jpg(p, 512, q)
    tot["md_b"] += bd; tot["md_a"] += ad; tot["mr_b"] += br; tot["mr_a"] += ar

for p in sorted(glob.glob("public/hdri/*.hdr")):
    bd, ad, br, ar, bsz, asz = downscale_hdr(p, 512, 256)
    tot["hd_b"] += bd; tot["hd_a"] += ad; tot["hr_b"] += br; tot["hr_a"] += ar
    print(f"HDRI {os.path.basename(p):16s}: {bsz[0]}x{bsz[1]} -> {asz[0]}x{asz[1]} | disk {bd/1e6:.2f} -> {ad/1e6:.2f} MB | float32 {br/1e6:.1f} -> {ar/1e6:.1f} MB")

print("\n=== SUMMARY (DISK & UNCOMPRESSED GPU RGBA+MIPS RAM) ===")
print(f"TEXTURES : disk {tot['td_b']/1e6:6.2f} MB -> {tot['td_a']/1e6:6.2f} MB | GPU RAM {tot['tr_b']/1e6:7.1f} MB -> {tot['tr_a']/1e6:6.1f} MB")
print(f"MODELS   : disk {tot['md_b']/1e6:6.2f} MB -> {tot['md_a']/1e6:6.2f} MB | GPU RAM {tot['mr_b']/1e6:7.1f} MB -> {tot['mr_a']/1e6:6.1f} MB")
print(f"HDRIs    : disk {tot['hd_b']/1e6:6.2f} MB -> {tot['hd_a']/1e6:6.2f} MB | F32 RAM {tot['hr_b']/1e6:7.1f} MB -> {tot['hr_a']/1e6:6.1f} MB")
bd = tot['td_b']+tot['md_b']+tot['hd_b']
ad = tot['td_a']+tot['md_a']+tot['hd_a']
br = tot['tr_b']+tot['mr_b']+tot['hr_b']
ar = tot['tr_a']+tot['mr_a']+tot['hr_a']
print(f"TOTAL    : disk {bd/1e6:6.2f} MB -> {ad/1e6:6.2f} MB ({bd/max(1,ad):.1f}x smaller!) | RAM {br/1e6:7.1f} MB -> {ar/1e6:6.1f} MB ({br/max(1,ar):.1f}x smaller!)")
`;

const res = spawnSync('python3', ['-c', PY_SCRIPT], { stdio: 'inherit' });
if (res.status !== 0) {
  process.exit(res.status ?? 1);
}
