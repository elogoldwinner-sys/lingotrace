import { loadLogoImage } from "../logoImage";
import { jpegToPdf } from "./imagePdf";
import type { CertificateBadge } from "./render";

/**
 * The built-in playful certificate (the default when the school has no template of its own): cream paper, green and
 * gold frame, cookie mascots with the letters A / B / C, bunting, the title on a gentle arc, the student's name and
 * reason, points / class-rank chips, badges and two signature lines. Drawn entirely in code on one canvas at 300 dpi
 * and wrapped in a PDF (see imagePdf.ts); canvas text handles Arabic shaping and right-to-left names. The school logo
 * uploaded in the admin settings prints top-center when it exists.
 */

export interface PlayfulRenderData {
  studentName: string;
  reason: string;
  points: number;
  rank: number | null;
  classSize: number | null;
  badges: CertificateBadge[];
  /** The issuing teacher's school logo (drawn top-center); nothing is drawn when absent. */
  logoUrl?: string;
  /** Printed under the left signature line; a blank line is drawn for signing by hand when absent. */
  teacherName?: string;
  /** Printed under the right signature line; a blank line is drawn for signing by hand when absent. */
  principalName?: string;
}

/** A4 landscape in design units (≈ CSS px at 96 dpi) and PDF points. */
const W = 1123;
const H = 794;
const PT = { w: 841.89, h: 595.28 };
/** 1123 × 3.125 ≈ 3509 px = A4 at 300 dpi. */
const PRINT_SCALE = 3.125;

// Palette sampled from the owner's design.
const CREAM = "#FFFAEC";
const GREEN = "#1F5C40";
const GREEN_MID = "#3E8E6A";
const GREEN_DARK = "#17452F";
const GOLD = "#C9A227";
const GOLD_SOFT = "#E3B93B";
const GOLD_DARK = "#9C7A14";
const CHIP_FILL = "#FFF6DC";
const COOKIE = "#EBB264";
const COOKIE_EDGE = "#B9792F";
const CHIP = "#7A4A21";
const PEACH = "#F2A65A";

const AR = `"Amiri", "Noto Naskh Arabic", "Traditional Arabic", "Segoe UI", "DejaVu Serif", serif`;
const EN = `"Playfair Display", Georgia, "Times New Roman", serif`;
const ROUND = `"Baloo Bhaijaan 2", "Comic Sans MS", "Segoe UI", sans-serif`;
const RTL_RE = /[؀-ۿיִ-﷿ﹰ-﻿]/;
const FONTS_CSS =
  "https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Baloo+Bhaijaan+2:wght@500;700&family=Playfair+Display:ital,wght@0,500;0,700;1,400&display=swap";

const LABELS = {
  ar: { title: "شهادة تقدير", points: "نقطة", rank: (r: number, n: number) => `الترتيب ${r} من ${n}`, badges: "الأوسمة:" },
  en: { title: "CERTIFICATE OF APPRECIATION", points: "Points", rank: (r: number, n: number) => `Class Rank ${r} of ${n}`, badges: "Badges:" },
} as const;

/* ───────────────────────────── fonts ───────────────────────────── */

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([p, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms))]);
}

let linkReady: Promise<void> | null = null;
function loadFontStylesheet(): Promise<void> {
  if (linkReady) return linkReady;
  linkReady = new Promise<void>((resolve) => {
    if (document.querySelector("link[data-playful-cert-fonts]")) return resolve();
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = FONTS_CSS;
    link.setAttribute("data-playful-cert-fonts", "1");
    link.onload = () => resolve();
    link.onerror = () => resolve(); // offline: system fonts are used instead
    document.head.appendChild(link);
  });
  return linkReady;
}

async function loadFonts(sample: string): Promise<void> {
  await withTimeout(loadFontStylesheet(), 6000);
  const specs = [
    "700 40px Amiri",
    "400 20px Amiri",
    "700 40px 'Playfair Display'",
    "500 20px 'Playfair Display'",
    "700 60px 'Baloo Bhaijaan 2'",
  ];
  await withTimeout(Promise.allSettled(specs.map((s) => document.fonts.load(s, sample))), 6000);
}

/* ───────────────────────────── helpers ───────────────────────────── */

type Ctx = CanvasRenderingContext2D;
const isRtl = (s: string) => RTL_RE.test(s);

function serif(text: string, weight: number | string, size: number, italic = false): string {
  return `${italic ? "italic " : ""}${weight} ${size}px ${isRtl(text) ? AR : EN}`;
}

/** Draws one line, shrinking it to maxW when needed. */
function drawText(
  ctx: Ctx,
  text: string,
  o: { x: number; y: number; size: number; minSize?: number; weight?: number | string; italic?: boolean; color: string; maxW?: number; font?: string }
): void {
  if (!text) return;
  ctx.direction = isRtl(text) ? "rtl" : "ltr";
  let size = o.size;
  ctx.font = o.font ?? serif(text, o.weight ?? 400, size, o.italic);
  if (o.maxW) {
    const w = ctx.measureText(text).width;
    if (w > o.maxW) {
      size = Math.max(o.minSize ?? 10, (size * o.maxW) / w);
      ctx.font = o.font ?? serif(text, o.weight ?? 400, size, o.italic);
    }
  }
  ctx.fillStyle = o.color;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, o.x, o.y);
}

function wrap(ctx: Ctx, text: string, maxW: number, font: string): string[] {
  ctx.font = font;
  ctx.direction = isRtl(text) ? "rtl" : "ltr";
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ").filter(Boolean)) {
    const test = line ? `${line} ${word}` : word;
    if (!line || ctx.measureText(test).width <= maxW) line = test;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function roundedRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** A small four-point sparkle. */
function sparkle(ctx: Ctx, x: number, y: number, r: number, color: string) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
  ctx.fillStyle = color;
  ctx.fill();
}

/* ───────────────────────────── the frame ───────────────────────────── */

/** Scalloped lace edge + thin inner rules, green ribbon curls in the corners. */
function drawFrame(ctx: Ctx, skipTopRightRibbon = false) {
  // Outer gold lace: a row of small scallops just inside the edge.
  ctx.strokeStyle = GOLD_SOFT;
  ctx.lineWidth = 2;
  const m = 16;
  const r = 9;
  const step = r * 2;
  ctx.beginPath();
  for (let x = m + r; x <= W - m - r; x += step) {
    ctx.moveTo(x - r, m);
    ctx.arc(x, m, r, Math.PI, 0, false);
    ctx.moveTo(x - r, H - m);
    ctx.arc(x, H - m, r, Math.PI, 0, true);
  }
  for (let y = m + r; y <= H - m - r; y += step) {
    ctx.moveTo(m, y - r);
    ctx.arc(m, y, r, -Math.PI / 2, Math.PI / 2, false);
    ctx.moveTo(W - m, y - r);
    ctx.arc(W - m, y, r, -Math.PI / 2, Math.PI / 2, true);
  }
  ctx.stroke();

  // Inner rules: a green line inside a gold one.
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(34, 34, W - 68, H - 68);
  ctx.strokeStyle = GREEN_MID;
  ctx.lineWidth = 1.4;
  ctx.strokeRect(42, 42, W - 84, H - 84);

  // Corner ribbon curls.
  const ribbon = (x: number, y: number, fx: number, fy: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(fx, fy);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(30, -6, 44, 16, 30, 40);
    ctx.bezierCurveTo(22, 54, 6, 52, 0, 40);
    ctx.bezierCurveTo(10, 34, 10, 22, 2, 16);
    ctx.closePath();
    ctx.fillStyle = GREEN_MID;
    ctx.fill();
    ctx.strokeStyle = GREEN_DARK;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  };
  ribbon(52, 52, 1, 1);
  if (!skipTopRightRibbon) ribbon(W - 52, 52, -1, 1);
  ribbon(52, H - 52, 1, -1);
  ribbon(W - 52, H - 52, -1, -1);
}

/* ───────────────────────────── bunting ───────────────────────────── */

function drawBunting(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, sag: number) {
  const midX = (x0 + x1) / 2;
  const midY = Math.max(y0, y1) + sag;
  ctx.strokeStyle = GOLD_DARK;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(midX, midY + sag * 0.4, x1, y1);
  ctx.stroke();

  const colors = [GREEN_MID, GOLD_SOFT, PEACH, "#F6E3B4"];
  const count = 6;
  for (let i = 1; i <= count; i++) {
    const t = i / (count + 1);
    // Point on the quadratic curve.
    const ax = x0 + (midX - x0) * t;
    const ay = y0 + (midY + sag * 0.4 - y0) * t;
    const bx = midX + (x1 - midX) * t;
    const by = midY + sag * 0.4 + (y1 - (midY + sag * 0.4)) * t;
    const px = ax + (bx - ax) * t;
    const py = ay + (by - ay) * t;
    const w = 15;
    const h = 22;
    ctx.beginPath();
    ctx.moveTo(px - w / 2, py);
    ctx.lineTo(px + w / 2, py);
    ctx.lineTo(px, py + h);
    ctx.closePath();
    ctx.fillStyle = colors[i % colors.length];
    ctx.fill();
    ctx.strokeStyle = GOLD_DARK;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

/* ───────────────────────────── cookies + letters ───────────────────────────── */

/** A happy cookie mascot with stick arms and legs; `cap` adds a graduation cap, `wave` raises one arm. */
function drawCookie(ctx: Ctx, cx: number, cy: number, r: number, opts: { cap?: boolean; wave?: boolean } = {}) {
  ctx.save();
  // Legs.
  ctx.strokeStyle = COOKIE_EDGE;
  ctx.lineWidth = Math.max(2, r * 0.09);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.35, cy + r * 0.85);
  ctx.lineTo(cx - r * 0.45, cy + r * 1.35);
  ctx.moveTo(cx + r * 0.35, cy + r * 0.85);
  ctx.lineTo(cx + r * 0.45, cy + r * 1.35);
  // Feet.
  ctx.moveTo(cx - r * 0.6, cy + r * 1.35);
  ctx.lineTo(cx - r * 0.38, cy + r * 1.35);
  ctx.moveTo(cx + r * 0.38, cy + r * 1.35);
  ctx.lineTo(cx + r * 0.6, cy + r * 1.35);
  ctx.stroke();
  // Arms.
  ctx.beginPath();
  if (opts.wave) {
    ctx.moveTo(cx + r * 0.8, cy - r * 0.1);
    ctx.quadraticCurveTo(cx + r * 1.35, cy - r * 0.5, cx + r * 1.3, cy - r * 1.05);
    ctx.moveTo(cx - r * 0.8, cy - r * 0.1);
    ctx.lineTo(cx - r * 1.25, cy + r * 0.35);
  } else {
    ctx.moveTo(cx + r * 0.8, cy - r * 0.1);
    ctx.lineTo(cx + r * 1.25, cy - r * 0.55);
    ctx.moveTo(cx - r * 0.8, cy - r * 0.1);
    ctx.lineTo(cx - r * 1.25, cy - r * 0.55);
  }
  ctx.stroke();
  // Body.
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = COOKIE;
  ctx.fill();
  ctx.strokeStyle = COOKIE_EDGE;
  ctx.lineWidth = Math.max(2, r * 0.07);
  ctx.stroke();
  // Chocolate chips.
  const chips: [number, number, number][] = [
    [-0.45, -0.55, 0.14],
    [0.5, -0.45, 0.12],
    [-0.6, 0.25, 0.11],
    [0.62, 0.3, 0.13],
    [0.05, 0.72, 0.12],
    [-0.15, -0.75, 0.1],
  ];
  ctx.fillStyle = CHIP;
  for (const [dx, dy, dr] of chips) {
    ctx.beginPath();
    ctx.arc(cx + dx * r, cy + dy * r, dr * r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Cheeks.
  ctx.fillStyle = "rgba(235,110,75,0.55)";
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + s * r * 0.48, cy + r * 0.12, r * 0.13, 0, Math.PI * 2);
    ctx.fill();
  }
  // Happy closed eyes.
  ctx.strokeStyle = "#5B3413";
  ctx.lineWidth = Math.max(1.6, r * 0.05);
  ctx.beginPath();
  ctx.arc(cx - r * 0.28, cy - r * 0.22, r * 0.14, Math.PI * 1.15, Math.PI * 1.85);
  ctx.arc(cx + r * 0.28, cy - r * 0.22, r * 0.14, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();
  // Open smile.
  ctx.beginPath();
  ctx.arc(cx, cy + r * 0.18, r * 0.26, Math.PI * 0.15, Math.PI * 0.85);
  ctx.closePath();
  ctx.fillStyle = "#8A4B1F";
  ctx.fill();
  // Graduation cap.
  if (opts.cap) {
    ctx.save();
    ctx.translate(cx, cy - r * 0.92);
    ctx.rotate(-0.12);
    ctx.fillStyle = "#27364F";
    ctx.beginPath();
    ctx.ellipse(0, r * 0.1, r * 0.52, r * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-r * 0.52, -r * 0.28, r * 1.04, r * 0.16);
    ctx.beginPath();
    ctx.moveTo(-r * 0.62, -r * 0.12);
    ctx.lineTo(r * 0.62, -r * 0.12);
    ctx.lineTo(0, -r * 0.34);
    ctx.closePath();
    ctx.fill();
    // Tassel.
    ctx.strokeStyle = GOLD_SOFT;
    ctx.lineWidth = Math.max(1.5, r * 0.045);
    ctx.beginPath();
    ctx.moveTo(r * 0.4, -r * 0.1);
    ctx.quadraticCurveTo(r * 0.62, r * 0.18, r * 0.55, r * 0.42);
    ctx.stroke();
    ctx.fillStyle = GOLD_SOFT;
    ctx.beginPath();
    ctx.arc(r * 0.55, r * 0.48, r * 0.07, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/** A big chunky letter with a soft shadow, gold outline and green fill. */
function drawLetter(ctx: Ctx, letter: string, x: number, y: number, size: number, rotate: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotate);
  ctx.font = `700 ${size}px ${ROUND}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  ctx.fillStyle = "rgba(23,69,47,0.22)";
  ctx.fillText(letter, size * 0.045, size * 0.05);
  ctx.strokeStyle = GOLD_SOFT;
  ctx.lineWidth = size * 0.075;
  ctx.strokeText(letter, 0, 0);
  ctx.fillStyle = GREEN_MID;
  ctx.fillText(letter, 0, 0);
  ctx.restore();
}

/* ───────────────────────────── text blocks ───────────────────────────── */

/** The title on a gentle upward arc, letter by letter. */
function drawArcTitle(ctx: Ctx, text: string, cx: number, cy: number, size: number, arcHeight: number, spacing: number) {
  ctx.font = `700 ${size}px ${isRtl(text) ? AR : EN}`;
  if (isRtl(text)) {
    // Arabic letters join, so the title is drawn as one shaped line (no per-letter arc).
    ctx.direction = "rtl";
    ctx.fillStyle = GOLD;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(text, cx, cy + arcHeight * 0.5);
    return;
  }
  const widths = [...text].map((ch) => ctx.measureText(ch).width + spacing);
  const total = widths.reduce((a, b) => a + b, 0) - spacing;
  let x = cx - total / 2;
  ctx.fillStyle = GOLD;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  [...text].forEach((ch, i) => {
    const t = total ? (x + widths[i] / 2 - cx) / (total / 2) : 0; // -1 … 1 across the arc
    const y = cy + arcHeight * t * t; // parabola, ends dipped
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * arcHeight * 0.0035);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    x += widths[i];
  });
}

function drawChips(ctx: Ctx, items: string[], cx: number, cy: number, h: number, maxW: number) {
  const padX = 13;
  const gap = 10;
  let size = 15;
  let widths: number[] = [];
  for (; size >= 10; size -= 0.5) {
    ctx.font = `700 ${size}px ${AR}`;
    widths = items.map((t) => ctx.measureText(t).width + padX * 2);
    if (widths.reduce((a, b) => a + b, 0) + gap * (items.length - 1) <= maxW) break;
  }
  ctx.font = `700 ${size}px ${AR}`;
  widths = items.map((t) => ctx.measureText(t).width + padX * 2);
  const total = widths.reduce((a, b) => a + b, 0) + gap * (items.length - 1);
  let x = cx - total / 2;
  const top = cy - h / 2;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  items.forEach((text, i) => {
    roundedRect(ctx, x, top, widths[i], h, h / 2);
    ctx.fillStyle = CHIP_FILL;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = GOLD;
    ctx.stroke();
    ctx.fillStyle = GREEN;
    ctx.direction = isRtl(text) ? "rtl" : "ltr";
    ctx.fillText(text, x + padX, cy + size * 0.35);
    x += widths[i] + gap;
  });
}

function drawBadgeLine(ctx: Ctx, badges: CertificateBadge[], label: string, cx: number, cy: number, maxW: number) {
  if (badges.length === 0) return;
  const labelSize = 13;
  ctx.font = `700 ${labelSize}px ${AR}`;
  const labelW = ctx.measureText(label).width;
  let size = 12;
  let gap = 12;
  let items = badges.map((b) => `${b.icon} ${b.name}`);
  const widthOf = (list: string[]) => labelW + 8 + list.reduce((n, t) => n + ctx.measureText(t).width, 0) + gap * (list.length - 1);
  ctx.font = `700 ${size}px ${AR}`;
  if (widthOf(items) > maxW) {
    size = 15;
    gap = 8;
    items = badges.map((b) => b.icon);
    ctx.font = `700 ${size}px ${AR}`;
    while (items.length > 1 && widthOf(items) > maxW) {
      items = [...items.slice(0, -2), `+${badges.length - (items.length - 2)}`];
    }
  }
  const total = widthOf(items);
  let x = cx - total / 2;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 ${labelSize}px ${AR}`;
  ctx.fillStyle = GREEN_MID;
  ctx.fillText(label, x, cy + labelSize * 0.35);
  x += labelW + 8;
  ctx.font = `700 ${size}px ${AR}`;
  ctx.fillStyle = GREEN;
  for (const item of items) {
    ctx.fillText(item, x, cy + size * 0.35);
    x += ctx.measureText(item).width + gap;
  }
}

function drawSignature(ctx: Ctx, cx: number, lineY: number, name: string | undefined) {
  ctx.strokeStyle = GREEN;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx - 92, lineY);
  ctx.lineTo(cx + 92, lineY);
  ctx.stroke();
  if (name && name.trim()) {
    drawText(ctx, name.trim(), { x: cx, y: lineY + 26, size: 17, weight: 600, color: GREEN, maxW: 210 });
  }
}

/* ───────────────────────────── the certificate ───────────────────────────── */

export async function renderPlayfulCanvas(data: PlayfulRenderData, scale = PRINT_SCALE): Promise<HTMLCanvasElement> {
  const name = data.studentName.replace(/\s+/g, " ").trim();
  const reason = data.reason.replace(/\s+/g, " ").trim();
  const arabic = isRtl(`${name} ${reason}`);
  const L = arabic ? LABELS.ar : LABELS.en;
  await loadFonts(`${name} ${reason} ${data.badges.map((b) => b.name).join(" ")} ${L.title} ABC 0123456789`);

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);

  // Paper.
  ctx.fillStyle = CREAM;
  ctx.fillRect(0, 0, W, H);

  drawFrame(ctx);
  drawBunting(ctx, 120, 84, 420, 66, 34);
  drawBunting(ctx, W - 420, 66, W - 120, 84, 34);

  // Scattered sparkles.
  const sparkles: [number, number, number][] = [
    [300, 60, 7],
    [520, 96, 5],
    [640, 60, 6],
    [830, 118, 7],
    [96, 330, 6],
    [1030, 350, 6],
    [250, 700, 6],
    [880, 640, 5],
    [70, 700, 7],
    [1052, 700, 7],
  ];
  for (const [x, y, r] of sparkles) sparkle(ctx, x, y, r, GOLD_SOFT);

  // Mascots: A + capped cookie (top-left), B + waving cookie (top-right), C (bottom-left), waving cookie (bottom-right).
  drawLetter(ctx, "A", 168, 236, 150, -0.05);
  drawCookie(ctx, 235, 300, 44, { cap: true });
  drawLetter(ctx, "B", W - 178, 240, 150, 0.04);
  drawCookie(ctx, W - 205, 128, 40, { wave: true });
  drawLetter(ctx, "C", 152, H - 108, 140, -0.03);
  drawCookie(ctx, W - 152, H - 132, 40, { wave: true });

  // School logo top-center (uploaded in the admin settings), then the title below it.
  const logo = await withTimeout(loadLogoImage(data.logoUrl), 6000);
  if (logo && logo.naturalWidth) {
    const maxW = 108;
    const maxH = 58;
    const ratio = Math.min(maxW / logo.naturalWidth, maxH / logo.naturalHeight);
    const w = logo.naturalWidth * ratio;
    const h = logo.naturalHeight * ratio;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(logo, W / 2 - w / 2, 44 + (maxH - h) / 2, w, h);
  }

  // Title (4pt larger than the original 26).
  drawArcTitle(ctx, L.title, W / 2, 152, 30, 14, arabic ? 0 : 2);

  // Name + reason.
  drawText(ctx, name, { x: W / 2, y: 330, size: 62, minSize: 26, weight: 700, color: GREEN, maxW: 640 });
  const reasonFont = serif(reason, 500, 24);
  const reasonLines = wrap(ctx, reason, 620, reasonFont).slice(0, 2);
  reasonLines.forEach((line, i) => {
    drawText(ctx, line, { x: W / 2, y: 398 + i * 32, size: 24, weight: 500, color: GREEN, maxW: 620 });
  });

  // Chips + badges.
  const medal = data.rank === 1 ? "🥇" : data.rank === 2 ? "🥈" : data.rank === 3 ? "🥉" : "🏅";
  const items = [`⭐ ${data.points} ${L.points}`];
  if (data.rank && data.classSize) items.push(`${medal} ${L.rank(data.rank, data.classSize)}`);
  drawChips(ctx, items, W / 2, 508, 30, 560);
  drawBadgeLine(ctx, data.badges, L.badges, W / 2, 556, 560);

  // Signature lines.
  drawSignature(ctx, 380, 700, data.teacherName);
  drawSignature(ctx, 743, 700, data.principalName);

  return canvas;
}

/** One finished A4-landscape certificate as PDF bytes. */
export async function buildPlayfulCertificatePdf(data: PlayfulRenderData): Promise<Uint8Array> {
  const canvas = await renderPlayfulCanvas(data);
  const blob: Blob = await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The certificate image could not be created."))), "image/jpeg", 0.92)
  );
  return jpegToPdf({
    jpeg: new Uint8Array(await blob.arrayBuffer()),
    widthPx: canvas.width,
    heightPx: canvas.height,
    widthPt: PT.w,
    heightPt: PT.h,
    title: data.studentName.trim() || "Certificate",
  });
}

/**
 * The ready-made school template: the playful design's artwork with every zone LingoTrace stamps data into left
 * completely empty (landscape; zones = LAYOUTS.landscape in template.ts). Principals can upload it as it is, or give it
 * to a designer / AI tool as the starting point. Nothing is drawn inside the title ribbon, name, reason, points, badges,
 * signature, stamp, date or logo zones except the plain empty ribbon and the empty logo circle.
 */
export async function renderTemplateArtCanvas(scale = PRINT_SCALE): Promise<HTMLCanvasElement> {
  await loadFonts("ABC");
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  ctx.fillStyle = CREAM;
  ctx.fillRect(0, 0, W, H);
  drawFrame(ctx, true);
  drawBunting(ctx, 110, 84, 400, 68, 30);
  drawBunting(ctx, 760, 68, 900, 84, 20);

  const sparkles: [number, number, number][] = [[300, 150, 6], [96, 470, 6], [860, 560, 5], [250, 730, 6], [1052, 560, 7], [70, 100, 6]];
  for (const [x, y, r] of sparkles) sparkle(ctx, x, y, r, GOLD_SOFT);

  // Empty title ribbon (the zone for "Certificate of Appreciation").
  roundedRect(ctx, 410, 58, 340, 66, 14);
  ctx.fillStyle = "#FFF3CC";
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = GOLD;
  ctx.stroke();

  // Empty circle for the school logo (top right).
  ctx.beginPath();
  ctx.arc(1004, 92, 56, 0, Math.PI * 2);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = GOLD;
  ctx.stroke();

  // Mascots sit in the side margins, outside every data zone.
  drawLetter(ctx, "A", 140, 250, 150, -0.05);
  drawCookie(ctx, 205, 330, 40, { cap: true });
  drawLetter(ctx, "B", 985, 350, 150, 0.04);
  drawCookie(ctx, 1000, 450, 38, { wave: true });
  drawLetter(ctx, "C", 152, H - 108, 140, -0.03);
  drawCookie(ctx, W - 152, H - 132, 40, { wave: true });
  return canvas;
}
