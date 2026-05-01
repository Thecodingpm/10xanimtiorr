import { useRef, useEffect, useCallback, useState } from 'react';
import * as fabric from 'fabric';

fabric.Object.prototype.objectCaching = false;

let _counter = 0;
const uid = (p) => `${p}-${Date.now()}-${++_counter}`;

/**
 * Calculate path length via offscreen SVG
 */
export function calcPathLength(fabricPath) {
  if (!fabricPath.path) return 300;
  try {
    const d = fabricPath.path.map(s => s.join(' ')).join(' ');
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
    svg.style.cssText = 'position:absolute;visibility:hidden;width:0;height:0';
    document.body.appendChild(svg);
    const len = p.getTotalLength();
    document.body.removeChild(svg);
    return len;
  } catch { return 300; }
}

/**
 * Calculate the true length of an SVG path string via offscreen DOM
 */
function calcRawPathLength(dString) {
  try {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', dString);
    svg.appendChild(p);
    svg.style.cssText = 'position:absolute;visibility:hidden;width:0;height:0';
    document.body.appendChild(svg);
    const len = p.getTotalLength();
    document.body.removeChild(svg);
    return len || 300;
  } catch { return 300; }
}

/**
 * Parse a transform="translate(x,y) scale(sx,sy) rotate(a)" string
 * Returns { tx, ty, sx, sy }
 */
function parseTransform(transformStr) {
  if (!transformStr) return { tx: 0, ty: 0, sx: 1, sy: 1 };
  let tx = 0, ty = 0, sx = 1, sy = 1;

  const translate = transformStr.match(/translate\(\s*([-\d.]+)[,\s]+([-\d.]+)\s*\)/);
  if (translate) { tx = parseFloat(translate[1]); ty = parseFloat(translate[2]); }

  const scale = transformStr.match(/scale\(\s*([-\d.]+)(?:[,\s]+([-\d.]+))?\s*\)/);
  if (scale) {
    sx = parseFloat(scale[1]);
    sy = scale[2] !== undefined ? parseFloat(scale[2]) : sx;
  }

  const matrix = transformStr.match(/matrix\(\s*([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)\s*\)/);
  if (matrix) {
    sx = parseFloat(matrix[1]);
    sy = parseFloat(matrix[4]);
    tx = parseFloat(matrix[5]);
    ty = parseFloat(matrix[6]);
  }

  return { tx, ty, sx, sy };
}

/**
 * Accumulate transforms walking up the DOM tree to a root element
 */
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

/**
 * Detect whether an SVG looks like an Excel/Office chart export
 * Heuristics: many rects with fill but no stroke, nested g[transform], office namespace
 */
function detectExcelSVG(doc) {
  const svgEl = doc.documentElement;

  // Office namespace is a strong signal
  const hasOfficeNS = svgEl.getAttribute('xmlns:mc') ||
    svgEl.getAttribute('xmlns:r') ||
    [...svgEl.attributes].some(a => a.value.includes('schemas.microsoft') || a.value.includes('schemas.openxmlformats'));
  if (hasOfficeNS) return true;

  // Many rects that look like bars (tall/narrow or wide/short)
  const rects = [...doc.querySelectorAll('rect')];
  if (rects.length >= 3) {
    const barLike = rects.filter(r => {
      const w = parseFloat(r.getAttribute('width') || 0);
      const h = parseFloat(r.getAttribute('height') || 0);
      const fill = r.getAttribute('fill');
      // Has a fill color (not white/none) and non-trivial size
      return fill && fill !== 'none' && fill !== '#ffffff' && fill !== 'white' && w > 2 && h > 2;
    });
    if (barLike.length >= 3) return true;
  }

  // Polylines alone are not enough for Excel detection, require multiple line/path series
  const polylines = [...doc.querySelectorAll('polyline')];
  const paths = [...doc.querySelectorAll('path')];
  if (polylines.length >= 2 && paths.length >= 2) {
      // Possible complex chart, but check for grid lines
      const lines = [...doc.querySelectorAll('line')];
      if (lines.length >= 3) return true;
  }

  return false;
}

/**
 * Parse Excel SVG and return structured chart data
 * Returns { type, elements, viewBox, originalWidth, originalHeight }
 * elements: array of { kind, fabricProps, _pathLength }
 */
function parseExcelSVGToElements(svgString) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgString, 'image/svg+xml');
  const svgEl = doc.documentElement;

  // Get viewBox / dimensions
  const vbAttr = svgEl.getAttribute('viewBox');
  let vbX = 0, vbY = 0, vbW = 800, vbH = 600;
  if (vbAttr) {
    const parts = vbAttr.trim().split(/[\s,]+/).map(Number);
    if (parts.length >= 4) { [vbX, vbY, vbW, vbH] = parts; }
  }
  const originalWidth = parseFloat(svgEl.getAttribute('width')) || vbW;
  const originalHeight = parseFloat(svgEl.getAttribute('height')) || vbH;

  const elements = [];

  // ── Helper: resolve fill/stroke with inheritance ──
  const resolveAttr = (el, attr, fallback = null) => {
    let current = el;
    while (current && current !== svgEl.parentElement) {
      const val = current.getAttribute(attr) || (current.style && current.style[attr]);
      if (val && val !== 'inherit') return val;
      current = current.parentElement;
    }
    return fallback;
  };

  // ── Rects → bars or background elements ──
  const allRects = [...doc.querySelectorAll('rect')];
  allRects.forEach(r => {
    const rawX = parseFloat(r.getAttribute('x') || 0);
    const rawY = parseFloat(r.getAttribute('y') || 0);
    const rawW = parseFloat(r.getAttribute('width') || 0);
    const rawH = parseFloat(r.getAttribute('height') || 0);
    if (rawW < 1 || rawH < 1) return; // skip degenerate rects

    const acc = getAccumulatedTransform(r, svgEl);
    const x = acc.tx + acc.sx * rawX;
    const y = acc.ty + acc.sy * rawY;
    const w = acc.sx * rawW;
    const h = acc.sy * rawH;

    const fill = resolveAttr(r, 'fill', 'transparent');
    const stroke = resolveAttr(r, 'stroke', 'none');
    const strokeWidth = parseFloat(resolveAttr(r, 'stroke-width', '0') || 0);
    const rx = parseFloat(r.getAttribute('rx') || 0);

    // Skip ONLY truly invisible elements (opacity 0 or display none)
    const opacity = resolveAttr(r, 'opacity', '1');
    const display = resolveAttr(r, 'display', 'inline');
    if (opacity === '0' || display === 'none') return;

    const perimeter = 2 * (w + h);

    elements.push({
      kind: 'rect',
      fabricProps: {
        left: x - vbX,
        top: y - vbY,
        width: w,
        height: h,
        fill: fill === 'none' ? 'transparent' : fill,
        stroke: stroke === 'none' ? '#333333' : stroke,
        strokeWidth: Math.max(strokeWidth, 1.5),
        rx, ry: rx,
        strokeDashArray: null,
        strokeDashOffset: 0,
        selectable: false,
      },
      _pathLength: perimeter,
      _origFill: fill === 'none' ? 'transparent' : fill,
    });
  });

  // ── Lines → axes, gridlines ──
  const allLines = [...doc.querySelectorAll('line')];
  allLines.forEach(l => {
    const acc = getAccumulatedTransform(l, svgEl);
    const x1 = acc.tx + acc.sx * parseFloat(l.getAttribute('x1') || 0);
    const y1 = acc.ty + acc.sy * parseFloat(l.getAttribute('y1') || 0);
    const x2 = acc.tx + acc.sx * parseFloat(l.getAttribute('x2') || 0);
    const y2 = acc.ty + acc.sy * parseFloat(l.getAttribute('y2') || 0);

    const stroke = resolveAttr(l, 'stroke', '#333333');
    if (stroke === 'none' || stroke === 'transparent') return;

    const strokeWidth = parseFloat(resolveAttr(l, 'stroke-width', '1') || 1);
    const len = Math.sqrt(Math.pow(x2 - x1, 2) + Math.pow(y2 - y1, 2));
    if (len < 2) return;

    elements.push({
      kind: 'line',
      fabricProps: {
        x1: x1 - vbX, y1: y1 - vbY,
        x2: x2 - vbX, y2: y2 - vbY,
        stroke,
        strokeWidth: Math.max(strokeWidth, 1),
        strokeLineCap: 'round',
        strokeDashArray: null,
        strokeDashOffset: 0,
        selectable: false,
      },
      _pathLength: len,
    });
  });

  // ── Polylines → line charts ──
  const allPolylines = [...doc.querySelectorAll('polyline')];
  allPolylines.forEach(pl => {
    const pointsAttr = pl.getAttribute('points');
    if (!pointsAttr) return;

    const acc = getAccumulatedTransform(pl, svgEl);
    const nums = pointsAttr.trim().split(/[\s,]+/).map(Number);
    const points = [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
      points.push({
        x: acc.tx + acc.sx * nums[i] - vbX,
        y: acc.ty + acc.sy * nums[i + 1] - vbY,
      });
    }
    if (points.length < 2) return;

    const stroke = resolveAttr(pl, 'stroke', '#6366f1');
    if (stroke === 'none') return;
    const fill = resolveAttr(pl, 'fill', 'none');
    const strokeWidth = parseFloat(resolveAttr(pl, 'stroke-width', '2') || 2);

    // Calculate total length
    let len = 0;
    for (let i = 1; i < points.length; i++) {
      len += Math.sqrt(Math.pow(points[i].x - points[i - 1].x, 2) + Math.pow(points[i].y - points[i - 1].y, 2));
    }

    elements.push({
      kind: 'polyline',
      fabricProps: {
        points,
        stroke,
        strokeWidth: Math.max(strokeWidth, 1.5),
        fill: fill === 'none' ? 'transparent' : fill,
        strokeLineCap: 'round',
        strokeLineJoin: 'round',
        strokeDashArray: null,
        strokeDashOffset: 0,
        selectable: false,
      },
      _pathLength: len,
    });
  });

  // ── Paths → complex shapes (pie slices, area charts) ──
  const allPaths = [...doc.querySelectorAll('path')];
  allPaths.forEach(p => {
    const d = p.getAttribute('d');
    if (!d || d.trim() === '') return;

    const acc = getAccumulatedTransform(p, svgEl);
    const stroke = resolveAttr(p, 'stroke', 'none');
    const fill = resolveAttr(p, 'fill', 'none');
    const strokeWidth = parseFloat(resolveAttr(p, 'stroke-width', '1') || 1);

    if ((stroke === 'none' || stroke === 'transparent') &&
      (fill === 'none' || fill === 'transparent')) return;

    const len = calcRawPathLength(d);
    if (len < 5) return;

    // Build Fabric path — apply accumulated transform as left/top offset
    elements.push({
      kind: 'path',
      dString: d,
      fabricProps: {
        left: (acc.tx - vbX),
        top: (acc.ty - vbY),
        scaleX: acc.sx,
        scaleY: acc.sy,
        fill: fill === 'none' ? 'transparent' : fill,
        stroke: stroke === 'none' ? (fill !== 'none' && fill !== 'transparent' ? fill : '#333333') : stroke,
        strokeWidth: Math.max(strokeWidth, 1.5),
        strokeDashArray: null,
        strokeDashOffset: 0,
        selectable: false,
      },
      _origFill: fill === 'none' ? 'transparent' : fill,
      _pathLength: len,
    });
  });

  // ── Text elements → labels ──
  const allTexts = [...doc.querySelectorAll('text')];
  allTexts.forEach(t => {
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
        top: acc.ty + acc.sy * rawY - vbY - fontSize, // SVG y is baseline
        fontSize: Math.max(fontSize * acc.sy, 9),
        fill: fill === 'none' ? '#333333' : fill,
        fontFamily: 'Manrope, Arial, sans-serif',
        selectable: false,
        text: content,
      },
      _pathLength: 0,
    });
  });

  return {
    elements,
    viewBox: { x: vbX, y: vbY, w: vbW, h: vbH },
    originalWidth,
    originalHeight,
  };
}

/**
 * Build Fabric objects from parsed Excel elements and add them to canvas as a group
 * Returns animId of the group
 */
async function buildFabricGroupFromElements(elements, canvas, vbW, vbH, canvasWidth, canvasHeight) {
  const fabricObjects = [];

  for (const el of elements) {
    try {
      let obj = null;

      if (el.kind === 'rect') {
        obj = new fabric.Rect({
          ...el.fabricProps,
          originX: 'left', originY: 'top',
        });
      } else if (el.kind === 'line') {
        obj = new fabric.Line(
          [el.fabricProps.x1, el.fabricProps.y1, el.fabricProps.x2, el.fabricProps.y2],
          {
            stroke: el.fabricProps.stroke,
            strokeWidth: el.fabricProps.strokeWidth,
            strokeLineCap: el.fabricProps.strokeLineCap,
            strokeDashArray: null,
            strokeDashOffset: 0,
            selectable: false,
          }
        );
      } else if (el.kind === 'polyline') {
        obj = new fabric.Polyline(el.fabricProps.points, {
          stroke: el.fabricProps.stroke,
          strokeWidth: el.fabricProps.strokeWidth,
          fill: el.fabricProps.fill,
          strokeLineCap: el.fabricProps.strokeLineCap,
          strokeLineJoin: el.fabricProps.strokeLineJoin,
          strokeDashArray: null,
          strokeDashOffset: 0,
          selectable: false,
        });
      } else if (el.kind === 'path') {
        obj = new fabric.Path(el.dString, {
          ...el.fabricProps,
          originX: 'left', originY: 'top',
        });
      } else if (el.kind === 'text') {
        obj = new fabric.Text(el.fabricProps.text, {
          left: el.fabricProps.left,
          top: el.fabricProps.top,
          fontSize: el.fabricProps.fontSize,
          fill: el.fabricProps.fill,
          fontFamily: el.fabricProps.fontFamily,
          selectable: false,
        });
      }

      if (obj) {
        // Attach metadata for animation engine
        obj._pathLength = el._pathLength;
        obj._origFill = el._origFill || null;
        fabricObjects.push(obj);
      }
    } catch (err) {
      console.warn('Failed to build fabric object for element:', el.kind, err);
    }
  }

  if (!fabricObjects.length) return null;

  // Scale group to fit canvas
  const group = new fabric.Group(fabricObjects, {
    originX: 'left', originY: 'top',
  });

  const maxW = canvasWidth * 0.75;
  const maxH = canvasHeight * 0.75;
  const scaleX = maxW / (group.width || vbW);
  const scaleY = maxH / (group.height || vbH);
  const scale = Math.min(scaleX, scaleY, 1);
  group.scale(scale);
  group.set({
    left: canvasWidth / 2 - (group.width * group.scaleX) / 2,
    top: canvasHeight / 2 - (group.height * group.scaleY) / 2,
  });

  return group;
}

/**
 * Core Fabric.js canvas hook
 */
export function useFabricCanvas({ width = 1280, height = 720, bgColor = '#ffffff' } = {}) {
  const canvasElRef = useRef(null);
  const fabricRef = useRef(null);
  const [selectedId, setSelectedId] = useState(null);
  const onChangeRef = useRef(null);

  // Init canvas
  useEffect(() => {
    if (!canvasElRef.current || fabricRef.current) return;
    const canvas = new fabric.Canvas(canvasElRef.current, {
      width, height,
      backgroundColor: bgColor,
      selection: true,
      preserveObjectStacking: true,
    });

    canvas.on('selection:created', (e) => {
      const o = e.selected?.[0];
      if (o?.animId) setSelectedId(o.animId);
    });
    canvas.on('selection:updated', (e) => {
      const o = e.selected?.[0];
      if (o?.animId) setSelectedId(o.animId);
    });
    canvas.on('selection:cleared', () => setSelectedId(null));
    canvas.on('object:modified', (e) => {
      const o = e.target;
      if (o?.animId && onChangeRef.current) {
        onChangeRef.current(o.animId, {
          x: Math.round(o.left), y: Math.round(o.top),
          scaleX: o.scaleX, scaleY: o.scaleY,
          angle: Math.round(o.angle),
        });
      }
    });

    fabricRef.current = canvas;
    return () => { canvas.dispose(); fabricRef.current = null; };
  }, []); // eslint-disable-line

  // Bg color sync
  useEffect(() => {
    if (!fabricRef.current) return;
    fabricRef.current.backgroundColor = bgColor;
    fabricRef.current.requestRenderAll();
  }, [bgColor]);

  const onObjectChange = useCallback((cb) => { onChangeRef.current = cb; }, []);

  // ── Add Text ──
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
    setSelectedId(id);
    return id;
  }, [width, height]);

  // ── Add Rectangle ──
  const addRect = useCallback((opts = {}) => {
    const c = fabricRef.current; if (!c) return null;
    const id = uid('rect');
    const obj = new fabric.Rect({
      left: opts.x ?? width / 2 - 75, top: opts.y ?? height / 2 - 50,
      width: 150, height: 100, fill: 'transparent',
      stroke: opts.stroke ?? '#6366f1', strokeWidth: opts.strokeWidth ?? 3,
      strokeLineCap: 'round', strokeLineJoin: 'round',
      rx: 4, ry: 4,
    });
    obj.animId = id; obj.animType = 'shape'; obj.animName = 'Rectangle';
    c.add(obj); c.setActiveObject(obj); c.requestRenderAll();
    setSelectedId(id);
    return id;
  }, [width, height]);

  // ── Add Circle ──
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
    setSelectedId(id);
    return id;
  }, [width, height]);

  // ── Add Line ──
  const addLine = useCallback((opts = {}) => {
    const c = fabricRef.current; if (!c) return null;
    const id = uid('line');
    const obj = new fabric.Line(
      [width / 2 - 100, height / 2, width / 2 + 100, height / 2],
      { stroke: opts.stroke ?? '#6366f1', strokeWidth: opts.strokeWidth ?? 3, strokeLineCap: 'round' }
    );
    obj.animId = id; obj.animType = 'shape'; obj.animName = 'Line';
    c.add(obj); c.setActiveObject(obj); c.requestRenderAll();
    setSelectedId(id);
    return id;
  }, [width, height]);

  // ── Add Arrow ──
  const addArrow = useCallback((opts = {}) => {
    const c = fabricRef.current; if (!c) return null;
    const id = uid('arrow');
    const x1 = width / 2 - 100, y1 = height / 2, x2 = width / 2 + 100, y2 = height / 2;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const headLen = 16;
    const line = new fabric.Line([x1, y1, x2, y2], {
      stroke: opts.stroke ?? '#6366f1', strokeWidth: 3, strokeLineCap: 'round', strokeLineJoin: 'round',
    });
    const head = new fabric.Polygon([
      { x: 0, y: 0 },
      { x: -headLen, y: headLen / 2 },
      { x: -headLen, y: -headLen / 2 },
    ], {
      left: x2, top: y2,
      fill: opts.stroke ?? '#6366f1',
      angle: (angle * 180) / Math.PI,
      originX: 'center', originY: 'center',
    });
    const group = new fabric.Group([line, head], { left: x1, top: y1 - 10 });
    group.animId = id; group.animType = 'shape'; group.animName = 'Arrow';
    c.add(group); c.setActiveObject(group); c.requestRenderAll();
    setSelectedId(id);
    return id;
  }, [width, height]);

  // ── Load SVG (auto-detects Excel charts and uses parse-and-redraw pipeline) ──
  const loadSVG = useCallback(async (svgString) => {
    const c = fabricRef.current; if (!c) return null;

    // ── Parse the SVG doc once for detection ──
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgString, 'image/svg+xml');
    const isExcel = detectExcelSVG(doc);
    console.log('[SVG-DEBUG] detectExcelSVG result:', isExcel);
    console.log('[SVG-DEBUG] SVG snippet (first 400 chars):', svgString.substring(0, 400));

    // ── Excel/chart SVG path: parse elements → build Fabric primitives → group ──
    if (isExcel) {
      const id = uid('svg');
      try {
        const parsed = parseExcelSVGToElements(svgString);
        console.log('[SVG-DEBUG] Excel path — elements parsed:', parsed.elements.length,
          parsed.elements.map(e => e.kind));
        if (!parsed.elements.length) {
          console.warn('Excel SVG parse returned no elements, falling back to generic loader');
          // Fall through to generic loader below
        } else {
          const group = await buildFabricGroupFromElements(
            parsed.elements, c,
            parsed.viewBox.w, parsed.viewBox.h,
            width, height
          );
          if (!group) return null;

          // Tag every child with _pathLength and _origFill for animation engine
          group._objects.forEach((obj, i) => {
            const el = parsed.elements[i];
            if (!el) return;
            obj._pathLength = el._pathLength || 0;
            obj._origFill = el._origFill || null;
            // Start with fill hidden so draw animation can reveal it
            if (obj._origFill && obj._origFill !== 'transparent') {
              obj.set({ fill: 'transparent' });
            }
            // Ensure visible stroke for animation
            if (!obj.stroke || obj.stroke === 'none' || obj.stroke === '') {
              obj.set({ stroke: obj._origFill || '#333333' });
            }
            if (!obj.strokeWidth || obj.strokeWidth < 1) {
              obj.set({ strokeWidth: 1.5 });
            }
            // Start dashes clean — animation engine will set them
            obj.set({ strokeDashArray: null, strokeDashOffset: 0 });
          });

          group.animId = id;
          group.animType = 'svg';
          group.animName = 'Chart';
          group._isExcelChart = true;
          group.svgMode = 'chart_mode';

          c.add(group);
          c.setActiveObject(group);
          c.requestRenderAll();
          setSelectedId(id);
          return id;
        }
      } catch (err) {
        console.error('Excel SVG parse-and-redraw failed:', err);
        // Fall through to generic loader
      }
    }

    // ── Generic SVG path (non-Excel) ──
    const id = uid('svg');
    try {
      const preprocessSVG = (rawSvg) => {
        try {
          const parser2 = new DOMParser();
          const doc2 = parser2.parseFromString(rawSvg, 'image/svg+xml');
          const svgEl = doc2.documentElement;
          if (!svgEl) {
            console.error('[SVG-PREPROCESS] No documentElement found in parsed SVG');
            return rawSvg;
          }

          svgEl.querySelectorAll('foreignObject').forEach(el => el.remove());
          svgEl.querySelectorAll('image').forEach(el => el.remove());
          svgEl.querySelectorAll('[filter]').forEach(el => el.removeAttribute('filter'));

          // Fabric's parser crashes on whitespace-only chunks between semicolons.
          // We safely remove them by splitting, filtering empty strings, and joining back.
          // This preserves valid CSS and base64 strings!
          const sanitizeStyleAttr = (el) => {
            if (!el.hasAttribute('style')) return;
            const styleAttr = el.getAttribute('style');
            if (styleAttr) {
              const safeStyle = styleAttr.split(';')
                .filter(chunk => chunk.trim() !== '')
                .join(';');
              el.setAttribute('style', safeStyle);
            }
          };
          
          // Apply to root and all elements to guarantee nothing is missed
          sanitizeStyleAttr(svgEl);
          svgEl.querySelectorAll('*').forEach(sanitizeStyleAttr);

          if (!svgEl.getAttribute('width') || !svgEl.getAttribute('height')) {
            const vb = svgEl.getAttribute('viewBox');
            if (vb) {
              const parts = vb.trim().split(/[\s,]+/);
              if (parts.length >= 4) {
                svgEl.setAttribute('width', parts[2]);
                svgEl.setAttribute('height', parts[3]);
              }
            }
          }
          return new XMLSerializer().serializeToString(svgEl);
        } catch (e) {
          console.error('[SVG-PREPROCESS] CRITICAL ERROR during preprocessing:', e);
          return rawSvg; 
        }
      };

      const processedSvg = preprocessSVG(svgString);
      const result = await fabric.loadSVGFromString(processedSvg);
      const objects = result.objects || result;
      const options = result.options || {};
      const validObjects = (Array.isArray(objects) ? objects : []).filter(Boolean);
      console.log('[SVG-DEBUG] Generic path — Fabric.js parsed', validObjects.length, 'objects');
      console.log('[SVG-DEBUG] Object types:', validObjects.map(o => o?.type));
      if (!validObjects.length) {
        console.warn('[SVG-DEBUG] SVG parse returned no objects — SVG may be too complex for Fabric.js');
        return null;
      }

      const group = fabric.util.groupSVGElements(validObjects, options);
      group.set({
        left: width / 2 - (group.width * group.scaleX) / 2,
        top: height / 2 - (group.height * group.scaleY) / 2,
      });
      const maxW = width * 0.6, maxH = height * 0.6;
      if (group.width * group.scaleX > maxW || group.height * group.scaleY > maxH) {
        const s = Math.min(maxW / (group.width * group.scaleX), maxH / (group.height * group.scaleY));
        group.scale(s);
      }

      // --- Mode Detection ---
      let strokeCount = 0;
      let fillCount = 0;
      const countModes = (obj) => {
        if (obj.type === 'group' || obj._objects) {
          obj._objects.forEach(countModes);
        } else if (obj.path || ['line', 'rect', 'circle', 'polygon', 'polyline', 'ellipse'].includes(obj.type)) {
           const hasFill = obj.fill && obj.fill !== 'transparent' && obj.fill !== 'none' && obj.fill !== '';
           const hasStroke = obj.stroke && obj.stroke !== 'transparent' && obj.stroke !== 'none' && obj.strokeWidth > 0;
           if (hasFill) fillCount++;
           if (hasStroke) strokeCount++;
        }
      };
      countModes(group);
      
      // If strokes are dominant (at least 2x fills), assume stroke animation mode, else preserve fills
      const svgMode = (strokeCount > fillCount * 2) ? 'stroke_animation_mode' : 'fill_preserve_mode';
      console.log(`[SVG-MODE] Detected mode: ${svgMode} (Strokes: ${strokeCount}, Fills: ${fillCount})`);
      group.svgMode = svgMode;

      const normalizeSVG = (obj, depth = 0) => {
        if (obj.type === 'group' || obj._objects) {
          obj._objects.forEach(child => normalizeSVG(child, depth + 1));
        } else if (obj.path || ['line', 'rect', 'circle', 'polygon', 'polyline', 'ellipse'].includes(obj.type)) {
          // Never rewrite valid fills!
          const hasFill = obj.fill && obj.fill !== 'transparent' && obj.fill !== 'none' && obj.fill !== '';
          const hasStroke = obj.stroke && obj.stroke !== 'transparent' && obj.stroke !== 'none' && obj.strokeWidth > 0;
          
          if (svgMode === 'stroke_animation_mode') {
             const dynamicStrokeWidth = Math.max(1.5, Math.min(group.width || 100, group.height || 100) * 0.008);
             // In stroke mode, if it lacks both fill and stroke, or it's fill-only, give it a stroke so it draws
             if (!hasStroke && !hasFill) {
                obj.set({ stroke: '#333333', strokeWidth: dynamicStrokeWidth });
             } else if (!hasStroke && hasFill) {
                obj.set({ stroke: obj.fill, strokeWidth: dynamicStrokeWidth });
             }
          }

          // Force smooth rounded caps/joins for professional VideoScribe look
          obj.set({ strokeLineCap: 'round', strokeLineJoin: 'round' });

          // Reset dash arrays so animation engine starts clean
          obj._origStrokeDashArray = obj.strokeDashArray ? [...obj.strokeDashArray] : null;
          obj.set({ strokeDashArray: null, strokeDashOffset: 0 });
        }
      };
      normalizeSVG(group);

      // strokeDashArray lives in LOCAL (element) coordinate space.
      // Fabric.js scales it automatically when rendering the parent group,
      // so we must NOT multiply by the group/parent scale here.
      const updatePathLengths = (obj) => {
        if (obj.type === 'group' || obj._objects) {
          obj._objects.forEach(child => updatePathLengths(child));
        } else if (obj.path) {
          obj._pathLength = calcPathLength(obj);
          console.log('[SVG-DEBUG] _pathLength (path):', obj._pathLength, 'type:', obj.type);
        } else {
          const t = obj.type;
          let len = 300;
          if (t === 'rect') len = 2 * ((obj.width || 100) + (obj.height || 100));
          else if (t === 'circle') len = 2 * Math.PI * (obj.radius || 50);
          else if (t === 'ellipse') len = Math.PI * ((obj.rx || 50) + (obj.ry || 30));
          else if (t === 'line') {
            len = Math.sqrt(
              Math.pow((obj.x2 || 0) - (obj.x1 || 0), 2) +
              Math.pow((obj.y2 || 0) - (obj.y1 || 0), 2)
            );
          } else if (t === 'polygon' || t === 'polyline') {
            const pts = obj.points || [];
            len = 0;
            for (let i = 1; i < pts.length; i++) {
              len += Math.sqrt(
                Math.pow(pts[i].x - pts[i - 1].x, 2) +
                Math.pow(pts[i].y - pts[i - 1].y, 2)
              );
            }
            if (!len) len = 300;
          }
          obj._pathLength = len;
          console.log('[SVG-DEBUG] _pathLength (shape):', obj._pathLength, 'type:', obj.type);
        }
      };
      updatePathLengths(group);
      console.log('[SVG-DEBUG] group scaleX:', group.scaleX, 'scaleY:', group.scaleY,
        'width:', group.width, 'height:', group.height);

      group.animId = id; group.animType = 'svg'; group.animName = 'SVG Image';
      c.add(group); c.setActiveObject(group); c.requestRenderAll();
      setSelectedId(id);
      return id;
    } catch (err) {
      console.error('SVG load failed:', err);
      return null;
    }
  }, [width, height]);

  // ── Load Raster Image ──
  const loadRasterImage = useCallback(async (dataUrl) => {
    const c = fabricRef.current; if (!c) return null;
    const id = uid('image');
    try {
      const ImgClass = fabric.FabricImage || fabric.Image;
      const img = await ImgClass.fromURL(dataUrl);
      const maxW = width * 0.6, maxH = height * 0.6;
      if (img.width * img.scaleX > maxW || img.height * img.scaleY > maxH) {
        const s = Math.min(maxW / (img.width * img.scaleX), maxH / (img.height * img.scaleY));
        img.scale(s);
      }
      img.set({
        left: width / 2 - (img.width * img.scaleX) / 2,
        top: height / 2 - (img.height * img.scaleY) / 2,
      });
      img.animId = id; img.animType = 'image'; img.animName = 'Image';
      c.add(img); c.setActiveObject(img); c.requestRenderAll();
      setSelectedId(id);
      return id;
    } catch (err) {
      console.error('Image load failed:', err);
      return null;
    }
  }, [width, height]);

  // ── Remove Object ──
  const removeObject = useCallback((animId) => {
    const c = fabricRef.current; if (!c) return;
    const obj = c.getObjects().find(o => o.animId === animId);
    if (obj) { c.remove(obj); c.requestRenderAll(); }
    if (selectedId === animId) setSelectedId(null);
  }, [selectedId]);

  // ── Get Object ──
  const getObject = useCallback((animId) => {
    return fabricRef.current?.getObjects().find(o => o.animId === animId) || null;
  }, []);

  // ── Get All Objects ──
  const getAllAnimObjects = useCallback(() => {
    return (fabricRef.current?.getObjects() || []).filter(o => o.animId);
  }, []);

  // ── Select ──
  const selectObject = useCallback((animId) => {
    const c = fabricRef.current; if (!c) return;
    if (!animId) { c.discardActiveObject(); c.requestRenderAll(); setSelectedId(null); return; }
    const obj = c.getObjects().find(o => o.animId === animId);
    if (obj) { c.setActiveObject(obj); c.requestRenderAll(); }
    setSelectedId(animId);
  }, []);

  // ── Layer operations ──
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

  // ── Update object props ──
  const updateObject = useCallback((animId, props) => {
    const c = fabricRef.current; if (!c) return;
    const obj = c.getObjects().find(o => o.animId === animId);
    if (!obj) return;

    if (props.fill !== undefined) {
      if (obj.type === 'group' && obj._objects) {
        obj._objects.forEach(child => {
          if (child.fill !== undefined) child.set('fill', props.fill);
        });
      } else {
        obj.set('fill', props.fill);
      }
    }

    if (props.stroke !== undefined) {
      if (obj.type === 'group' && obj._objects) {
        obj._objects.forEach(child => {
          if (child.stroke !== undefined) child.set('stroke', props.stroke);
          if (child.type === 'polygon') child.set('fill', props.stroke);
        });
      } else {
        obj.set('stroke', props.stroke);
      }
    }

    if (props.strokeWidth !== undefined) {
      if (obj.type === 'group' && obj._objects) {
        obj._objects.forEach(child => {
          if (child.strokeWidth !== undefined) child.set('strokeWidth', props.strokeWidth);
        });
      } else {
        obj.set('strokeWidth', props.strokeWidth);
      }
    }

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