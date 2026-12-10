import { loadLogoImage } from "../logoImage";
import { jpegToPdf } from "./imagePdf";
import type { CertificateBadge } from "./render";
import type { TemplateCertificateInfo } from "../../types";

/**
 * Certificates on the SCHOOL'S OWN template.
 *
 * The school supplies the artwork (an A4 picture or PDF page, landscape or portrait). LingoTrace supplies the standard:
 * fixed zones — see LAYOUTS — where it prints the student's name, the reason, points / class rank, badges, the subject
 * teacher's and principal's signatures, the school stamp, the date and the LingoTrace logo. The school leaves those zones
 * free in its design (the downloadable guide, drawGuide(), shows exactly where). Signatures and stamp can be switched off
 * by the principal. Drawn on one canvas at 300 dpi and wrapped in a PDF (see imagePdf.ts); canvas text handles Arabic
 * shaping and right-to-left names.
 */

export type Orientation = "landscape" | "portrait";
export type LabelLang = "ar" | "en";

export interface TemplateRenderData {
  studentName: string;
  reason: string;
  points: number;
  rank: number | null;
  classSize: number | null;
  badges: CertificateBadge[];
  /** When it was issued (ms). */
  issuedAt: number;
  /** The school logo uploaded in the admin/teacher settings, drawn in the artwork's top-right circle; nothing is drawn when absent. */
  logoUrl?: string;
  info: TemplateCertificateInfo;
}

/* ───────────────────────────── the standard ───────────────────────────── */

interface Layout {
  /** Page size in design units (≈ CSS px at 96 dpi: A4 = 1123 × 794). */
  w: number;
  h: number;
  /** Page size in PDF points. */
  pt: { w: number; h: number };
  name: { cx: number; base: number; maxW: number; size: number };
  /** Certificate title (e.g. شهادة تقدير), drawn as one line inside the artwork's top ribbon. */
  title: { cx: number; base: number; maxW: number; size: number };
  reason: { cx: number; base: number; maxW: number; size: number; pitch: number; maxLines: number };
  chips: { cx: number; cy: number; h: number; maxW: number };
  badges: { cx: number; cy: number; maxW: number };
  teacher: { cx: number; line: number };
  principal: { cx: number; line: number };
  stamp: { cx: number; cy: number; size: number };
  /** School logo: fits inside the artwork's empty top-right circle (the guide marks it). */
  logo: { cx: number; cy: number; maxW: number; maxH: number };
  date: { cx: number; y: number };
  brand: { cx: number; cy: number };
}

export const LAYOUTS: Record<Orientation, Layout> = {
  landscape: {
    w: 1123,
    h: 794,
    pt: { w: 841.89, h: 595.28 },
    name: { cx: 561.5, base: 290, maxW: 540, size: 46 },
    title: { cx: 580, base: 104, maxW: 310, size: 30 },
    reason: { cx: 561.5, base: 352, maxW: 560, size: 21, pitch: 29, maxLines: 3 },
    chips: { cx: 561.5, cy: 470, h: 28, maxW: 560 },
    badges: { cx: 561.5, cy: 516, maxW: 560 },
    teacher: { cx: 420, line: 610 },
    principal: { cx: 703, line: 610 },
    stamp: { cx: 561.5, cy: 580, size: 92 },
    logo: { cx: 1004, cy: 92, maxW: 132, maxH: 104 },
    date: { cx: 561.5, y: 692 },
    brand: { cx: 561.5, cy: 718 },
  },
  portrait: {
    w: 794,
    h: 1123,
    pt: { w: 595.28, h: 841.89 },
    name: { cx: 397, base: 470, maxW: 600, size: 42 },
    title: { cx: 397, base: 405, maxW: 500, size: 30 },
    reason: { cx: 397, base: 540, maxW: 560, size: 20, pitch: 28, maxLines: 3 },
    chips: { cx: 397, cy: 650, h: 28, maxW: 560 },
    badges: { cx: 397, cy: 698, maxW: 560 },
    teacher: { cx: 165, line: 992 },
    principal: { cx: 629, line: 992 },
    stamp: { cx: 397, cy: 932, size: 108 },
    logo: { cx: 676, cy: 82, maxW: 110, maxH: 96 },
    date: { cx: 397, y: 1038 },
    brand: { cx: 397, cy: 1082 },
  },
};

/** 1123 × 3.125 ≈ 3509 px = A4 at 300 dpi. */
const PRINT_SCALE = 3.125;

const NAVY = "#0D3F7B";
const GOLD = "#C9A227";
const MUTED = "#5B6477";
const LANDSCAPE_V3_SIGNATURES = { teacher: { cx: 326, line: 610 }, principal: { cx: 797, line: 610 } };
const LANDSCAPE_V2_LOGO = { cx: 950, cy: 148, maxW: 112, maxH: 90 };
export const DEFAULT_TEXT_COLOR = NAVY;

const AR = `"Amiri", "Noto Naskh Arabic", "Traditional Arabic", "Segoe UI", "DejaVu Serif", serif`;
const CAIRO = `"Cairo", ${AR}`;
const EN = `"Playfair Display", Georgia, "Times New Roman", serif`;
const RTL_RE = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const FONTS_CSS =
  "https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Playfair+Display:ital,wght@0,500;0,700;1,400&display=swap";

const LABELS = {
  ar: { title: "شهادة تقدير", points: "نقطة", rank: (r: number, n: number) => `الترتيب ${r} من ${n}`, badges: "الأوسمة:", teacher: "معلم المادة", principal: "مدير المدرسة" },
  en: { title: "CERTIFICATE OF APPRECIATION", points: "Points", rank: (r: number, n: number) => `Class Rank ${r} of ${n}`, badges: "Badges:", teacher: "Subject Teacher", principal: "School Principal" },
} as const;

/* ───────────────────────────── image + font loading ───────────────────────────── */

/** Cloudinary: the template page as a white-backed JPEG, at most A4-at-300-dpi wide, and a clean CORS-safe URL for canvas drawing. */
export function templateImageUrl(uploadedUrl: string, isPdf: boolean): string {
  const marker = "/upload/";
  const at = uploadedUrl.indexOf(marker);
  if (at < 0) return uploadedUrl;
  const head = uploadedUrl.slice(0, at + marker.length);
  const tail = uploadedUrl.slice(at + marker.length).replace(/\.[a-z0-9]+(\?.*)?$/i, ".jpg");
  return `${head}${isPdf ? "pg_1," : ""}w_3508,c_limit,b_white,f_jpg,q_90/${tail}`;
}

/** Loads an image for drawing onto a canvas; rejects (so callers can tell the user) when it can't be loaded. */
export function loadCorsImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("The template image could not be loaded."));
    img.src = url;
  });
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([p, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms))]);
}

let linkReady: Promise<void> | null = null;
function loadFontStylesheet(): Promise<void> {
  if (linkReady) return linkReady;
  linkReady = new Promise<void>((resolve) => {
    if (document.querySelector("link[data-template-cert-fonts]")) return resolve();
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = FONTS_CSS;
    link.setAttribute("data-template-cert-fonts", "1");
    link.onload = () => resolve();
    link.onerror = () => resolve(); // offline: system serif fonts are used instead
    document.head.appendChild(link);
  });
  return linkReady;
}

let cairoReady: Promise<void> | null = null;
function loadCairoStylesheet(): Promise<void> {
  if (!cairoReady) {
    cairoReady = new Promise<void>((resolve) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = "https://fonts.googleapis.com/css2?family=Cairo:wght@500;700&display=swap";
      link.onload = link.onerror = () => resolve();
      document.head.appendChild(link);
    });
  }
  return cairoReady;
}

async function loadFonts(sample: string, cairo = false): Promise<void> {
  await withTimeout(Promise.all(cairo ? [loadFontStylesheet(), loadCairoStylesheet()] : [loadFontStylesheet()]), 6000);
  const specs = [ "700 40px Amiri", "400 20px Amiri", "700 40px 'Playfair Display'", "500 20px 'Playfair Display'"];
  if (cairo) specs.push("700 50px Cairo", "500 20px Cairo");
  await withTimeout(Promise.allSettled(specs.map((s) => document.fonts.load(s, sample))), 6000);
}

/* ───────────────────────────── drawing helpers ───────────────────────────── */

type Ctx = CanvasRenderingContext2D;
// Cairo is used only in the landscape Arabic school-certificate rendering.
// Keep guides, portrait certificates and English certificates on their existing fonts.
const cairoContexts = new WeakSet<Ctx>();
const arabicFont = (ctx: Ctx) => cairoContexts.has(ctx) ? CAIRO : AR;
const isRtl = (s: string) => RTL_RE.test(s);

interface TextOpts {
  x: number;
  y: number;
  size: number;
  minSize?: number;
  weight?: number | string;
  italic?: boolean;
  family?: "ar" | "en";
  color: string;
  align?: CanvasTextAlign;
  maxW?: number;
}

function fontFor(ctx: Ctx, o: TextOpts, size: number, text: string): string {
  const fam = (o.family ?? (isRtl(text) ? "ar" : "en")) === "ar" ? arabicFont(ctx) : EN;
  return `${o.italic ? "italic " : ""}${o.weight ?? 400} ${size}px ${fam}`;
}

/** Draws one line, shrinking it to `maxW` if needed. Returns the width drawn. */
function drawText(ctx: Ctx, text: string, o: TextOpts): number {
  if (!text) return 0;
  let size = o.size;
  ctx.direction = isRtl(text) ? "rtl" : "ltr";
  ctx.font = fontFor(ctx, o, size, text);
  let w = ctx.measureText(text).width;
  if (o.maxW && w > o.maxW) {
    size = Math.max(o.minSize ?? 10, (size * o.maxW) / w);
    ctx.font = fontFor(ctx, o, size, text);
    w = ctx.measureText(text).width;
  }
  ctx.fillStyle = o.color;
  ctx.textAlign = o.align ?? "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, o.x, o.y);
  return w;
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

function drawImageFit(ctx: Ctx, img: HTMLImageElement, cx: number, cy: number, maxW: number, maxH: number, anchor: "center" | "bottom" = "center") {
  const ratio = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
  const w = img.naturalWidth * ratio;
  const h = img.naturalHeight * ratio;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, cx - w / 2, anchor === "bottom" ? cy - h : cy - h / 2, w, h);
}

const pad = (n: number) => String(n).padStart(2, "0");
function dateText(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The lines of text that make up the chips / badge row, in the school's label language. */
function statItems(data: TemplateRenderData): string[] {
  const L = LABELS[data.info.labelLang];
  const items = [data.info.labelLang === "ar" ? `⭐ ${data.points} ${L.points}` : `⭐ ${data.points} ${L.points}`];
  if (data.rank && data.classSize) {
    const medal = data.rank === 1 ? "🥇" : data.rank === 2 ? "🥈" : data.rank === 3 ? "🥉" : "🏅";
    items.push(`${medal} ${L.rank(data.rank, data.classSize)}`);
  }
  return items;
}

function drawChips(ctx: Ctx, items: string[], z: Layout["chips"]) {
  const padX = 12;
  const gap = 8;
  let size = 14.5;
  let widths: number[] = [];
  const measure = (s: number) => {
    ctx.font = `700 ${s}px ${arabicFont(ctx)}`;
    return items.map((t) => {
      ctx.direction = isRtl(t) ? "rtl" : "ltr";
      return ctx.measureText(t).width + padX * 2;
    });
  };
  for (; size >= 10.5; size -= 0.5) {
    widths = measure(size);
    if (widths.reduce((a, b) => a + b, 0) + gap * (items.length - 1) <= z.maxW) break;
  }
  widths = measure(size);
  const total = widths.reduce((a, b) => a + b, 0) + gap * (items.length - 1);
  let x = z.cx - total / 2;
  const top = z.cy - z.h / 2;
  items.forEach((text, i) => {
    roundedRect(ctx, x, top, widths[i], z.h, z.h / 2);
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = GOLD;
    ctx.stroke();
    drawText(ctx, text, { x: x + widths[i] / 2, y: z.cy + size * 0.34, size, weight: 700, color: NAVY });
    x += widths[i] + gap;
  });
}

function drawBadges(ctx: Ctx, badges: CertificateBadge[], lang: LabelLang, color: string, z: Layout["badges"]) {
  if (badges.length === 0) return;
  const label = LABELS[lang].badges;
  const labelSize = 13;
  const font = (s: number) => `700 ${s}px ${lang === "ar" ? arabicFont(ctx) : EN}`;
  const widthOf = (text: string, s: number) => {
    ctx.font = font(s);
    ctx.direction = isRtl(text) ? "rtl" : "ltr";
    return ctx.measureText(text).width;
  };
  // Try icon + name for every badge; if too wide, icons only; if still too wide, "+N".
  let size = 13;
  let gap = 14;
  let items = badges.map((b) => `${b.icon} ${b.name}`);
  const total = (list: string[], s: number, g: number) => widthOf(label, labelSize) + 8 + list.reduce((n, t) => n + widthOf(t, s), 0) + g * (list.length - 1);
  if (total(items, size, gap) > z.maxW) {
    size = 18;
    gap = 8;
    items = badges.map((b) => b.icon);
    while (items.length > 1 && total(items, size, gap) > z.maxW) items = [...items.slice(0, -2), `+${badges.length - (items.length - 2)}`];
  }
  const all = total(items, size, gap);
  const y = z.cy + 5;
  const parts = [{ text: label, s: labelSize, c: GOLD }, ...items.map((t) => ({ text: t, s: size, c: color }))];
  if (lang === "ar") {
    let x = z.cx + all / 2; // Arabic reads right → left: the label sits on the right
    parts.forEach((p, i) => {
      const w = widthOf(p.text, p.s);
      drawText(ctx, p.text, { x, y, size: p.s, weight: 700, color: p.c, align: "right", family: "ar" });
      x -= w + (i === 0 ? 8 : gap);
    });
  } else {
    let x = z.cx - all / 2;
    parts.forEach((p, i) => {
      const w = widthOf(p.text, p.s);
      drawText(ctx, p.text, { x, y, size: p.s, weight: 700, color: p.c, align: "left" });
      x += w + (i === 0 ? 8 : gap);
    });
  }
}

async function drawSignature(ctx: Ctx, cx: number, line: number, imgUrl: string | undefined, name: string, role: string, color: string) {
  const img = await loadLogoImage(imgUrl);
  if (img?.naturalWidth) drawImageFit(ctx, img, cx, line - 4, 200, 62, "bottom");
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx - 118, line);
  ctx.lineTo(cx + 118, line);
  ctx.stroke();
  drawText(ctx, name, { x: cx, y: line + 20, size: 16, minSize: 11, weight: 700, color, maxW: 236 });
  // The preview (and some schools) pass the role label as the name; don't print the same line twice.
  if (name.trim() !== role.trim()) drawText(ctx, role, { x: cx, y: line + 39, size: 14, weight: 500, color, maxW: 236 });
}

/* ─────────────── arched ribbon title (SVG textPath keeps Arabic joined) ─────────────── */

const arcFontCache = new Map<string, Promise<string>>();

/** True when any codepoint of `text` falls inside a CSS unicode-range list ("U+0600-06FF, U+0620"). */
function unicodeRangeCovers(range: string | null, text: string): boolean {
  if (!range) return true;
  const spans = range
    .split(",")
    .map((s) => /^U\+([0-9A-Fa-f]{4,6})(?:-([0-9A-Fa-f]{4,6}))?$/.exec(s.trim()) || /^U\+([0-9A-Fa-f?]{4,6})$/.exec(s.trim()))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => {
      const a = parseInt(m[1].replace(/\?/g, "0"), 16);
      const b = m[2] ? parseInt(m[2], 16) : parseInt(m[1].replace(/\?/g, "F"), 16);
      return [a, b] as const;
    });
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (spans.some(([a, b]) => cp >= a && cp <= b)) return true;
  }
  return false;
}

/** The Google-Fonts @font-face blocks for one family (bold, upright) with the woff2 inlined as data URIs — image-SVGs can't load external fonts. */
function arcFontCss(family: "ar" | "en", text: string): Promise<string> {
  let p = arcFontCache.get(family);
  if (!p) {
    p = (async () => {
      const css = await (await fetch(FONTS_CSS)).text();
      const want = family === "ar" ? "Amiri" : "Playfair Display";
      const out: string[] = [];
      for (const b of css.match(/@font-face\s*{[^}]*}/g) || []) {
        if (!b.includes(`'${want}'`)) continue;
        if (!/font-weight:\s*700\b/.test(b) || /font-style:\s*italic/.test(b)) continue;
        const um = /unicode-range:\s*([^;]+);/.exec(b);
        if (!unicodeRangeCovers(um ? um[1] : null, text)) continue;
        const sm = /url\((https:[^)]+)\)\s*format\('woff2'\)/.exec(b);
        if (!sm) continue;
        const bytes = new Uint8Array(await (await fetch(sm[1])).arrayBuffer());
        let bin = "";
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        out.push(b.replace(sm[0], `url(data:font/woff2;base64,${btoa(bin)}) format('woff2')`));
      }
      return out.join("\n");
    })();
    arcFontCache.set(family, p);
  }
  return p;
}

/** Draws the certificate title arched along the top ribbon. `base` is the baseline at the arch apex, which sits at the ribbon's own apex (z.cx). Falls back to flat text if the SVG can't load. */
async function drawArcTitle(ctx: Ctx, text: string, color: string, z: Layout["title"]) {
  const rtl = isRtl(text);
  const fam = rtl ? AR : EN;
  // Arabic is drawn larger so the short title spans enough of the arc to read as curved; English shrinks to fit the ribbon.
  let size = rtl ? Math.round(z.size * 1.3) : z.size;
  for (; size > 12; size -= 1) {
    ctx.font = `700 ${size}px ${fam}`;
    if (ctx.measureText(text).width <= z.maxW) break;
  }
  const R = 500;
  const a = z.maxW / 2;
  const sag = R - Math.sqrt(R * R - a * a);
  const W = Math.ceil(z.maxW + 80);
  const y0 = Math.ceil(size * 1.2);
  const H = Math.ceil(y0 + sag + size * 0.45);
  try {
    const style = await arcFontCss(rtl ? "ar" : "en", text);
    const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}">` +
      `<style>${style}</style>` +
      `<defs><path id="arc" d="M ${W / 2 - a} ${y0 + sag} A ${R} ${R} 0 0 1 ${W / 2 + a} ${y0 + sag}" fill="none"/></defs>` +
      `<text font-family="'${rtl ? "Amiri" : "Playfair Display"}', serif" font-weight="700" font-size="${size}" fill="${color}">` +
      `<textPath href="#arc" xlink:href="#arc" startOffset="50%" text-anchor="middle">${esc}</textPath></text></svg>`;
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try {
      const img = await new Promise<HTMLImageElement | null>((resolve) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => resolve(null);
        i.src = url;
      });
      if (img?.naturalWidth) {
        ctx.drawImage(img, z.cx - W / 2, z.base - y0, W, H);
        return;
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    /* fall through to flat text */
  }
  drawText(ctx, text, { x: z.cx, y: z.base, size: z.size, minSize: 12, weight: 700, color, maxW: z.maxW });
}

// Fixed “شَهَادَةُ تَقْدِيرٍ” lettering shaped from Wingx by Anyone ae. No font binary is distributed.
const WINGX_TITLE_BOUNDS = { x: -2, y: -946, w: 5481, h: 1288 };
const WINGX_TITLE_PATH = "M223 262 233 292C193 292 90 292 45 292L35 262C75 262 178 262 223 262ZM223 312 233 342C193 342 90 342 45 342L35 312C75 312 178 312 223 312ZM273 -244C273 -111 278 -50 322 -50V0C301 0 281 -3 262 -7C239 77 179 146 102 182L-2 155C41 129 74 31 74 -87V-542L273 -489ZM321 0V-50C348 -50 370 -78 371 -184V-543L569 -489V-248C569 -111 458 0 321 0ZM473 187C436 187 406 156 406 119C406 82 436 51 473 51C511 51 541 82 541 119C541 156 511 187 473 187ZM347 187C309 187 279 156 279 119C279 82 309 51 347 51C384 51 414 82 414 119C414 156 384 187 347 187ZM800 60 810 90C770 90 667 90 622 90L612 60C652 60 755 60 800 60ZM1190 -186C1190 -77 1212 -50 1240 -50V0C1176 0 1119 -24 1076 -63C1025 -23 962 0 893 0H632L645 -50H893C948 -50 993 -160 993 -298C993 -435 948 -545 893 -545C865 -545 842 -517 842 -407V-284L645 -343V-353C650 -485 755 -595 893 -595C1057 -595 1190 -462 1190 -298ZM1277 -729C1277 -765 1302 -790 1338 -790C1373 -790 1398 -765 1398 -729C1398 -694 1373 -669 1338 -669C1302 -669 1277 -694 1277 -729ZM1348 -714V-745C1348 -770 1343 -780 1338 -780C1333 -780 1328 -775 1328 -745V-714C1328 -689 1333 -679 1338 -679C1343 -679 1348 -684 1348 -714ZM1884 0C1828 0 1776 -19 1735 -50C1693 -19 1642 0 1586 0H1238V-50H1421C1341 -103 1288 -194 1288 -298C1288 -462 1421 -596 1586 -596L1834 -529V-188C1834 -78 1856 -50 1884 -50ZM1586 -50C1613 -50 1636 -78 1636 -188V-531L1581 -546C1528 -539 1487 -431 1487 -298C1487 -161 1531 -50 1586 -50ZM1650 -645C1613 -645 1582 -676 1582 -713C1582 -750 1613 -781 1650 -781C1687 -781 1718 -750 1718 -713C1718 -676 1687 -645 1650 -645ZM1523 -645C1486 -645 1456 -676 1456 -713C1456 -750 1486 -781 1523 -781C1561 -781 1591 -750 1591 -713C1591 -676 1561 -645 1523 -645ZM2103 -804 2113 -774C2073 -774 1970 -774 1925 -774L1915 -804C1955 -804 2058 -804 2103 -804ZM2094 -596C2057 -596 2027 -626 2027 -663C2027 -701 2057 -731 2094 -731C2132 -731 2162 -701 2162 -663C2162 -626 2132 -596 2094 -596ZM1968 -596C1930 -596 1900 -626 1900 -663C1900 -701 1930 -731 1968 -731C2005 -731 2035 -701 2035 -663C2035 -626 2005 -596 1968 -596ZM1882 0V-50C1909 -50 1931 -78 1932 -184V-543L2130 -489V-248C2130 -111 2019 0 1882 0ZM2646 -825C2606 -825 2591 -825 2519 -825L2509 -855H2591C2586 -865 2586 -875 2586 -885C2586 -921 2611 -946 2646 -946C2682 -946 2707 -921 2707 -885C2707 -850 2682 -825 2646 -825ZM2656 -870V-901C2656 -926 2651 -936 2646 -936C2641 -936 2636 -931 2636 -901V-870C2636 -845 2641 -835 2646 -835C2651 -835 2656 -840 2656 -870ZM2603 0C2439 0 2305 -133 2305 -298C2305 -462 2439 -596 2603 -596L2851 -529V-248C2851 -111 2740 0 2603 0ZM2603 -50C2630 -50 2653 -78 2653 -188V-531L2598 -546C2545 -539 2504 -431 2504 -298C2504 -161 2548 -50 2603 -50ZM2674 -645C2636 -645 2606 -676 2606 -713C2606 -750 2636 -781 2674 -781C2711 -781 2741 -750 2741 -713C2741 -676 2711 -645 2674 -645ZM2547 -645C2509 -645 2479 -676 2479 -713C2479 -750 2509 -781 2547 -781C2584 -781 2614 -750 2614 -713C2614 -676 2584 -645 2547 -645ZM3093 -631 3103 -601C3063 -601 2960 -601 2915 -601L2905 -631C2945 -631 3048 -631 3093 -631ZM3174 -545C3146 -545 3123 -517 3123 -407V-284L2926 -343C2926 -353 2926 -334 2926 -353C2931 -485 3036 -595 3174 -595C3338 -595 3471 -462 3471 -298C3471 -133 3338 0 3174 0H2913L2926 -50H3174C3229 -50 3274 -160 3274 -298C3274 -435 3229 -545 3174 -545ZM3744 0 3546 -53V-878L3744 -825V-50H3794V0ZM4189 -718 4199 -688C4159 -688 4056 -688 4011 -688L4001 -718C4041 -718 4144 -718 4189 -718ZM4140 -50V-179C4140 -283 4120 -369 4094 -377L4040 -363V-243C4041 -136 4063 -50 4090 -50ZM4586 -246C4586 -94 4596 -50 4636 -50V0C4580 0 4529 -18 4488 -49C4446 -18 4394 1 4338 1V99L4140 46V0H3792V-50H3941C3881 -95 3842 -167 3842 -248V-361L4090 -427C4227 -427 4338 -316 4338 -179V-49C4366 -49 4388 -138 4388 -248C4388 -436 4302 -589 4195 -595L4140 -580V-489L3941 -436V-578L4189 -645C4409 -645 4586 -467 4586 -247ZM4912 -652 4922 -622C4882 -622 4779 -622 4734 -622L4724 -652C4764 -652 4867 -652 4912 -652ZM5281 0C5198 0 5148 0 5082 -50C5041 -19 4989 0 4933 0C4877 0 4826 -19 4784 -50C4743 -19 4691 0 4636 0V-50C4663 -50 4685 -78 4685 -188V-443L4884 -390V-187C4884 -78 4906 -50 4933 -50C4961 -50 4983 -78 4983 -188V-493L5181 -440L5182 -188C5182 -78 5204 -50 5232 -50H5281V-543L5479 -489V-53ZM5146 -596C5117 -596 5092 -614 5082 -640C5073 -614 5048 -596 5019 -596C4982 -596 4951 -626 4951 -663C4951 -701 4982 -731 5019 -731C5048 -731 5073 -713 5082 -687C5092 -713 5117 -731 5146 -731C5183 -731 5213 -701 5213 -663C5213 -626 5183 -596 5146 -596ZM5082 -728C5045 -728 5015 -758 5015 -795C5015 -833 5045 -863 5082 -863C5120 -863 5150 -833 5150 -795C5150 -758 5120 -728 5082 -728Z";

async function drawBrand(ctx: Ctx, z: Layout["brand"], stacked = false) {
  const logo = await loadCorsImage(`${import.meta.env.BASE_URL}${stacked ? "certificate-platform-mark.png" : "logo-256.png"}`).catch(() => null);
  const text = "LingoTrace";
  if (stacked) {
    if (logo) {
      ctx.imageSmoothingQuality = "high";
      drawImageFit(ctx, logo, z.cx, z.cy - 8, 27, 27);
    }
    drawText(ctx, text, { x: z.cx, y: z.cy + 16, size: 12, family: "en", weight: 700, color: MUTED });
    return;
  }
  ctx.font = `700 12px ${EN}`;
  ctx.direction = "ltr";
  const tw = ctx.measureText(text).width;
  const icon = logo ? 20 : 0;
  const total = icon + (logo ? 6 : 0) + tw;
  let x = z.cx - total / 2;
  if (logo) {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(logo, x, z.cy - icon / 2, icon, icon);
    x += icon + 6;
  }
  drawText(ctx, text, { x, y: z.cy + 4, size: 12, family: "en", weight: 700, color: MUTED, align: "left" });
}

/* ───────────────────────────── the certificate ───────────────────────────── */

/** Draws one certificate on a fresh canvas (`scale` 1 = 1123 px wide, handy for previews; print uses 3.125). */
export async function renderTemplateCanvas(data: TemplateRenderData, scale = PRINT_SCALE): Promise<HTMLCanvasElement> {
  const { info } = data;
  const L = LAYOUTS[info.orientation];
  const landscapeV3 = info.orientation === "landscape" && info.layoutVersion === 3;
  const landscapeV2OrLater = landscapeV3 || (info.orientation === "landscape" && info.layoutVersion === 2);
  const cairo = landscapeV2OrLater && info.labelLang === "ar";
  const logoSlot = landscapeV2OrLater ? LANDSCAPE_V2_LOGO : L.logo;
  const lang = LABELS[info.labelLang];
  const name = data.studentName.replace(/\s+/g, " ").trim();
  const reason = data.reason.replace(/\s+/g, " ").trim();
  const [art] = await Promise.all([
    loadCorsImage(info.templateURL),
    loadFonts(`${lang.title} ${name} ${reason} ${info.teacherName} ${info.principalName} ${data.badges.map((b) => b.name).join(" ")} 0123456789`, cairo),
  ]);

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(L.w * scale);
  canvas.height = Math.round(L.h * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't draw the certificate (canvas unavailable).");
  if (cairo) cairoContexts.add(ctx);
  ctx.scale(canvas.width / L.w, canvas.height / L.h);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, L.w, L.h);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(art, 0, 0, L.w, L.h); // stretched to A4; the settings card warns when the proportions are off

  const color = info.textColor || DEFAULT_TEXT_COLOR;

  // School logo (uploaded in the school/teacher settings) — drawn inside the artwork's empty top-right circle; nothing when absent.
  if (data.logoUrl) {
    const logo = await loadLogoImage(data.logoUrl);
    if (logo?.naturalWidth) drawImageFit(ctx, logo, logoSlot.cx, logoSlot.cy, logoSlot.maxW, logoSlot.maxH);
  }

  // Only v2 landscape templates use the new headlines; retain the arc for existing art and portrait.
  if (cairo) {
    const bounds = WINGX_TITLE_BOUNDS;
    const scale = Math.min(335 / bounds.w, 70 / bounds.h);
    ctx.save();
    ctx.translate(L.name.cx - bounds.w * scale / 2, L.title.base + 105 - bounds.h * scale);
    ctx.scale(scale, scale);
    ctx.translate(-bounds.x, -bounds.y);
    ctx.fillStyle = color;
    ctx.fill(new Path2D(WINGX_TITLE_PATH));
    ctx.restore();
  } else if (landscapeV2OrLater) {
    // Keep the 50px font size while fitting the title left of the entire logo slot.
    const maxWidth = 2 * (logoSlot.cx - logoSlot.maxW / 2 - L.name.cx - 14);
    ctx.save();
    ctx.direction = "ltr";
    ctx.font = `700 50px ${EN}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = color;
    const width = ctx.measureText(lang.title).width;
    ctx.translate(L.name.cx, L.title.base + 87);
    ctx.scale(Math.min(1, maxWidth / width), 1);
    ctx.fillText(lang.title, 0, 0);
    ctx.restore();
  } else {
    await drawArcTitle(ctx, lang.title, color, L.title);
  }

  // Student name
  drawText(ctx, name, { x: L.name.cx, y: L.name.base, size: L.name.size, minSize: 22, weight: 700, color, maxW: L.name.maxW });

  // Reason (up to three lines)
  if (reason) {
    const fam = isRtl(reason) ? arabicFont(ctx) : EN;
    let size = L.reason.size;
    let lines: string[] = [];
    for (; size >= 14; size -= 1) {
      lines = wrap(ctx, reason, L.reason.maxW, `500 ${size}px ${fam}`);
      if (lines.length <= L.reason.maxLines) break;
    }
    lines = lines.slice(0, L.reason.maxLines);
    lines.forEach((line, i) =>
      drawText(ctx, line, { x: L.reason.cx, y: L.reason.base + i * (size * (L.reason.pitch / L.reason.size)), size, weight: 500, color, maxW: L.reason.maxW, minSize: 12 })
    );
  }

  drawChips(ctx, statItems(data), L.chips);
  drawBadges(ctx, data.badges, info.labelLang, color, L.badges);

  // Signatures and stamp — a switched-off item is not drawn at all.
  const signatures = landscapeV3 ? LANDSCAPE_V3_SIGNATURES : L;
  if (info.showTeacherSignature) await drawSignature(ctx, signatures.teacher.cx, signatures.teacher.line, info.teacherSignatureURL, info.teacherName, lang.teacher, color);
  if (info.showPrincipalSignature) await drawSignature(ctx, signatures.principal.cx, signatures.principal.line, info.principalSignatureURL, info.principalName, lang.principal, color);
  if (info.showStamp) {
    const stamp = await loadLogoImage(info.stampURL);
    if (stamp?.naturalWidth) drawImageFit(ctx, stamp, L.stamp.cx, L.stamp.cy, L.stamp.size, L.stamp.size);
  }

  drawText(ctx, dateText(data.issuedAt), { x: L.date.cx, y: L.date.y, size: 14, family: cairoContexts.has(ctx) ? "ar" : "en", weight: 500, color });
  await drawBrand(ctx, L.brand, landscapeV3);
  return canvas;
}

export async function buildTemplateCertificatePdf(data: TemplateRenderData): Promise<Uint8Array> {
  const canvas = await renderTemplateCanvas(data);
  const blob: Blob = await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The certificate image could not be created."))), "image/jpeg", 0.93)
  );
  const L = LAYOUTS[data.info.orientation];
  return jpegToPdf({
    jpeg: new Uint8Array(await blob.arrayBuffer()),
    widthPx: canvas.width,
    heightPx: canvas.height,
    widthPt: L.pt.w,
    heightPt: L.pt.h,
    title: data.studentName.trim() || "Certificate",
  });
}

/* ───────────────────────────── the guide the school designs against ───────────────────────────── */

/**
 * A picture of the standard: the A4 page with every zone LingoTrace fills in, labelled in Arabic and English. The
 * school's designer lays their artwork around these boxes (keeping them free), then exports the page as PNG / JPG / PDF.
 */
export async function renderGuideCanvas(orientation: Orientation, scale = 2.5): Promise<HTMLCanvasElement> {
  const L = LAYOUTS[orientation];
  await loadFonts("دليل قالب الشهادة اسم الطالب سبب منح الشهادة النقاط الترتيب الأوسمة التوقيع الختم التاريخ");
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(L.w * scale);
  canvas.height = Math.round(L.h * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't draw the guide (canvas unavailable).");
  ctx.scale(canvas.width / L.w, canvas.height / L.h);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, L.w, L.h);

  // A4 outline + a ~6 mm margin that desktop printers can't print into
  const m = 24;
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = "#9aa3b2";
  ctx.lineWidth = 1;
  ctx.strokeRect(m, m, L.w - 2 * m, L.h - 2 * m);

  const box = (cx: number, top: number, w: number, h: number, en: string, ar: string, hue: string) => {
    ctx.setLineDash([5, 4]);
    ctx.fillStyle = `${hue}22`;
    ctx.strokeStyle = hue;
    ctx.lineWidth = 1.4;
    roundedRect(ctx, cx - w / 2, top, w, h, 6);
    ctx.fill();
    ctx.stroke();
    const fits = w >= 150;
    const y = top + h / 2 + 5;
    if (fits) {
      drawText(ctx, en, { x: cx - 8, y, size: 13, family: "en", color: hue, align: "right", weight: 500 });
      drawText(ctx, ar, { x: cx + 8, y, size: 15, family: "ar", color: hue, align: "left", weight: 700 });
    } else if (en || ar) {
      // narrow zone (the school logo): the two labels stack inside the box
      drawText(ctx, en, { x: cx, y: top + h / 2 - 3, size: 11, family: "en", color: hue, weight: 500, maxW: w - 12 });
      drawText(ctx, ar, { x: cx, y: top + h / 2 + 15, size: 13, family: "ar", color: hue, weight: 700, maxW: w - 12 });
    }
  };
  const z = L;
  const landscape = orientation === "landscape";
  const titleGuide = landscape ? { cx: z.name.cx, top: 133, width: 642, height: 82 }
    : { cx: z.title.cx, top: z.title.base - 28, width: z.title.maxW, height: 40 };
  box(titleGuide.cx, titleGuide.top, titleGuide.width, titleGuide.height, "Certificate title", "عنوان الشهادة", "#0E7490");
  box(z.name.cx, z.name.base - 50, z.name.maxW, 66, "Student name", "اسم الطالب", "#0D3F7B");
  box(z.reason.cx, z.reason.base - 24, z.reason.maxW, z.reason.pitch * 2 + 34, "Reason for the certificate (up to 3 lines)", "سبب منح الشهادة (حتى ٣ أسطر)", "#2F7D6B");
  box(z.chips.cx, z.chips.cy - z.chips.h / 2 - 4, z.chips.maxW, z.chips.h + 8, "Points · Class rank", "النقاط · الترتيب", "#B8860B");
  box(z.badges.cx, z.badges.cy - 16, z.badges.maxW, 32, "Badges", "الأوسمة", "#8A4FB3");
  const guideLogo = landscape ? LANDSCAPE_V2_LOGO : z.logo;
  box(guideLogo.cx, guideLogo.cy - guideLogo.maxH / 2, guideLogo.maxW, guideLogo.maxH, "School logo", "شعار المدرسة", "#0F766E");
  const guideSignatures = landscape ? LANDSCAPE_V3_SIGNATURES : z;
  for (const [slot, en, ar] of [
    [guideSignatures.teacher, "Subject teacher signature", "توقيع معلم المادة"],
    [guideSignatures.principal, "Principal signature", "توقيع مدير المدرسة"],
  ] as const) {
    box(slot.cx, slot.line - 68, 236, 128, "", "", "#C2410C");
    // two-language label, stacked inside the box
    drawText(ctx, en, { x: slot.cx, y: slot.line - 30, size: 12, family: "en", color: "#C2410C", weight: 500 });
    drawText(ctx, ar, { x: slot.cx, y: slot.line - 12, size: 14, family: "ar", color: "#C2410C", weight: 700 });
  }
  box(z.stamp.cx, z.stamp.cy - z.stamp.size / 2, z.stamp.size, z.stamp.size, "", "", "#B91C1C");
  drawText(ctx, "School stamp", { x: z.stamp.cx, y: z.stamp.cy - 4, size: 12, family: "en", color: "#B91C1C", weight: 500 });
  drawText(ctx, "ختم المدرسة", { x: z.stamp.cx, y: z.stamp.cy + 14, size: 14, family: "ar", color: "#B91C1C", weight: 700 });
  box(z.date.cx, z.date.y - 18, 120, 26, "", "", "#475569");
  drawText(ctx, "Date · التاريخ", { x: z.date.cx, y: z.date.y, size: 12, family: "en", color: "#475569", weight: 500 });
  box(z.brand.cx, z.brand.cy - (landscape ? 18 : 14), 140, landscape ? 40 : 28, "", "", "#475569");
  drawText(ctx, landscape ? "LingoTrace logo & name" : "LingoTrace logo", { x: z.brand.cx, y: z.brand.cy + 4, size: 12, family: "en", color: "#475569", weight: 500 });

  // Landscape guide instructions fit above the new, lower title zone.
  ctx.setLineDash([]);
  const top = landscape ? 32 : 120;
  drawText(ctx, "دليل قالب الشهادة القياسي", { x: L.w / 2, y: top, size: landscape ? 22 : 30, family: "ar", color: NAVY, weight: 700 });
  drawText(ctx, `LingoTrace standard certificate template · A4 ${orientation}`, { x: L.w / 2, y: top + (landscape ? 16 : 38), size: landscape ? 11.5 : 15, family: "en", color: MUTED, italic: true });
  const notes = [
    ["Design your own artwork on this A4 page and keep the coloured boxes free of text and busy graphics.", "صمّم القالب بحرّية على صفحة A4 هذه، واترك المربعات الملوّنة خالية من النصوص والرسومات المزدحمة."],
    landscape
      ? ["Leave the logo box empty. LingoTrace adds the saved school logo automatically.", "اترك مساحة الشعار فارغة؛ تضيف المنصة شعار المدرسة المحفوظ تلقائيًا."]
      : ["Put your school name, logo and any \"awarded to\" wording around the title and Student name boxes.", "ضع اسم المدرسة والشعار وعبارة «تُمنح إلى» حول مربعي العنوان واسم الطالب."],
    ["Export as PNG, JPG or PDF (first page), then remove this guide layer before uploading.", "صدّر الملف PNG أو JPG أو PDF (الصفحة الأولى)، واحذف طبقة هذا الدليل قبل الرفع."],
  ];
  notes.forEach(([en, ar], i) => {
    const y = landscape ? 60 + i * 15 : top + 62 + i * 40;
    const side = landscape ? 245 : 0;
    const maxW = landscape ? 470 : L.w - 160;
    drawText(ctx, ar, { x: L.w / 2 + side, y, size: 14, family: "ar", color: INK_SOFT, maxW });
    drawText(ctx, en, { x: L.w / 2 - side, y: y + (landscape ? 0 : 18), size: 11.5, family: "en", color: MUTED, maxW });
  });
  return canvas;
}

const INK_SOFT = "#334155";
