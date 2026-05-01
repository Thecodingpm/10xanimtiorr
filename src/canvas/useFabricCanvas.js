import { useRef, useEffect, useCallback, useState } from 'react';
import * as fabric from 'fabric';

fabric.Object.prototype.objectCaching = false;

let _counter = 0;
const uid = (p) => `${p}-${Date.now()}-${++_counter}`;

// ─────────────────────────────────────────────────────────────
// PATH LENGTH  (always measured in LOCAL element coords)
// ─────────────────────────────────────────────────────────────

/**
 * Measure a Fabric path object via an offscreen SVG.
 * Returned value is in LOCAL coordinate space — do NOT multiply
 * by any scale; Fabric handles scaling at render time.
 */
export function calcPathLength(fabricPath) {
  if (!fabricPath?.path) return 300;
  try {
    const d = fabricPath.path.map(s => s.join(' ')).join(' ');
    return calcRawPathLength(d);
  } catch {
    return 300;
  }
}

/** Measure a raw SVG `d` string via an offscreen DOM element. */
function calcRawPathLength(dString) {
  if (!dString) return 300;
  try {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.style.cssText = 'position:absolute;visibility:hidden;width:0;height:0;pointer-events:none';
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', dString);
    svg.appendChild(p);
    document.body.appendChild(svg);
    const len = p.getTotalLength();
    document.body.removeChild(svg);
    return len > 0 ? len : 300;
  } catch {
    return 300;
  }
}

/**
 * Return the perimeter/length of any Fabric shape in LOCAL coords.
 * For path objects use calcPathLength (offscreen DOM).
 * For primitives use geometric formulas.
 * For groups, sum children.
 * Never multiply by parent scale here.
 */
export function getShapeLength(obj) {
  if (!obj) return 300;
  if (obj._pathLength != null && obj._pathLength > 0) return obj._pathLength;

  const t = obj.type;
  if (t === 'line') {
    return Math.hypot((obj.x2 || 0) - (obj.x1 || 0), (obj.y2 || 0) - (obj.y1 || 0)) || 300;
  }
  if (t === 'rect') return 2 * ((obj.width || 100) + (obj.height || 100));
  if (t === 'circle') return 2 * Math.PI * (obj.radius || 50);
  if (t === 'ellipse') return Math.PI * ((obj.rx || 50) + (obj.ry || 30));
  if (t === 'polygon' || t === 'polyline') {
    const pts = obj.points || [];
    let len = 0;
    for (let i = 1; i < pts.length; i++) {
      len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    }
    return len || 300;
  }
  if (obj.path) return calcPathLength(obj);
  if (obj._objects) {
    const total = obj._objects.reduce((s, c) => s + getShapeLength(c), 0);
    return total || 300;
  }
  return 300;
}

// ─────────────────────────────────────────────────────────────
// SVG DETECTION & PARSING
// ─────────────────────────────────────────────────────────────

function detectExcelSVG(doc) {
  const svgEl = doc.documentElement;
  const hasOfficeNS = [...svgEl.attributes].some(a =>
    a.value.includes('schemas.microsoft') || a.value.includes('schemas.openxmlformats')
  );
  if (hasOfficeNS) return true;

  const rects = [...doc.querySelectorAll('rect')];
  const barLike = rects.filter(r => {
    const w = parseFloat(r.getAttribute('width') || 0);
    const h = parseFloat(r.getAttribute('height') || 0);
    const fill = r.getAttribute('fill');
    return fill && fill !== 'none' && fill !== '#ffffff' && fill !== 'white' && w > 2 && h > 2;
  });
  if (barLike.length >= 3) return true;

  const polylines = [...doc.querySelectorAll('polyline')];
  const paths = [...doc.querySelectorAll('path')];
  const lines = [...doc.querySelectorAll('line')];
  if (polylines.length >= 2 && paths.length >= 2 && lines.length >= 3) return true;

  return false;
}

function parseTransform(transformStr) {
  if (!transformStr) return { tx: 0, ty: 0, sx: 1, sy: 1 };
  let tx = 0, ty = 0, sx = 1, sy = 1;
  const translate = transformStr.match(/translate\(\s*([-\d.]+)[,\s]+([-\d.]+)\s*\)/);
  if (translate) { tx = parseFloat(translate[1]); ty = parseFloat(translate[2]); }
  const scale = transformStr.match(/scale\(\s*([-\d.]+)(?:[,\s]+([-\d.]+))?\s*\)/);
  if (scale) { sx = parseFloat(scale[1]); sy = scale[2] !== undefined ? parseFloat(scale[2]) : sx; }
  const matrix = transformStr.match(/matrix\(\s*([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)\s*\)/);
  if (matrix) { sx = parseFloat(matrix[1]); sy = parseFloat(matrix[4]); tx = parseFloat(matrix[5]); ty = parseFloat(matrix[6]); }
  return { tx, ty, sx, sy };
}

function getAccumulatedTransform(el, root) {
  let tx = 0, ty = 0, sx = 1, sy = 1;
  let current = el.parentElement;
  while (current && current !== root) {
    const t = parseTransform(current.getAttribute('transform'));
    tx = t.tx + t.sx * tx;
    ty = t.ty + t.sy * ty;
    sx *= t.sx;
    sy *= t.sy;
    current = current.parentElement;
  }
  return { tx, ty, sx, sy };
}

function parseExcelSVGToElements(svgString) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgString, 'image/svg+xml');
  const svgEl = doc.documentElement;
  const vbAttr = svgEl.getAttribute('viewBox');
  let vbX = 0, vbY = 0, vbW = 800, vbH = 600;
  if (vbAttr) {
    const parts = vbAttr.trim().split(/[\s,]+/).map(Number);
    if (parts.length >= 4) { [vbX, vbY, vbW, vbH] = parts; }
  }
  const originalWidth = parseFloat(svgEl.getAttribute('width')) || vbW;
  const originalHeight = parseFloat(svgEl.getAttribute('height')) || vbH;
  const elements = [];

  const resolveAttr = (el, attr, fallback = null) => {
    let current = el;
    while (current && current !== svgEl.parentElement) {
      const val = current.getAttribute(attr) || (current.style && current.style[attr]);
      if (val && val !== 'inherit') return val;
      current = current.parentElement;
    }
    return fallback;
  };

  [...doc.querySelectorAll('rect')].forEach(r => {
    const rawX = parseFloat(r.getAttribute('x') || 0);
    const rawY = parseFloat(r.getAttribute('y') || 0);
    const rawW = parseFloat(r.getAttribute('width') || 0);
    const rawH = parseFloat(r.getAttribute('height') || 0);
    if (rawW < 1 || rawH < 1) return;
    const acc = getAccumulatedTransform(r, svgEl);
    const x = acc.tx + acc.sx * rawX, y = acc.ty + acc.sy * rawY;
    const w = acc.sx * rawW, h = acc.sy * rawH;
    const fill = resolveAttr(r, 'fill', 'transparent');
    const stroke = resolveAttr(r, 'stroke', 'none');
    const strokeWidth = parseFloat(resolveAttr(r, 'stroke-width', '0') || 0);
    const rx = parseFloat(r.getAttribute('rx') || 0);
    if (resolveAttr(r, 'opacity', '1') === '0') return;
    elements.push({
      kind: 'rect',
      fabricProps: {
        left: x - vbX, top: y - vbY, width: w, height: h,
        fill: fill === 'none' ? 'transparent' : fill,
        stroke: stroke === 'none' ? '#333333' : stroke,
        strokeWidth: Math.max(strokeWidth, 1.5), rx, ry: rx,
        strokeDashArray: null, strokeDashOffset: 0, selectable: false,
      },
      _pathLength: 2 * (w + h),
      _origFill: fill === 'none' ? 'transparent' : fill,
    });
  });

  [...doc.querySelectorAll('line')].forEach(l => {
    const acc = getAccumulatedTransform(l, svgEl);
    const x1 = acc.tx + acc.sx * parseFloat(l.getAttribute('x1') || 0);
    const y1 = acc.ty + acc.sy * parseFloat(l.getAttribute('y1') || 0);
    const x2 = acc.tx + acc.sx * parseFloat(l.getAttribute('x2') || 0);
    const y2 = acc.ty + acc.sy * parseFloat(l.getAttribute('y2') || 0);
    const stroke = resolveAttr(l, 'stroke', '#333333');
    if (stroke === 'none' || stroke === 'transparent') return;
    const strokeWidth = parseFloat(resolveAttr(l, 'stroke-width', '1') || 1);
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 2) return;
    elements.push({
      kind: 'line',
      fabricProps: {
        x1: x1 - vbX, y1: y1 - vbY, x2: x2 - vbX, y2: y2 - vbY,
        stroke, strokeWidth: Math.max(strokeWidth, 1),
        strokeLineCap: 'round', strokeDashArray: null, strokeDashOffset: 0, selectable: false,
      },
      _pathLength: len,
    });
  });

  [...doc.querySelectorAll('polyline')].forEach(pl => {
    const pointsAttr = pl.getAttribute('points');
    if (!pointsAttr) return;
    const acc = getAccumulatedTransform(pl, svgEl);
    const nums = pointsAttr.trim().split(/[\s,]+/).map(Number);
    const points = [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
      points.push({ x: acc.tx + acc.sx * nums[i] - vbX, y: acc.ty + acc.sy * nums[i + 1] - vbY });
    }
    if (points.length < 2) return;
    const stroke = resolveAttr(pl, 'stroke', '#6366f1');
    if (stroke === 'none') return;
    const fill = resolveAttr(pl, 'fill', 'none');
    const strokeWidth = parseFloat(resolveAttr(pl, 'stroke-width', '2') || 2);
    let len = 0;
    for (let i = 1; i < points.length; i++) len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    elements.push({
      kind: 'polyline',
      fabricProps: {
        points, stroke, strokeWidth: Math.max(strokeWidth, 1.5),
        fill: fill === 'none' ? 'transparent' : fill,
        strokeLineCap: 'round', strokeLineJoin: 'round',
        strokeDashArray: null, strokeDashOffset: 0, selectable: false,
      },
      _pathLength: len,
    });
  });

  [...doc.querySelectorAll('path')].forEach(p => {
    const d = p.getAttribute('d');
    if (!d?.trim()) return;
    const acc = getAccumulatedTransform(p, svgEl);
    const stroke = resolveAttr(p, 'stroke', 'none');
    const fill = resolveAttr(p, 'fill', 'none');
    const strokeWidth = parseFloat(resolveAttr(p, 'stroke-width', '1') || 1);
    if ((stroke === 'none' || stroke === 'transparent') && (fill === 'none' || fill === 'transparent')) return;
    const len = calcRawPathLength(d);
    if (len < 5) return;
    elements.push({
      kind: 'path', dString: d,
      fabricProps: {
        left: acc.tx - vbX, top: acc.ty - vbY, scaleX: acc.sx, scaleY: acc.sy,
        fill: fill === 'none' ? 'transparent' : fill,
        stroke: stroke === 'none' ? (fill !== 'none' && fill !== 'transparent' ? fill : '#333333') : stroke,
        strokeWidth: Math.max(strokeWidth, 1.5),
        strokeDashArray: null, strokeDashOffset: 0, selectable: false,
      },
      _origFill: fill === 'none' ? 'transparent' : fill,
      _pathLength: len,
    });
  });

  [...doc.querySelectorAll('text')].forEach(t => {
    const acc = getAccumulatedTransform(t, svgEl);
    const rawX = parseFloat(t.getAttribute('x') || 0);
    const rawY = parseFloat(t.getAttribute('y') || 0);
    const content = t.textContent?.trim();
    if (!content) return;
    const fill = resolveAttr(t, 'fill', '#333333');
    const fontSize = parseFloat(resolveAttr(t, 'font-size', '12') || 12);
    elements.push({
      kind: 'text',
      fabricProps: {
        left: acc.tx + acc.sx * rawX - vbX,
        top: acc.ty + acc.sy * rawY - vbY - fontSize,
        fontSize: Math.max(fontSize * acc.sy, 9),
        fill: fill === 'none' ? '#333333' : fill,
        fontFamily: 'Manrope, Arial, sans-serif',
        selectable: false, text: content,
      },
      _pathLength: 0,
    });
  });

  return { elements, viewBox: { x: vbX, y: vbY, w: vbW, h: vbH }, originalWidth, originalHeight };
}

async function buildFabricGroupFromElements(elements, canvas, vbW, vbH, canvasWidth, canvasHeight) {
  const fabricObjects = [];
  for (const el of elements) {
    try {
      let obj = null;
      if (el.kind === 'rect') {
        obj = new fabric.Rect({ ...el.fabricProps, originX: 'left', originY: 'top' });
      } else if (el.kind === 'line') {
        obj = new fabric.Line(
          [el.fabricProps.x1, el.fabricProps.y1, el.fabricProps.x2, el.fabricProps.y2],
          { stroke: el.fabricProps.stroke, strokeWidth: el.fabricProps.strokeWidth, strokeLineCap: el.fabricProps.strokeLineCap, strokeDashArray: null, strokeDashOffset: 0, selectable: false }
        );
      } else if (el.kind === 'polyline') {
        obj = new fabric.Polyline(el.fabricProps.points, {
          stroke: el.fabricProps.stroke, strokeWidth: el.fabricProps.strokeWidth,
          fill: el.fabricProps.fill, strokeLineCap: el.fabricProps.strokeLineCap,
          strokeLineJoin: el.fabricProps.strokeLineJoin,
          strokeDashArray: null, strokeDashOffset: 0, selectable: false,
        });
      } else if (el.kind === 'path') {
        obj = new fabric.Path(el.dString, { ...el.fabricProps, originX: 'left', originY: 'top' });
      } else if (el.kind === 'text') {
        obj = new fabric.Text(el.fabricProps.text, {
          left: el.fabricProps.left, top: el.fabricProps.top,
          fontSize: el.fabricProps.fontSize, fill: el.fabricProps.fill,
          fontFamily: el.fabricProps.fontFamily, selectable: false,
        });
      }
      if (obj) {
        obj._pathLength = el._pathLength;
        obj._origFill = el._origFill || null;
        fabricObjects.push(obj);
      }
    } catch (err) {
      console.warn('[SVG] Failed to build fabric object:', el.kind, err);
    }
  }
  if (!fabricObjects.length) return null;
  const group = new fabric.Group(fabricObjects, { originX: 'left', originY: 'top' });
  const maxW = canvasWidth * 0.75, maxH = canvasHeight * 0.75;
  const scale = Math.min(maxW / (group.width || vbW), maxH / (group.height || vbH), 1);
  group.scale(scale);
  group.set({
    left: canvasWidth / 2 - (group.width * group.scaleX) / 2,
    top: canvasHeight / 2 - (group.height * group.scaleY) / 2,
  });
  return group;
}

// ─────────────────────────────────────────────────────────────
// MAIN HOOK
// ─────────────────────────────────────────────────────────────

export function useFabricCanvas({ width = 1280, height = 720, bgColor = '#ffffff' } = {}) {
  const canvasElRef = useRef(null);
  const fabricRef = useRef(null);
  const [selectedId, setSelectedId] = useState(null);
  const onChangeRef = useRef(null);

  useEffect(() => {
    if (!canvasElRef.current || fabricRef.current) return;
    const canvas = new fabric.Canvas(canvasElRef.current, {
      width, height, backgroundColor: bgColor, selection: true, preserveObjectStacking: true,
    });
    canvas.on('selection:created', (e) => { const o = e.selected?.[0]; if (o?.animId) setSelectedId(o.animId); });
    canvas.on('selection:updated', (e) => { const o = e.selected?.[0]; if (o?.animId) setSelectedId(o.animId); });
    canvas.on('selection:cleared', () => setSelectedId(null));
    canvas.on('object:modified', (e) => {
      const o = e.target;
      if (o?.animId && onChangeRef.current) {
        onChangeRef.current(o.animId, { x: Math.round(o.left), y: Math.round(o.top), scaleX: o.scaleX, scaleY: o.scaleY, angle: Math.round(o.angle) });
      }
    });
    fabricRef.current = canvas;
    return () => { canvas.dispose(); fabricRef.current = null; };
  }, []); // eslint-disable-line

  useEffect(() => {
    if (!fabricRef.current) return;
    fabricRef.current.backgroundColor = bgColor;
    fabricRef.current.requestRenderAll();
  }, [bgColor]);

  const onObjectChange = useCallback((cb) => { onChangeRef.current = cb; }, []);

  const addText = useCallback((text = 'Text', opts = {}) => {
    const c = fabricRef.current; if (!c) return null;
    const id = uid('text');
    const obj = new fabric.Textbox(text, {
      left: opts.x ?? width / 2 - 100, top: opts.y ?? height / 2 - 20,
      fontSize: opts.fontSize ?? 36, fontFamily: 'Manrope, Arial, sans-serif',
      fill: opts.fill ?? '#17324d', fontWeight: opts.fontWeight ?? '700',
      width: 300, editable: true,
    });
    obj.animId = id; obj.animType = 'text'; obj.animName = text.substring(0, 20) || 'Text';
    c.add(obj); c.setActiveObject(obj); c.requestRenderAll();
    setSelectedId(id); return id;
  }, [width, height]);

  const addRect = useCallback((opts = {}) => {
    const c = fabricRef.current; if (!c) return null;
    const id = uid('rect');
    const obj = new fabric.Rect({
      left: opts.x ?? width / 2 - 75, top: opts.y ?? height / 2 - 50,
      width: 150, height: 100, fill: 'transparent',
      stroke: opts.stroke ?? '#6366f1', strokeWidth: opts.strokeWidth ?? 3,
      strokeLineCap: 'round', strokeLineJoin: 'round', rx: 4, ry: 4,
    });
    obj.animId = id; obj.animType = 'shape'; obj.animName = 'Rectangle';
    c.add(obj); c.setActiveObject(obj); c.requestRenderAll();
    setSelectedId(id); return id;
  }, [width, height]);

  const addCircle = useCallback((opts = {}) => {
    const c = fabricRef.current; if (!c) return null;
    const id = uid('circle');
    const obj = new fabric.Circle({
      left: opts.x ?? width / 2 - 50, top: opts.y ?? height / 2 - 50,
      radius: 50, fill: 'transparent',
      stroke: opts.stroke ?? '#6366f1', strokeWidth: opts.strokeWidth ?? 3,
      strokeLineCap: 'round', strokeLineJoin: 'round',
    });
    obj.animId = id; obj.animType = 'shape'; obj.animName = 'Circle';
    c.add(obj); c.setActiveObject(obj); c.requestRenderAll();
    setSelectedId(id); return id;
  }, [width, height]);

  const addLine = useCallback((opts = {}) => {
    const c = fabricRef.current; if (!c) return null;
    const id = uid('line');
    const obj = new fabric.Line(
      [width / 2 - 100, height / 2, width / 2 + 100, height / 2],
      { stroke: opts.stroke ?? '#6366f1', strokeWidth: opts.strokeWidth ?? 3, strokeLineCap: 'round' }
    );
    obj.animId = id; obj.animType = 'shape'; obj.animName = 'Line';
    c.add(obj); c.setActiveObject(obj); c.requestRenderAll();
    setSelectedId(id); return id;
  }, [width, height]);

  const addArrow = useCallback((opts = {}) => {
    const c = fabricRef.current; if (!c) return null;
    const id = uid('arrow');
    const x1 = width / 2 - 100, y1 = height / 2, x2 = width / 2 + 100, y2 = height / 2;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const headLen = 16;
    const line = new fabric.Line([x1, y1, x2, y2], {
      stroke: opts.stroke ?? '#6366f1', strokeWidth: 3, strokeLineCap: 'round', strokeLineJoin: 'round',
    });
    const head = new fabric.Polygon(
      [{ x: 0, y: 0 }, { x: -headLen, y: headLen / 2 }, { x: -headLen, y: -headLen / 2 }],
      { left: x2, top: y2, fill: opts.stroke ?? '#6366f1', angle: (angle * 180) / Math.PI, originX: 'center', originY: 'center' }
    );
    const group = new fabric.Group([line, head], { left: x1, top: y1 - 10 });
    group.animId = id; group.animType = 'shape'; group.animName = 'Arrow';
    c.add(group); c.setActiveObject(group); c.requestRenderAll();
    setSelectedId(id); return id;
  }, [width, height]);

  // ─── loadSVG ───────────────────────────────────────────────

  const loadSVG = useCallback(async (svgString) => {
    const c = fabricRef.current; if (!c) return null;
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgString, 'image/svg+xml');
    const isExcel = detectExcelSVG(doc);

    // ── Excel / Chart path ──────────────────────────────────
    if (isExcel) {
      const id = uid('svg');
      try {
        const parsed = parseExcelSVGToElements(svgString);
        if (parsed.elements.length) {
          const group = await buildFabricGroupFromElements(
            parsed.elements, c, parsed.viewBox.w, parsed.viewBox.h, width, height
          );
          if (group) {
            group._objects.forEach((obj, i) => {
              const el = parsed.elements[i];
              if (!el) return;
              obj._pathLength = el._pathLength || 0;
              obj._origFill = el._origFill || null;
              // Hide fill initially; animation engine will reveal it
              if (obj._origFill && obj._origFill !== 'transparent') obj.set({ fill: 'transparent' });
              if (!obj.stroke || obj.stroke === 'none') obj.set({ stroke: obj._origFill || '#333333' });
              if (!obj.strokeWidth || obj.strokeWidth < 1) obj.set({ strokeWidth: 1.5 });
              obj.set({ strokeDashArray: null, strokeDashOffset: 0 });
            });
            group.animId = id; group.animType = 'svg'; group.animName = 'Chart';
            group._isExcelChart = true; group.svgMode = 'chart_mode';
            c.add(group); c.setActiveObject(group); c.requestRenderAll();
            setSelectedId(id); return id;
          }
        }
      } catch (err) {
        console.error('[SVG] Excel parse failed, falling back:', err);
      }
    }

    // ── Generic SVG path ───────────────────────────────────
    const id = uid('svg');
    try {
      const processedSvg = preprocessSVG(svgString);
      const result = await fabric.loadSVGFromString(processedSvg);
      const objects = result.objects || result;
      const options = result.options || {};
      const validObjects = (Array.isArray(objects) ? objects : []).filter(Boolean);
      if (!validObjects.length) { console.warn('[SVG] No objects parsed'); return null; }

      const group = fabric.util.groupSVGElements(validObjects, options);
      fitGroupToCanvas(group, width, height);

      const svgMode = detectSvgMode(group);
      group.svgMode = svgMode;

      // Normalize strokes and measure path lengths — done AFTER group is fully built
      walkObjects(group, (obj) => {
        const hasFill = isRealFill(obj.fill);
        const hasStroke = isRealStroke(obj.stroke, obj.strokeWidth);
        obj._origFill = hasFill ? obj.fill : null;
        if (svgMode === 'stroke_animation_mode') {
          const dynamicStrokeWidth = Math.max(1.5, Math.min(group.width || 100, group.height || 100) * 0.008);
          if (!hasStroke && !hasFill) obj.set({ stroke: '#333333', strokeWidth: dynamicStrokeWidth });
          else if (!hasStroke && hasFill) obj.set({ stroke: obj.fill, strokeWidth: dynamicStrokeWidth });
        }
        obj.set({ strokeLineCap: 'round', strokeLineJoin: 'round', strokeDashArray: null, strokeDashOffset: 0 });
        // Measure length — use getTotalLength via offscreen for paths, formula for primitives
        if (obj.path) {
          obj._pathLength = calcPathLength(obj); // local coords, no scale
        } else {
          obj._pathLength = getShapeLength(obj);
        }
      });

      group.animId = id; group.animType = 'svg'; group.animName = 'SVG Image';
      c.add(group); c.setActiveObject(group); c.requestRenderAll();
      setSelectedId(id); return id;
    } catch (err) {
      console.error('[SVG] Load failed:', err); return null;
    }
  }, [width, height]);

  const loadRasterImage = useCallback(async (dataUrl) => {
    const c = fabricRef.current; if (!c) return null;
    const id = uid('image');
    try {
      const ImgClass = fabric.FabricImage || fabric.Image;
      const img = await ImgClass.fromURL(dataUrl);
      fitGroupToCanvas(img, width, height, 0.6);
      img.animId = id; img.animType = 'image'; img.animName = 'Image';
      c.add(img); c.setActiveObject(img); c.requestRenderAll();
      setSelectedId(id); return id;
    } catch (err) { console.error('[Image] Load failed:', err); return null; }
  }, [width, height]);

  const removeObject = useCallback((animId) => {
    const c = fabricRef.current; if (!c) return;
    const obj = c.getObjects().find(o => o.animId === animId);
    if (obj) { c.remove(obj); c.requestRenderAll(); }
    if (selectedId === animId) setSelectedId(null);
  }, [selectedId]);

  const getObject = useCallback((animId) => {
    return fabricRef.current?.getObjects().find(o => o.animId === animId) || null;
  }, []);

  const getAllAnimObjects = useCallback(() => {
    return (fabricRef.current?.getObjects() || []).filter(o => o.animId);
  }, []);

  const selectObject = useCallback((animId) => {
    const c = fabricRef.current; if (!c) return;
    if (!animId) { c.discardActiveObject(); c.requestRenderAll(); setSelectedId(null); return; }
    const obj = c.getObjects().find(o => o.animId === animId);
    if (obj) { c.setActiveObject(obj); c.requestRenderAll(); }
    setSelectedId(animId);
  }, []);

  const bringForward = useCallback((animId) => {
    const c = fabricRef.current; if (!c) return;
    const obj = c.getObjects().find(o => o.animId === animId);
    if (obj) { c.bringObjectForward(obj); c.requestRenderAll(); }
  }, []);

  const sendBackward = useCallback((animId) => {
    const c = fabricRef.current; if (!c) return;
    const obj = c.getObjects().find(o => o.animId === animId);
    if (obj) { c.sendObjectBackwards(obj); c.requestRenderAll(); }
  }, []);

  const updateObject = useCallback((animId, props) => {
    const c = fabricRef.current; if (!c) return;
    const obj = c.getObjects().find(o => o.animId === animId);
    if (!obj) return;
    const applyToGroup = (target, key, value) => {
      if (target.type === 'group' && target._objects) {
        target._objects.forEach(child => { if (child[key] !== undefined) child.set(key, value); });
      } else { target.set(key, value); }
    };
    if (props.fill !== undefined) applyToGroup(obj, 'fill', props.fill);
    if (props.stroke !== undefined) {
      applyToGroup(obj, 'stroke', props.stroke);
      if (obj.type === 'group' && obj._objects) {
        obj._objects.forEach(child => { if (child.type === 'polygon') child.set('fill', props.stroke); });
      }
    }
    if (props.strokeWidth !== undefined) applyToGroup(obj, 'strokeWidth', props.strokeWidth);
    if (props.fontSize !== undefined) obj.set('fontSize', props.fontSize);
    if (props.fontFamily !== undefined) obj.set('fontFamily', props.fontFamily);
    if (props.x !== undefined) obj.set('left', props.x);
    if (props.y !== undefined) obj.set('top', props.y);
    if (props.text !== undefined && obj.type === 'textbox') {
      obj.set('text', props.text);
      obj.set('width', Math.max(220, obj.getScaledWidth()));
    }
    if (props.opacity !== undefined) obj.set('opacity', props.opacity);
    c.requestRenderAll();
  }, []);

  return {
    canvasElRef, fabricRef,
    selectedId, setSelectedId: selectObject,
    addText, addRect, addLine, addArrow, addCircle, loadSVG, loadRasterImage,
    removeObject, getObject, getAllAnimObjects,
    onObjectChange, updateObject,
    bringForward, sendBackward,
  };
}

// ─────────────────────────────────────────────────────────────
// UTILITIES
// ─────────────────────────────────────────────────────────────

/** Walk every leaf node of a Fabric object tree */
export function walkObjects(obj, fn) {
  if (obj.type === 'group' || obj._objects) {
    obj._objects.forEach(child => walkObjects(child, fn));
  } else {
    fn(obj);
  }
}

export function isRealFill(fill) {
  return !!fill && fill !== 'transparent' && fill !== 'none' && fill !== '';
}

export function isRealStroke(stroke, strokeWidth) {
  return !!stroke && stroke !== 'transparent' && stroke !== 'none' && (strokeWidth ?? 0) > 0;
}

const normalizePaint = (paint) => {
  if (!paint || typeof paint !== 'string') return null;
  return paint.toLowerCase().replace(/\s+/g, '');
};

function hasMatchingFillAndStroke(obj) {
  const fill = normalizePaint(obj.fill);
  const stroke = normalizePaint(obj.stroke);
  return !!fill && !!stroke && fill === stroke;
}

function detectSvgMode(group) {
  let strokeCount = 0;
  let fillCount = 0;
  let drawableCount = 0;
  let matchingFillStrokeCount = 0;

  walkObjects(group, (obj) => {
    const hasFill = isRealFill(obj.fill);
    const hasStroke = isRealStroke(obj.stroke, obj.strokeWidth);
    if (!hasFill && !hasStroke) return;

    drawableCount++;
    if (hasFill) fillCount++;
    if (hasStroke) strokeCount++;
    if (hasFill && hasStroke && hasMatchingFillAndStroke(obj)) matchingFillStrokeCount++;
  });

  const matchingRatio = drawableCount > 0 ? matchingFillStrokeCount / drawableCount : 0;
  return strokeCount > fillCount * 2 || matchingRatio >= 0.45
    ? 'stroke_animation_mode'
    : 'fill_preserve_mode';
}

/** Scale and center a group/image to fit within a fraction of canvas size */
function fitGroupToCanvas(obj, canvasW, canvasH, fraction = 0.6) {
  const maxW = canvasW * fraction, maxH = canvasH * fraction;
  const curW = (obj.width || 100) * (obj.scaleX || 1);
  const curH = (obj.height || 100) * (obj.scaleY || 1);
  if (curW > maxW || curH > maxH) {
    const s = Math.min(maxW / curW, maxH / curH);
    obj.scale(s);
  }
  obj.set({
    left: canvasW / 2 - (obj.width * obj.scaleX) / 2,
    top: canvasH / 2 - (obj.height * obj.scaleY) / 2,
  });
}

function preprocessSVG(rawSvg) {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawSvg, 'image/svg+xml');
    const svgEl = doc.documentElement;
    if (!svgEl) return rawSvg;
    svgEl.querySelectorAll('foreignObject, image').forEach(el => el.remove());
    svgEl.querySelectorAll('[filter]').forEach(el => el.removeAttribute('filter'));
    const sanitizeStyle = (el) => {
      const s = el.getAttribute('style');
      if (s) el.setAttribute('style', s.split(';').filter(c => c.trim()).join(';'));
    };
    sanitizeStyle(svgEl);
    svgEl.querySelectorAll('*').forEach(sanitizeStyle);
    if (!svgEl.getAttribute('width') || !svgEl.getAttribute('height')) {
      const vb = svgEl.getAttribute('viewBox');
      if (vb) {
        const parts = vb.trim().split(/[\s,]+/);
        if (parts.length >= 4) { svgEl.setAttribute('width', parts[2]); svgEl.setAttribute('height', parts[3]); }
      }
    }
    return new XMLSerializer().serializeToString(svgEl);
  } catch (e) {
    console.error('[SVG-PREPROCESS] Error:', e);
    return rawSvg;
  }
}
