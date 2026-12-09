#!/usr/bin/env python3
"""
PDF Page Extractor, Watermark Cleaner, and Figure Cropper for EJU Past Exams.

Usage:
  python extract_pdfs.py extract-all
  python extract_pdfs.py crop <exam_id> <page_num> <x1_pct> <y1_pct> <x2_pct> <y2_pct> <out_path>
"""

import argparse
import os
import re
import sys
import zlib
from pathlib import Path
from PIL import Image, ImageChops

PDF_DIR = Path(r"e:\BaiduNetdiskDownload")
SCRATCH_DIR = Path(r"C:\Users\yl\.gemini\antigravity\brain\45c4a57a-c8c0-40b4-bca7-a1f6bc61c65e\scratch")
PAGES_HI_DIR = SCRATCH_DIR / "pages_hi"
PAGES_DIR = SCRATCH_DIR / "pages"

EXAM_PDF_MAP = {
    "2019年第1回,EJU日语真题.pdf": "jp-2019-1",
    "2020年第2回,EJU日语真题.pdf": "jp-2020-2",
    "2021年第1回,EJU日语真题.pdf": "jp-2021-1",
    "2021年第2回,EJU日语真题.pdf": "jp-2021-2",
    "2022年第1回,EJU日语真题.pdf": "jp-2022-1",
    "2022年第2回,EJU日语真题.pdf": "jp-2022-2",
    "2023年第1回,EJU日语真题.pdf": "jp-2023-1",
    "2023年第2回,EJU日语真题.pdf": "jp-2023-2",
    "2023年第2回,EJU文科数学真题.pdf": "math1-2023-2",
}

IMG_STREAM_RE = re.compile(
    rb"<</Type/XObject/Subtype/Image/Width\s+(\d+)/Height\s+(\d+)/ColorSpace/DeviceRGB/BitsPerComponent\s+8[^>]*?/Length\s+(\d+)/Filter/FlateDecode>>\s*stream\r?\n"
)

# Precomputed LUT to remove light pastel watermarks (>=215 -> pure white)
# while keeping crisp dark ink and mid-gray table/diagram shading.
CLEAN_LUT = [
    255 if p >= 215 else max(0, min(255, int((p - 15) * 255 / 200)))
    for p in range(256)
]


def clean_page_image(img: Image.Image) -> Image.Image:
    """Convert scanned RGB page to crisp watermark-free grayscale."""
    gray = img.convert("L")
    return gray.point(CLEAN_LUT)


def extract_exam(pdf_path: Path, exam_id: str) -> int:
    hi_dir = PAGES_HI_DIR / exam_id
    lo_dir = PAGES_DIR / exam_id
    hi_dir.mkdir(parents=True, exist_ok=True)
    lo_dir.mkdir(parents=True, exist_ok=True)

    data = pdf_path.read_bytes()
    matches = list(IMG_STREAM_RE.finditer(data))
    if not matches:
        raise RuntimeError(f"No RGB FlateDecode page streams found in {pdf_path}")

    for idx, m in enumerate(matches, start=1):
        hi_path = hi_dir / f"p{idx:03d}.png"
        lo_path = lo_dir / f"p{idx:03d}.png"
        if hi_path.exists() and lo_path.exists():
            continue

        w, h, length = int(m.group(1)), int(m.group(2)), int(m.group(3))
        start = m.end()
        raw_rgb = zlib.decompress(data[start : start + length])
        img = Image.frombytes("RGB", (w, h), raw_rgb)
        cleaned = clean_page_image(img)
        cleaned.save(hi_path, format="PNG", optimize=True)

        # Vision-friendly ~1100px width
        target_w = 1100
        if w > target_w:
            target_h = int(h * (target_w / w))
            resized = cleaned.resize((target_w, target_h), Image.Resampling.LANCZOS)
        else:
            resized = cleaned
        resized.save(lo_path, format="PNG", optimize=True)

    return len(matches)


def extract_all() -> None:
    for pdf_name, exam_id in EXAM_PDF_MAP.items():
        pdf_path = PDF_DIR / pdf_name
        if not pdf_path.exists():
            print(f"[SKIP] Missing {pdf_path}", file=sys.stderr)
            continue
        count = extract_exam(pdf_path, exam_id)
        print(f"[OK] {exam_id}: {count} pages extracted from {pdf_name}")


def crop_figure(
    exam_id: str,
    page_num: int,
    x1_pct: float,
    y1_pct: float,
    x2_pct: float,
    y2_pct: float,
    out_path: Path,
    max_width: int = 1000,
    pad: int = 14,
) -> Path:
    src = PAGES_HI_DIR / exam_id / f"p{page_num:03d}.png"
    if not src.exists():
        raise FileNotFoundError(f"Source page not found: {src}")

    img = Image.open(src).convert("L")
    w, h = img.size

    x1 = max(0, min(w - 1, int(w * (x1_pct / 100.0))))
    y1 = max(0, min(h - 1, int(h * (y1_pct / 100.0))))
    x2 = max(x1 + 1, min(w, int(w * (x2_pct / 100.0))))
    y2 = max(y1 + 1, min(h, int(h * (y2_pct / 100.0))))

    cropped = img.crop((x1, y1, x2, y2))

    # Auto-trim excessive pure-white margins while preserving padding
    bg = Image.new("L", cropped.size, 255)
    diff = ImageChops.difference(cropped, bg)
    bbox = diff.getbbox()
    if bbox:
        bx1, by1, bx2, by2 = bbox
        cw, ch = cropped.size
        cropped = cropped.crop((
            max(0, bx1 - pad),
            max(0, by1 - pad),
            min(cw, bx2 + pad),
            min(ch, by2 + pad),
        ))

    if cropped.width > max_width:
        nh = int(cropped.height * (max_width / cropped.width))
        cropped = cropped.resize((max_width, nh), Image.Resampling.LANCZOS)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    # Quantize to 16 grayscale levels for small, ultra-crisp web PNGs
    optimized = cropped.quantize(colors=16, method=Image.Quantize.MEDIANCUT)
    optimized.save(out_path, format="PNG", optimize=True)
    return out_path


def main() -> None:
    parser = argparse.ArgumentParser(description="EJU PDF extractor & figure cropper")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("extract-all", help="Extract & clean all 6 completed PDFs")

    cp = sub.add_parser("crop", help="Crop figure from high-res cleaned page")
    cp.add_argument("exam_id")
    cp.add_argument("page_num", type=int)
    cp.add_argument("x1_pct", type=float)
    cp.add_argument("y1_pct", type=float)
    cp.add_argument("x2_pct", type=float)
    cp.add_argument("y2_pct", type=float)
    cp.add_argument("out_path")

    args = parser.parse_args()
    if args.cmd == "extract-all":
        extract_all()
    elif args.cmd == "crop":
        out = crop_figure(
            args.exam_id,
            args.page_num,
            args.x1_pct,
            args.y1_pct,
            args.x2_pct,
            args.y2_pct,
            Path(args.out_path),
        )
        print(f"[CROPPED] {out}")


if __name__ == "__main__":
    main()
