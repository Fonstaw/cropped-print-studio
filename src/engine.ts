/**
 * Cropped. print engine
 * All compositing happens in linear light. Fabric lighting, fold wrap, weave,
 * placket and button handling are derived from the supplied base photo + masks.
 */

export type SideId = 'front' | 'back';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface PrintAsset {
  id: string;
  name: string;
  image: HTMLImageElement;
  /** Working pixel size (capped for memory; same aspect ratio as the file). */
  width: number;
  height: number;
  hasTransparency: boolean;
  /** Visible artwork bounds as fractions of the full image (0..1). */
  contentX: number;
  contentY: number;
  contentW: number;
  contentH: number;
}

export interface PrintTransform {
  /** Print center as a fraction of base width / height. */
  cx: number;
  cy: number;
  /** Print width as a fraction of base width. */
  widthFrac: number;
  /** Clockwise rotation in radians. */
  rotation: number;
}

export interface BaseSource {
  id: SideId;
  label: string;
  width: number;
  height: number;
  photo: HTMLImageElement;
  foreground: HTMLImageElement;
  buttons: HTMLImageElement | null;
  placket: HTMLImageElement | null;
}

export interface PreparedBase {
  source: BaseSource;
  width: number;
  height: number;
  /** Base photo, RGBA bytes at working size. */
  src: Uint8ClampedArray;
  /** Masks 0..1. */
  fg: Float32Array;
  btn: Float32Array;
  placket: Float32Array;
  /** Linear-light shading multiplier after highlight roll-off. */
  tone: Float32Array;
  /** Additive white sheen (specular lift for shadows in dark colours). */
  sheen: Float32Array;
  /** Relative high-pass detail: weave, stitching, seams. */
  detail: Float32Array;
  /** Fabric fold displacement field, in working pixels. */
  foldX: Float32Array;
  foldY: Float32Array;
}

export interface RenderOptions {
  color: Rgb;
  print: { asset: PrintAsset; transform: PrintTransform } | null;
  acrossPlacket: boolean;
  /** 0..1. 1 = full fold wrap. */
  foldWrap: number;
}

/* ------------------------------------------------------------------ */
/* Colour helpers                                                      */
/* ------------------------------------------------------------------ */

export const LIN_LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LIN_LUT[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

const OUT_LUT_SIZE = 8192;
const SRGB_BYTE = new Uint8Array(OUT_LUT_SIZE + 1);
for (let i = 0; i <= OUT_LUT_SIZE; i++) {
  const v = i / OUT_LUT_SIZE;
  const e = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  SRGB_BYTE[i] = Math.round(Math.min(1, Math.max(0, e)) * 255);
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export function hexToRgb(hex: string): Rgb | null {
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

export function rgbToHex(rgb: Rgb): string {
  const c = (v: number) => Math.min(255, Math.max(0, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(rgb.r)}${c(rgb.g)}${c(rgb.b)}`.toUpperCase();
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/* ------------------------------------------------------------------ */
/* Blur helpers                                                        */
/* ------------------------------------------------------------------ */

function boxesForGauss(sigma: number, n: number): number[] {
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const mIdeal = (12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4);
  const m = Math.round(mIdeal);
  const sizes: number[] = [];
  for (let i = 0; i < n; i++) sizes.push(i < m ? wl : wu);
  return sizes;
}

function boxBlurH(src: Float32Array, dst: Float32Array, w: number, h: number, r: number): void {
  const win = 2 * r + 1;
  const inv = 1 / win;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += src[row + clamp(k, 0, w - 1)];
    dst[row] = acc * inv;
    for (let x = 1; x < w; x++) {
      acc += src[row + Math.min(w - 1, x + r)] - src[row + Math.max(0, x - r - 1)];
      dst[row + x] = acc * inv;
    }
  }
}

function boxBlurV(src: Float32Array, dst: Float32Array, w: number, h: number, r: number): void {
  const win = 2 * r + 1;
  const inv = 1 / win;
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += src[clamp(k, 0, h - 1) * w + x];
    dst[x] = acc * inv;
    for (let y = 1; y < h; y++) {
      acc += src[Math.min(h - 1, y + r) * w + x] - src[Math.max(0, y - r - 1) * w + x];
      dst[y * w + x] = acc * inv;
    }
  }
}

function gaussBlur(input: Float32Array, w: number, h: number, sigma: number): Float32Array {
  if (sigma < 0.35) return input.slice();
  const boxes = boxesForGauss(sigma, 3);
  let a = input.slice();
  const b = new Float32Array(input.length);
  for (const size of boxes) {
    const r = Math.max(0, (size - 1) / 2);
    if (r === 0) continue;
    boxBlurH(a, b, w, h, r);
    boxBlurV(b, a, w, h, r);
  }
  return a;
}

/* ------------------------------------------------------------------ */
/* Image loading                                                       */
/* ------------------------------------------------------------------ */

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load image: ${url}`));
    img.src = url;
  });
}

export async function loadBaseSource(def: {
  id: SideId;
  label: string;
  photo: string;
  foreground: string;
  buttons?: string | null;
  placket?: string | null;
}): Promise<BaseSource> {
  const [photo, foreground, buttons, placket] = await Promise.all([
    loadImage(def.photo),
    loadImage(def.foreground),
    def.buttons ? loadImage(def.buttons) : Promise.resolve(null),
    def.placket ? loadImage(def.placket) : Promise.resolve(null),
  ]);
  return {
    id: def.id,
    label: def.label,
    width: photo.naturalWidth,
    height: photo.naturalHeight,
    photo,
    foreground,
    buttons,
    placket,
  };
}

/* ------------------------------------------------------------------ */
/* Base preparation                                                    */
/* ------------------------------------------------------------------ */

function readChannel(img: HTMLImageElement, w: number, h: number, channel: 'rgb' | 'alpha'): Uint8ClampedArray {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  if (channel === 'alpha') ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h).data;
}

export function prepareBase(source: BaseSource, width: number, height: number): PreparedBase {
  const w = Math.max(2, Math.round(width));
  const h = Math.max(2, Math.round(height));
  const n = w * h;
  const scale = w / source.width;

  const src = readChannel(source.photo, w, h, 'rgb');
  const fgData = readChannel(source.foreground, w, h, 'alpha');
  const btnData = source.buttons ? readChannel(source.buttons, w, h, 'alpha') : null;
  const plkData = source.placket ? readChannel(source.placket, w, h, 'alpha') : null;

  const fg = new Float32Array(n);
  const btn = new Float32Array(n);
  const placket = new Float32Array(n);
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    fg[i] = fgData[i * 4 + 3] / 255;
    btn[i] = btnData ? btnData[i * 4 + 3] / 255 : 0;
    placket[i] = plkData ? plkData[i * 4 + 3] / 255 : 0;
    const o = i * 4;
    lum[i] = LIN_LUT[src[o]] * 0.2126 + LIN_LUT[src[o + 1]] * 0.7152 + LIN_LUT[src[o + 2]] * 0.0722;
  }

  // Soft lighting field: the real folds and studio shadows of the photo.
  const soft = gaussBlur(lum, w, h, 5.6 * scale);
  // Very fine pass: weave, thread, stitches, placket seams.
  const fine = gaussBlur(lum, w, h, Math.max(0.8, 1.05 * scale));

  // Reference (lit mid-tone) luminance from fabric pixels only.
  const samples: number[] = [];
  const stride = Math.max(1, Math.floor(n / 70000));
  for (let i = 0; i < n; i += stride) {
    if (fg[i] > 0.55 && btn[i] < 0.4 && soft[i] > 0.002) samples.push(soft[i]);
  }
  samples.sort((a, b) => a - b);
  const refY = Math.max(0.004, samples.length ? samples[Math.floor(samples.length * 0.55)] : 0.25);

  const ratio = new Float32Array(n);
  const tone = new Float32Array(n);
  const sheen = new Float32Array(n);
  const detail = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const s = clamp(soft[i] / refY, 0.04, 2.4);
    ratio[i] = s;
    // Shadow naturally falls; highlights roll off so light ink and pale fabric keep colour.
    tone[i] = s > 1 ? 1 + (s - 1) * 0.62 : s;
    const det = clamp((lum[i] - fine[i]) / refY, -0.06, 0.06);
    detail[i] = det;
    // Ridges catch light. This is what keeps black and navy from going flat.
    sheen[i] = Math.max(0, s - 1.06) * 0.45;
  }

  // Fold displacement: push ink along the gradient of the soft lighting field.
  const foldX = new Float32Array(n);
  const foldY = new Float32Array(n);
  const foldGain = 460 * scale;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (fg[i] < 0.4) continue;
      let gx = 0;
      let gy = 0;
      if (fg[i - 1] > 0.35 && fg[i + 1] > 0.35) gx = (ratio[i + 1] - ratio[i - 1]) * 0.5;
      if (fg[i - w] > 0.35 && fg[i + w] > 0.35) gy = (ratio[i + w] - ratio[i - w]) * 0.5;
      foldX[i] = clamp(gx, -0.012, 0.012) * foldGain;
      foldY[i] = clamp(gy, -0.012, 0.012) * foldGain;
    }
  }

  return { source, width: w, height: h, src, fg, btn, placket, tone, sheen, detail, foldX, foldY };
}

/* ------------------------------------------------------------------ */
/* Print loading                                                       */
/* ------------------------------------------------------------------ */

export const PRINT_MAX_SIDE = 3000;

export async function createPrintAsset(file: File): Promise<PrintAsset> {
  if (file.size > 30 * 1024 * 1024) {
    throw new Error('That file is larger than 30 MB. Use a smaller PNG.');
  }
  const isPng = file.type === 'image/png' || /\.png$/i.test(file.name);
  if (!isPng) {
    throw new Error('Please upload a transparent PNG file.');
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('That PNG could not be opened. Try exporting it again.'));
      img.src = url;
    });
    const nw = image.naturalWidth;
    const nh = image.naturalHeight;
    if (!nw || !nh) throw new Error('That PNG has no image data.');
    const scale = Math.min(1, PRINT_MAX_SIDE / Math.max(nw, nh));
    const w = Math.max(1, Math.round(nw * scale));
    const h = Math.max(1, Math.round(nh * scale));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    let minA = 255;
    let maxA = 0;
    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;
    for (let i = 3; i < data.length; i += 4) {
      const a = data[i];
      if (a < minA) minA = a;
      if (a > maxA) maxA = a;
      if (a > 8) {
        const p = (i - 3) >> 2;
        const x = p % w;
        const y = (p / w) | 0;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxA < 8 || maxX < minX) throw new Error('That PNG is empty (fully transparent).');
    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: file.name.replace(/\.png$/i, '') || 'Artwork',
      image,
      width: w,
      height: h,
      hasTransparency: minA < 248,
      contentX: minX / w,
      contentY: minY / h,
      contentW: (maxX - minX + 1) / w,
      contentH: (maxY - minY + 1) / h,
    };
  } catch (err) {
    if (err instanceof Error) throw err;
    throw new Error('That PNG could not be read.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

interface PrintPixels {
  w: number;
  h: number;
  data: Uint8ClampedArray;
}

const printCache = new WeakMap<PrintAsset, PrintPixels>();

function getPrintPixels(asset: PrintAsset): PrintPixels {
  let p = printCache.get(asset);
  if (p) return p;
  const c = document.createElement('canvas');
  c.width = asset.width;
  c.height = asset.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.clearRect(0, 0, asset.width, asset.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(asset.image, 0, 0, asset.width, asset.height);
  const data = ctx.getImageData(0, 0, asset.width, asset.height).data;
  p = { w: asset.width, h: asset.height, data };
  printCache.set(asset, p);
  return p;
}

/* ------------------------------------------------------------------ */
/* Renderer                                                            */
/* ------------------------------------------------------------------ */

export function renderPrepared(prep: PreparedBase, opts: RenderOptions): Uint8ClampedArray<ArrayBuffer> {
  const { width: w, height: h, src, fg, btn, placket, tone, sheen, detail, foldX, foldY } = prep;
  const n = w * h;
  const out = new Uint8ClampedArray(new ArrayBuffer(n * 4));

  // Recolour constants
  const tr = LIN_LUT[opts.color.r];
  const tg = LIN_LUT[opts.color.g];
  const tb = LIN_LUT[opts.color.b];
  const yt = 0.2126 * tr + 0.7152 * tg + 0.0722 * tb;
  const fabSheenGain = 0.72 * (1 - smoothstep(0.035, 0.36, yt));
  const fabDetailGain = 0.06 + 0.06 * fabSheenGain;

  // Print setup
  const print = opts.print;
  let pd: PrintPixels | null = null;
  let aw = 0;
  let ah = 0;
  let cx = 0;
  let cy = 0;
  let pw = 0;
  let ph = 0;
  let invPw = 0;
  let invPh = 0;
  let cosR = 1;
  let sinR = 0;
  const wrap = clamp(opts.foldWrap, 0, 1);
  let minX = 0;
  let maxX = -1;
  let minY = 0;
  let maxY = -1;

  if (print) {
    pd = getPrintPixels(print.asset);
    aw = print.asset.width;
    ah = print.asset.height;
    const t = print.transform;
    cx = t.cx * w;
    cy = t.cy * h;
    pw = Math.max(2, t.widthFrac * w);
    ph = pw * (ah / aw);
    invPw = 1 / pw;
    invPh = 1 / ph;
    cosR = Math.cos(t.rotation);
    sinR = Math.sin(t.rotation);

    // Bounding box of the rotated print, padded for fold displacement.
    const hw = pw * 0.5;
    const hh = ph * 0.5;
    const cornersX = [hw, hw, -hw, -hw];
    const cornersY = [-hh, hh, hh, -hh];
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (let k = 0; k < 4; k++) {
      const dx = cornersX[k] * cosR - cornersY[k] * sinR + cx;
      const dy = cornersX[k] * sinR + cornersY[k] * cosR + cy;
      x0 = Math.min(x0, dx);
      x1 = Math.max(x1, dx);
      y0 = Math.min(y0, dy);
      y1 = Math.max(y1, dy);
    }
    const pad = 14;
    minX = Math.max(0, Math.floor(x0 - pad));
    maxX = Math.min(w - 1, Math.ceil(x1 + pad));
    minY = Math.max(0, Math.floor(y0 - pad));
    maxY = Math.min(h - 1, Math.ceil(y1 + pad));
  }

  const across = opts.acrossPlacket;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    const inY = pd !== null && y >= minY && y <= maxY;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      const o = i * 4;
      const f = fg[i];

      // Pure background: untouched photo pixel, no maths.
      if (f < 0.003) {
        out[o] = src[o];
        out[o + 1] = src[o + 1];
        out[o + 2] = src[o + 2];
        out[o + 3] = 255;
        continue;
      }

      const tn = tone[i];
      const sh = sheen[i];
      const det = detail[i];

      // 1) Recoloured fabric. Fine weave modulates the colour gently; sheen is only added on ridges.
      const tex = 1 + det * 0.38;
      let rr = tr * tn * tex + sh * fabSheenGain + det * fabDetailGain;
      let rg = tg * tn * tex + sh * fabSheenGain + det * fabDetailGain;
      let rb = tb * tn * tex + sh * fabSheenGain + det * fabDetailGain;

      const b = btn[i];
      const fabAlpha = f * (1 - b);
      if (fabAlpha < 0.998) {
        const oR = LIN_LUT[src[o]];
        const oG = LIN_LUT[src[o + 1]];
        const oB = LIN_LUT[src[o + 2]];
        rr = oR + (rr - oR) * fabAlpha;
        rg = oG + (rg - oG) * fabAlpha;
        rb = oB + (rb - oB) * fabAlpha;
      }

      // 2) Printed ink, clipped to the shirt (and optionally kept off the placket)
      if (inY && pd && x >= minX && x <= maxX) {
        const clip = across ? f : f * (1 - placket[i]);
        if (clip > 0.003) {
          const dx = x + 0.5 - cx;
          const dy = y + 0.5 - cy;
          let px: number;
          let py: number;
          if (wrap > 0) {
            const fx = foldX[i] * wrap;
            const fy = foldY[i] * wrap;
            const ddx = dx - fx;
            const ddy = dy - fy;
            px = ((cosR * ddx + sinR * ddy) * invPw + 0.5) * aw;
            py = ((-sinR * ddx + cosR * ddy) * invPh + 0.5) * ah;
          } else {
            px = ((cosR * dx + sinR * dy) * invPw + 0.5) * aw;
            py = ((-sinR * dx + cosR * dy) * invPh + 0.5) * ah;
          }

          if (px > -1 && py > -1 && px < aw && py < ah) {
            const x0 = Math.floor(px);
            const y0 = Math.floor(py);
            const fx = px - x0;
            const fy = py - y0;
            const w00 = (1 - fx) * (1 - fy);
            const w10 = fx * (1 - fy);
            const w01 = (1 - fx) * fy;
            const w11 = fx * fy;
            const data = pd.data;
            let rAcc = 0;
            let gAcc = 0;
            let bAcc = 0;
            let aAcc = 0;

            const validX0 = x0 >= 0 && x0 < aw;
            const validX1 = x0 + 1 >= 0 && x0 + 1 < aw;
            if (validX0 && y0 >= 0 && y0 < ah) {
              const j = (y0 * aw + x0) * 4;
              const a = data[j + 3];
              if (a !== 0) {
                const awt = (a / 255) * w00;
                rAcc += data[j] * awt;
                gAcc += data[j + 1] * awt;
                bAcc += data[j + 2] * awt;
                aAcc += awt;
              }
            }
            if (validX1 && y0 >= 0 && y0 < ah) {
              const j = (y0 * aw + x0 + 1) * 4;
              const a = data[j + 3];
              if (a !== 0) {
                const awt = (a / 255) * w10;
                rAcc += data[j] * awt;
                gAcc += data[j + 1] * awt;
                bAcc += data[j + 2] * awt;
                aAcc += awt;
              }
            }
            if (validX0 && y0 + 1 >= 0 && y0 + 1 < ah) {
              const j = ((y0 + 1) * aw + x0) * 4;
              const a = data[j + 3];
              if (a !== 0) {
                const awt = (a / 255) * w01;
                rAcc += data[j] * awt;
                gAcc += data[j + 1] * awt;
                bAcc += data[j + 2] * awt;
                aAcc += awt;
              }
            }
            if (validX1 && y0 + 1 >= 0 && y0 + 1 < ah) {
              const j = ((y0 + 1) * aw + x0 + 1) * 4;
              const a = data[j + 3];
              if (a !== 0) {
                const awt = (a / 255) * w11;
                rAcc += data[j] * awt;
                gAcc += data[j + 1] * awt;
                bAcc += data[j + 2] * awt;
                aAcc += awt;
              }
            }

            const cov = aAcc * clip;
            if (cov > 0.002) {
              const invA = 1 / aAcc;
              const pr = LIN_LUT[Math.min(255, (rAcc * invA + 0.5) | 0)];
              const pg = LIN_LUT[Math.min(255, (gAcc * invA + 0.5) | 0)];
              const pb = LIN_LUT[Math.min(255, (bAcc * invA + 0.5) | 0)];
              const pY = 0.2126 * pr + 0.7152 * pg + 0.0722 * pb;
              const pSheenGain = 0.72 * (1 - smoothstep(0.035, 0.36, pY));
              const pDetailGain = 0.07 + 0.08 * pSheenGain;
              const itex = 1 + det * 0.6;
              const ir = pr * tn * itex + sh * pSheenGain + det * pDetailGain;
              const ig = pg * tn * itex + sh * pSheenGain + det * pDetailGain;
              const ib = pb * tn * itex + sh * pSheenGain + det * pDetailGain;
              rr += (ir - rr) * cov;
              rg += (ig - rg) * cov;
              rb += (ib - rb) * cov;
            }
          }
        }
      }

      // 3) Buttons always sit back on top, with their real depth and shadow.
      if (b > 0.002) {
        const oR = LIN_LUT[src[o]];
        const oG = LIN_LUT[src[o + 1]];
        const oB = LIN_LUT[src[o + 2]];
        rr += (oR - rr) * b;
        rg += (oG - rg) * b;
        rb += (oB - rb) * b;
      }

      out[o] = SRGB_BYTE[(rr <= 0 ? 0 : rr >= 1 ? OUT_LUT_SIZE : (rr * OUT_LUT_SIZE) | 0)];
      out[o + 1] = SRGB_BYTE[(rg <= 0 ? 0 : rg >= 1 ? OUT_LUT_SIZE : (rg * OUT_LUT_SIZE) | 0)];
      out[o + 2] = SRGB_BYTE[(rb <= 0 ? 0 : rb >= 1 ? OUT_LUT_SIZE : (rb * OUT_LUT_SIZE) | 0)];
      out[o + 3] = 255;
    }
  }

  return out;
}

/** Draw a full-resolution render into an existing 2D canvas context. */
export function renderToContext(ctx: CanvasRenderingContext2D, prep: PreparedBase, opts: RenderOptions): void {
  const bytes = renderPrepared(prep, opts);
  const img = new ImageData(bytes, prep.width, prep.height);
  ctx.putImageData(img, 0, 0);
}

export function defaultTransformFor(asset: PrintAsset, baseW: number, baseH: number, side: SideId): PrintTransform {
  // Fit the visible artwork (not the transparent padding) to a chest-sized print.
  const targetContentW = 0.47;
  const targetContentH = 0.38;
  const aspect = asset.height / asset.width;
  const hPerW = aspect * (baseW / baseH);
  const widthForHeight = targetContentH / Math.max(0.01, asset.contentH * hPerW);
  const widthForWidth = targetContentW / Math.max(0.01, asset.contentW);
  const widthFrac = clamp(Math.min(widthForWidth, widthForHeight), 0.04, 3);
  const heightFrac = widthFrac * hPerW;
  const contentCx = asset.contentX + asset.contentW * 0.5;
  const contentCy = asset.contentY + asset.contentH * 0.5;
  const desiredCy = side === 'front' ? 0.535 : 0.525;
  return {
    cx: clamp(0.5 - (contentCx - 0.5) * widthFrac, -0.1, 1.1),
    cy: clamp(desiredCy - (contentCy - 0.5) * heightFrac, -0.1, 1.1),
    widthFrac,
    rotation: 0,
  };
}

export function printHeightFrac(asset: PrintAsset, widthFrac: number, baseW: number, baseH: number): number {
  return widthFrac * (asset.height / asset.width) * (baseW / baseH);
}
