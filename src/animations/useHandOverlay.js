import { useRef, useCallback, useEffect } from 'react';
import * as fabric from 'fabric';
import handImage from '../assets/hand1.png';
import { buildDrawSchedule, getOrderedDrawablePaths } from './drawSchedule';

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
const PEN_TIP_X_FRAC = 0.04;
const PEN_TIP_Y_FRAC = 0.93;

// Scale of the hand image relative to the canvas width
const HAND_SCALE = 0.14;

// Keep the hand at a natural writing slant instead of rotating to every path
const BASE_HAND_ANGLE = 1.24;
const WRITING_SWING_AMPLITUDE = 0.05;
const WRITING_SWING_CYCLES = 6;
const ANGLE_LOOKAHEAD = 8;      // px

// ─────────────────────────────────────────────────────────────────────────────

export function useHandOverlay(_fabricRef, canvasElRef) {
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
   * @param {number} motionPhase 0-1 progress used for a subtle writing wobble
   */
  const drawHand = useCallback((tipX, tipY, motionPhase = 0) => {
    const ctx = overlayCtxRef.current;
    const img = handImgRef.current;
    if (!ctx || !img || !handLoadedRef.current) return;

    const canvasW = overlayCanvasRef.current.width;
    const handW   = canvasW * HAND_SCALE;
    const handH   = (img.naturalHeight / img.naturalWidth) * handW;

    // Pixel offset of pen tip within the (scaled) hand image
    const tipOffsetX = handW * PEN_TIP_X_FRAC;
    const tipOffsetY = handH * PEN_TIP_Y_FRAC;
    const writingAngle = BASE_HAND_ANGLE
      + Math.sin(motionPhase * Math.PI * WRITING_SWING_CYCLES) * WRITING_SWING_AMPLITUDE;

    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.save();
    ctx.translate(tipX, tipY);
    ctx.rotate(writingAngle);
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
   * All coordinates are converted from LOCAL element space → screen space
   * using Fabric's full transform matrix, including group nesting.
   */
  const samplePoint = useCallback((child, progress) => {
    const clampedT = Math.max(0, Math.min(1, progress));
    const viewportTransform = child.canvas?.viewportTransform;
    const objectMatrix = child.calcTransformMatrix();
    const finalMatrix = viewportTransform
      ? fabric.util.multiplyTransformMatrices(viewportTransform, objectMatrix)
      : objectMatrix;
    const transformPoint = (x, y) => new fabric.Point(x, y).transform(finalMatrix);

    if (child.type === 'textbox' || child.type === 'text' || child.type === 'i-text') {
      const fullText = typeof child._drawOriginalText === 'string'
        ? child._drawOriginalText
        : typeof child.text === 'string'
          ? child.text
          : '';

      if (!fullText.length) return null;

      const cursorIndex = Math.max(0, Math.min(fullText.length, Math.round(fullText.length * clampedT)));
      const location = typeof child.get2DCursorLocation === 'function'
        ? child.get2DCursorLocation(cursorIndex)
        : { lineIndex: 0, charIndex: cursorIndex };

      if (typeof child.initDimensions === 'function') child.initDimensions();

      const cursorOffsets = typeof child._getCursorBoundariesOffsets === 'function'
        ? child._getCursorBoundariesOffsets(cursorIndex, true)
        : { left: 0, top: 0 };
      const lineHeight = typeof child.getHeightOfLine === 'function'
        ? child.getHeightOfLine(location.lineIndex)
        : (child.fontSize || 32) * (child.lineHeight || 1.16);

      const point = transformPoint(
        cursorOffsets.left,
        cursorOffsets.top + lineHeight * 0.82,
      );
      return { x: point.x, y: point.y, angle: 0 };
    }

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
        const pt = p.getPointAtLength(clampedT * totalLen);
        let ahead      = null;
        if (clampedT < 0.98) ahead = p.getPointAtLength(Math.min((clampedT + ANGLE_LOOKAHEAD / totalLen), 1) * totalLen);
        document.body.removeChild(svg);

        const localPoint = transformPoint(
          pt.x - (child.pathOffset?.x || 0),
          pt.y - (child.pathOffset?.y || 0),
        );

        let angle = 0;
        if (ahead) {
          const aheadPoint = transformPoint(
            ahead.x - (child.pathOffset?.x || 0),
            ahead.y - (child.pathOffset?.y || 0),
          );
          angle = Math.atan2(aheadPoint.y - localPoint.y, aheadPoint.x - localPoint.x);
        }
        return { x: localPoint.x, y: localPoint.y, angle };
      } catch {
        return null;
      }
    }

    // ── Line ──
    if (child.type === 'line') {
      const { x1, y1, x2, y2 } = child.calcLinePoints ? child.calcLinePoints() : child;
      const lx = x1 + (x2 - x1) * clampedT;
      const ly = y1 + (y2 - y1) * clampedT;
      const point = transformPoint(lx, ly);
      const ahead = transformPoint(
        x1 + (x2 - x1) * Math.min(clampedT + 0.02, 1),
        y1 + (y2 - y1) * Math.min(clampedT + 0.02, 1),
      );
      return {
        x: point.x,
        y: point.y,
        angle: Math.atan2(ahead.y - point.y, ahead.x - point.x),
      };
    }

    // ── Rect (perimeter walk) ──
    if (child.type === 'rect') {
      const w = child.width || 100, h = child.height || 100;
      const perimeter = 2 * (w + h);
      const dist = clampedT * perimeter;
      let lx; let ly; let angle;
      if (dist < w) {
        lx = -w / 2 + dist;
        ly = -h / 2;
        angle = 0;
      } else if (dist < w + h) {
        lx = w / 2;
        ly = -h / 2 + (dist - w);
        angle = Math.PI / 2;
      } else if (dist < 2 * w + h) {
        lx = w / 2 - (dist - w - h);
        ly = h / 2;
        angle = Math.PI;
      } else {
        lx = -w / 2;
        ly = h / 2 - (dist - 2 * w - h);
        angle = -Math.PI / 2;
      }
      const point = transformPoint(lx, ly);
      const ahead = transformPoint(
        lx + Math.cos(angle) * ANGLE_LOOKAHEAD,
        ly + Math.sin(angle) * ANGLE_LOOKAHEAD,
      );
      return { x: point.x, y: point.y, angle: Math.atan2(ahead.y - point.y, ahead.x - point.x) };
    }

    // ── Circle ──
    if (child.type === 'circle') {
      const r  = child.radius || 50;
      const a  = clampedT * 2 * Math.PI - Math.PI / 2;
      const point = transformPoint(r * Math.cos(a), r * Math.sin(a));
      const ahead = transformPoint(
        r * Math.cos(a + 0.02),
        r * Math.sin(a + 0.02),
      );
      return {
        x: point.x,
        y: point.y,
        angle: Math.atan2(ahead.y - point.y, ahead.x - point.x),
      };
    }

    // ── Ellipse ──
    if (child.type === 'ellipse') {
      const rx = child.rx || 50;
      const ry = child.ry || 30;
      const a = clampedT * 2 * Math.PI - Math.PI / 2;
      const point = transformPoint(rx * Math.cos(a), ry * Math.sin(a));
      const ahead = transformPoint(
        rx * Math.cos(a + 0.02),
        ry * Math.sin(a + 0.02),
      );
      return {
        x: point.x,
        y: point.y,
        angle: Math.atan2(ahead.y - point.y, ahead.x - point.x),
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
          const lx = pts[i].x + (pts[i + 1].x - pts[i].x) * t2 - (child.pathOffset?.x || 0);
          const ly = pts[i].y + (pts[i + 1].y - pts[i].y) * t2 - (child.pathOffset?.y || 0);
          const point = transformPoint(lx, ly);
          const ahead = transformPoint(
            pts[i + 1].x - (child.pathOffset?.x || 0),
            pts[i + 1].y - (child.pathOffset?.y || 0),
          );
          return { x: point.x, y: point.y, angle: Math.atan2(ahead.y - point.y, ahead.x - point.x) };
        }
        remaining -= segs[i];
      }
    }

    return null;
  }, []);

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

      let paths = [];
      if (item.type === 'svg') {
        paths = getOrderedDrawablePaths(obj);
      } else if (item.type === 'text') {
        paths = [obj];
      } else if (item.type === 'shape' && obj._objects) {
        paths = [obj._objects[0]]; 
      } else if (item.type === 'shape') {
        paths = [obj];
      }

      const schedule = buildDrawSchedule(paths, item.duration, { startTime: item.absStart ?? item.startTime });
      const meta = { obj, segments: schedule.segments };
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
        if (!meta || !meta.segments.length) continue;

        for (const segment of meta.segments) {
          if (now < segment.startTime || now > segment.endTime) continue;

          const progress = segment.duration > 0 ? (now - segment.startTime) / segment.duration : 0;
          const pt = samplePoint(segment.path, progress);
          if (pt) {
            drawHand(pt.x, pt.y, progress);
            found = true;
          }
          break;
        }
        if (found) break;
      }

      if (!found) clearHand();
    });

    const originalOnComplete = tl.eventCallback('onComplete');
    tl.eventCallback('onComplete', () => {
      clearHand();
      if (originalOnComplete) originalOnComplete();
    });
  }, [drawHand, clearHand, samplePoint]);

  // ── Attach to a standalone single-object animation ─────────────────────
  const attachToObjectTimeline = useCallback((tl, obj, config) => {
    if (!tl || !obj) return;

    const activePaths = obj.animType === 'text' ? [obj] : getOrderedDrawablePaths(obj);

    const enterDur = (config?.enter?.duration || 2000) / 1000;
    const schedule = buildDrawSchedule(activePaths, enterDur);

    const originalOnUpdate = tl.eventCallback('onUpdate');
    tl.eventCallback('onUpdate', () => {
      if (originalOnUpdate) originalOnUpdate();
      const now = tl.time();
      if (now > enterDur) { clearHand(); return; }
      let found = false;
      for (const segment of schedule.segments) {
        if (now < segment.startTime || now > segment.endTime) continue;
        const progress = segment.duration > 0 ? (now - segment.startTime) / segment.duration : 0;
        const pt = samplePoint(segment.path, progress);
        if (pt) { drawHand(pt.x, pt.y, progress); found = true; }
        break;
      }
      if (!found) clearHand();
    });

    const originalOnComplete = tl.eventCallback('onComplete');
    tl.eventCallback('onComplete', () => {
      clearHand();
      if (originalOnComplete) originalOnComplete();
    });
  }, [drawHand, clearHand, samplePoint]);

  const showHand = useCallback((x, y, motionPhase) => drawHand(x, y, motionPhase), [drawHand]);
  const hideHand = useCallback(() => clearHand(), [clearHand]);

  return {
    overlayCanvasRef,
    showHand,
    hideHand,
    attachToTimeline,
    attachToObjectTimeline,
  };
}
