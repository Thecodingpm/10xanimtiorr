import { useRef, useCallback, useEffect } from 'react';
import handImage from '../assets/hand1.png';

/**
 * useHandOverlay
 *
 * Renders a hand/pen PNG on a separate <canvas> that sits directly on top
 * of the Fabric canvas. The hand tip is pinned to the exact point being
 * drawn on the current path at every animation tick.
 *
 * HOW IT WORKS
 * ─────────────
 * 1. A transparent overlay <canvas> is mounted over the Fabric canvas.
 * 2. During buildTimeline / animateObject the animation engine calls
 *    `attachToTimeline(tl, items, findObj)` once. This inserts a gsap
 *    onUpdate listener that, on every tick, asks "which path child is
 *    currently being drawn?" and calls `drawHand(x, y, angle)`.
 * 3. drawHand() clears the overlay and draws hand1.png so that the
 *    pre-defined PEN_TIP_X/Y point on the image lands exactly at (x, y).
 * 4. When the timeline finishes (or is stopped) the overlay is cleared.
 *
 * PEN TIP CALIBRATION
 * ────────────────────
 * PEN_TIP_X / PEN_TIP_Y are the pixel coordinates of the pen nib inside
 * hand1.png. Measure them once in any image editor and update the constants.
 * Default assumes the nib is at roughly 15% from left, 10% from top of
 * the image — adjust to match your actual asset.
 */

// ── Calibration ──────────────────────────────────────────────────────────────
// Fraction of hand image dimensions where the pen tip sits.
// e.g. 0.15 means 15% from the left edge of hand1.png
const PEN_TIP_X_FRAC = 0.15;   // ← tune this
const PEN_TIP_Y_FRAC = 0.08;   // ← tune this

// Scale of the hand image relative to the canvas width
const HAND_SCALE = 0.22;        // hand renders at 22% of canvas width

// How many px ahead of the actual tip the image rotates toward (smoothing)
const ANGLE_LOOKAHEAD = 8;      // px

// ─────────────────────────────────────────────────────────────────────────────

export function useHandOverlay(fabricRef, canvasElRef) {
  const overlayCanvasRef = useRef(null);
  const overlayCtxRef    = useRef(null);
  const handImgRef       = useRef(null);
  const handLoadedRef    = useRef(false);
  const visibleRef       = useRef(false);

  // ── Load hand image once ────────────────────────────────────────────────
  useEffect(() => {
    const img = new Image();
    img.src = handImage;
    img.onload = () => { handImgRef.current = img; handLoadedRef.current = true; };
    img.onerror = () => console.warn('[Hand] Could not load hand1.png — check assets path');
    handImgRef.current = img;
  }, []);

  // ── Create / destroy overlay canvas ────────────────────────────────────
  const mountOverlay = useCallback(() => {
    const fabricCanvas = canvasElRef?.current;
    if (!fabricCanvas || overlayCanvasRef.current) return;

    const overlay = document.createElement('canvas');
    overlay.width  = fabricCanvas.width;
    overlay.height = fabricCanvas.height;
    overlay.style.cssText = [
      'position:absolute',
      'top:0', 'left:0',
      'pointer-events:none',
      'z-index:10',
    ].join(';');

    // Insert directly after the Fabric canvas element
    fabricCanvas.parentElement?.insertBefore(overlay, fabricCanvas.nextSibling);
    overlayCanvasRef.current = overlay;
    overlayCtxRef.current    = overlay.getContext('2d');
  }, [canvasElRef]);

  const unmountOverlay = useCallback(() => {
    overlayCanvasRef.current?.remove();
    overlayCanvasRef.current = null;
    overlayCtxRef.current    = null;
  }, []);

  useEffect(() => {
    mountOverlay();
    return unmountOverlay;
  }, [mountOverlay, unmountOverlay]);

  // ── Sync overlay size when Fabric canvas resizes ────────────────────────
  useEffect(() => {
    const fabricCanvas = canvasElRef?.current;
    if (!fabricCanvas) return;
    const ro = new ResizeObserver(() => {
      const ov = overlayCanvasRef.current;
      if (!ov) return;
      ov.width  = fabricCanvas.width;
      ov.height = fabricCanvas.height;
    });
    ro.observe(fabricCanvas);
    return () => ro.disconnect();
  }, [canvasElRef]);

  // ── Core draw ───────────────────────────────────────────────────────────
  /**
   * Draw the hand image so the pen tip lands at (tipX, tipY) on the overlay.
   * @param {number} tipX  canvas-space X of pen tip
   * @param {number} tipY  canvas-space Y of pen tip
   * @param {number} angle rotation in radians (direction of stroke)
   */
  const drawHand = useCallback((tipX, tipY, angle = 0) => {
    const ctx = overlayCtxRef.current;
    const img = handImgRef.current;
    if (!ctx || !img || !handLoadedRef.current) return;

    const canvasW = overlayCanvasRef.current.width;
    const handW   = canvasW * HAND_SCALE;
    const handH   = (img.naturalHeight / img.naturalWidth) * handW;

    // Pixel offset of pen tip within the (scaled) hand image
    const tipOffsetX = handW * PEN_TIP_X_FRAC;
    const tipOffsetY = handH * PEN_TIP_Y_FRAC;

    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.save();
    ctx.translate(tipX, tipY);
    ctx.rotate(angle);
    ctx.drawImage(img, -tipOffsetX, -tipOffsetY, handW, handH);
    ctx.restore();
    visibleRef.current = true;
  }, []);

  const clearHand = useCallback(() => {
    const ctx = overlayCtxRef.current;
    if (!ctx) return;
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    visibleRef.current = false;
  }, []);

  // ── Path sampling utilities ────────────────────────────────────────────

  /**
   * Given a Fabric child object and a 0-1 progress value, return the
   * canvas-space {x, y, angle} of that point along the object's stroke.
   *
   * All coordinates are converted from LOCAL element space → canvas space
   * using the parent group's transform (left, top, scaleX, scaleY).
   */
  const samplePoint = useCallback((child, progress, groupLeft, groupTop, groupScaleX, groupScaleY) => {
    const clampedT = Math.max(0, Math.min(1, progress));

    // ── SVG path ──
    if (child.path) {
      try {
        const d = child.path.map(s => s.join(' ')).join(' ');
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.style.cssText = 'position:absolute;visibility:hidden;width:0;height:0;pointer-events:none';
        const p = document.createElementNS(ns, 'path');
        p.setAttribute('d', d);
        svg.appendChild(p);
        document.body.appendChild(svg);
        const totalLen = p.getTotalLength();
        const pt       = p.getPointAtLength(clampedT * totalLen);
        let ahead      = null;
        if (clampedT < 0.98) ahead = p.getPointAtLength(Math.min((clampedT + ANGLE_LOOKAHEAD / totalLen), 1) * totalLen);
        document.body.removeChild(svg);

        // child local → group local (child.left/top are relative to group center)
        const fabric = fabricRef.current;
        const groupW = fabric?.getObjects().find(o => o._objects?.includes(child))?.width || 0;
        const groupH = fabric?.getObjects().find(o => o._objects?.includes(child))?.height || 0;

        // Fabric stores child positions relative to group center
        const localX = pt.x + (child.left || 0) - groupW / 2 + (child.pathOffset?.x || 0);
        const localY = pt.y + (child.top  || 0) - groupH / 2 + (child.pathOffset?.y || 0);

        const canvasX = groupLeft + localX * groupScaleX;
        const canvasY = groupTop  + localY * groupScaleY;

        let angle = 0;
        if (ahead) {
          const aX = groupLeft + (ahead.x + (child.left || 0) - groupW / 2 + (child.pathOffset?.x || 0)) * groupScaleX;
          const aY = groupTop  + (ahead.y + (child.top  || 0) - groupH / 2 + (child.pathOffset?.y || 0)) * groupScaleY;
          angle = Math.atan2(aY - canvasY, aX - canvasX);
        }
        return { x: canvasX, y: canvasY, angle };
      } catch {
        return null;
      }
    }

    // ── Line ──
    if (child.type === 'line') {
      const x1 = (child.x1 || 0), y1 = (child.y1 || 0);
      const x2 = (child.x2 || 0), y2 = (child.y2 || 0);
      const lx = x1 + (x2 - x1) * clampedT;
      const ly = y1 + (y2 - y1) * clampedT;
      return {
        x: groupLeft + lx * groupScaleX,
        y: groupTop  + ly * groupScaleY,
        angle: Math.atan2((y2 - y1) * groupScaleY, (x2 - x1) * groupScaleX),
      };
    }

    // ── Rect (perimeter walk) ──
    if (child.type === 'rect') {
      const w = child.width || 100, h = child.height || 100;
      const cx = (child.left || 0), cy = (child.top || 0);
      const perimeter = 2 * (w + h);
      const dist = clampedT * perimeter;
      let lx, ly, angle;
      if (dist < w)            { lx = cx + dist;         ly = cy;         angle = 0; }
      else if (dist < w + h)   { lx = cx + w;            ly = cy + dist - w; angle = Math.PI / 2; }
      else if (dist < 2 * w + h) { lx = cx + w - (dist - w - h); ly = cy + h; angle = Math.PI; }
      else                     { lx = cx;                ly = cy + h - (dist - 2 * w - h); angle = -Math.PI / 2; }
      return { x: groupLeft + lx * groupScaleX, y: groupTop + ly * groupScaleY, angle };
    }

    // ── Circle ──
    if (child.type === 'circle') {
      const r  = child.radius || 50;
      const cx = (child.left || 0) + r;
      const cy = (child.top  || 0) + r;
      const a  = clampedT * 2 * Math.PI - Math.PI / 2;
      return {
        x: groupLeft + (cx + r * Math.cos(a)) * groupScaleX,
        y: groupTop  + (cy + r * Math.sin(a)) * groupScaleY,
        angle: a + Math.PI / 2,
      };
    }

    // ── Polyline / Polygon ──
    if (child.type === 'polyline' || child.type === 'polygon') {
      const pts = child.points || [];
      if (pts.length < 2) return null;
      let totalLen = 0;
      const segs = [];
      for (let i = 1; i < pts.length; i++) {
        const segLen = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
        segs.push(segLen);
        totalLen += segLen;
      }
      let remaining = clampedT * totalLen;
      for (let i = 0; i < segs.length; i++) {
        if (remaining <= segs[i] || i === segs.length - 1) {
          const t2 = segs[i] > 0 ? remaining / segs[i] : 0;
          const lx = pts[i].x + (pts[i + 1].x - pts[i].x) * t2;
          const ly = pts[i].y + (pts[i + 1].y - pts[i].y) * t2;
          const angle = Math.atan2(pts[i + 1].y - pts[i].y, pts[i + 1].x - pts[i].x);
          return { x: groupLeft + lx * groupScaleX, y: groupTop + ly * groupScaleY, angle };
        }
        remaining -= segs[i];
      }
    }

    return null;
  }, [fabricRef]);

  // ── Attach to a GSAP timeline ──────────────────────────────────────────

  /**
   * Call this after buildTimeline() to wire the hand to the GSAP tl.
   *
   * @param {gsap.core.Timeline} tl       The master GSAP timeline
   * @param {Array}              items     Animation items (same array passed to buildTimeline)
   * @param {Function}           findObj   (animId) => fabricObject
   */
  const attachToTimeline = useCallback((tl, items, findObj) => {
    if (!tl) return;

    const drawItems = items.filter(it => it.animation === 'draw');
    const itemMeta = new Map();

    const getItemMeta = (item) => {
      if (itemMeta.has(item.id)) return itemMeta.get(item.id);
      const obj = findObj(item.id);
      if (!obj) return null;

      const groupLeft   = obj.left   || 0;
      const groupTop    = obj.top    || 0;
      const groupScaleX = obj.scaleX || 1;
      const groupScaleY = obj.scaleY || 1;

      let paths = [];
      if (item.type === 'svg') {
        const collect = (o) => {
          if (o.type === 'group' || o._objects) { o._objects.forEach(collect); }
          else if (o.path || ['line','rect','circle','polygon','polyline','ellipse'].includes(o.type)) paths.push(o);
        };
        collect(obj);
        paths = paths.filter(p => (p._pathLength || 0) >= 20);
      } else if (item.type === 'shape' && obj._objects) {
        paths = [obj._objects[0]]; 
      } else if (item.type === 'shape') {
        paths = [obj];
      }

      const lengths = paths.map(p => p._pathLength || 100);
      const totalLength = lengths.reduce((s, l) => s + l, 0) || 1;

      const speedFactor = item.duration / Math.max(1, totalLength);
      const durations = lengths.map(l => Math.max(0.2, Math.min(l * speedFactor, 2.5)));
      const overlapFactor = 0.8;
      const gap = 0.15;

      const pathStarts = [];
      let t = item.absStart ?? item.startTime;
      durations.forEach((dur, i) => {
        pathStarts.push(t);
        t += dur * overlapFactor + gap;
      });

      const meta = { obj, paths, lengths, durations, pathStarts, totalLength, groupLeft, groupTop, groupScaleX, groupScaleY };
      itemMeta.set(item.id, meta);
      return meta;
    };

    const originalOnUpdate = tl.eventCallback('onUpdate');
    tl.eventCallback('onUpdate', () => {
      if (originalOnUpdate) originalOnUpdate();

      const now = tl.time();
      let found = false;
      for (const item of drawItems) {
        const itemEnd = (item.absStart ?? item.startTime) + item.duration;
        const itemStart = item.absStart ?? item.startTime;
        if (now < itemStart || now > itemEnd) continue;

        const meta = getItemMeta(item);
        if (!meta || !meta.paths.length) continue;

        for (let i = 0; i < meta.paths.length; i++) {
          const pStart = meta.pathStarts[i];
          const pEnd   = pStart + meta.durations[i];
          if (now < pStart || now > pEnd) continue;

          const progress = meta.durations[i] > 0 ? (now - pStart) / meta.durations[i] : 0;
          const pt = samplePoint(
            meta.paths[i], progress,
            meta.groupLeft, meta.groupTop,
            meta.groupScaleX, meta.groupScaleY
          );
          if (pt) {
            drawHand(pt.x, pt.y, pt.angle);
            found = true;
          }
          break;
        }
        if (found) break;
      }

      if (!found) clearHand();
    });

    tl.eventCallback('onComplete', () => {
      clearHand();
      const orig = tl.eventCallback('onComplete');
      if (orig && orig !== clearHand) orig();
    });
  }, [drawHand, clearHand, samplePoint]);

  // ── Attach to a standalone single-object animation ─────────────────────
  const attachToObjectTimeline = useCallback((tl, obj, config) => {
    if (!tl || !obj) return;

    const groupLeft   = obj.left   || 0;
    const groupTop    = obj.top    || 0;
    const groupScaleX = obj.scaleX || 1;
    const groupScaleY = obj.scaleY || 1;

    const paths = [];
    const collect = (o) => {
      if (o.type === 'group' || o._objects) { o._objects.forEach(collect); }
      else if (o.path || ['line','rect','circle','polygon','polyline','ellipse'].includes(o.type)) paths.push(o);
    };
    collect(obj);
    const validPaths = paths.filter(p => (p._pathLength || 0) >= 20);
    const activePaths = validPaths.length > 0 ? validPaths : paths;

    const enterDur = (config?.enter?.duration || 2000) / 1000;
    const lengths  = activePaths.map(p => p._pathLength || 100);
    const totalLength = lengths.reduce((s, l) => s + l, 0) || 1;
    const speedFactor = enterDur / Math.max(1, totalLength);
    const durations   = lengths.map(l => Math.max(0.2, Math.min(l * speedFactor, 2.5)));
    const overlapFactor = 0.8, gap = 0.15;
    const pathStarts = [];
    let t = 0;
    durations.forEach((dur) => { pathStarts.push(t); t += dur * overlapFactor + gap; });

    const originalOnUpdate = tl.eventCallback('onUpdate');
    tl.eventCallback('onUpdate', () => {
      if (originalOnUpdate) originalOnUpdate();
      const now = tl.time();
      if (now > enterDur) { clearHand(); return; }
      let found = false;
      for (let i = 0; i < activePaths.length; i++) {
        const pStart = pathStarts[i], pEnd = pStart + durations[i];
        if (now < pStart || now > pEnd) continue;
        const progress = durations[i] > 0 ? (now - pStart) / durations[i] : 0;
        const pt = samplePoint(activePaths[i], progress, groupLeft, groupTop, groupScaleX, groupScaleY);
        if (pt) { drawHand(pt.x, pt.y, pt.angle); found = true; }
        break;
      }
      if (!found) clearHand();
    });

    tl.eventCallback('onComplete', () => clearHand());
  }, [drawHand, clearHand, samplePoint]);

  const showHand = useCallback((x, y, angle) => drawHand(x, y, angle), [drawHand]);
  const hideHand = useCallback(() => clearHand(), [clearHand]);

  return {
    overlayCanvasRef,
    showHand,
    hideHand,
    attachToTimeline,
    attachToObjectTimeline,
  };
}
