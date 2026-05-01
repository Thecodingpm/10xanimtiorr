import { useRef, useCallback, useState, useEffect } from 'react';
import { gsap } from 'gsap';
import { calcPathLength } from '../canvas/useFabricCanvas';
import { useHandOverlay } from './useHandOverlay';
import { buildDrawSchedule, getOrderedDrawablePaths } from './drawSchedule';

// ─────────────────────────────────────────────────────────────
// MISSING HELPERS
// ─────────────────────────────────────────────────────────────

export const getShapeLength = (obj) => {
  if (obj._pathLength !== undefined) return obj._pathLength;
  if (typeof calcPathLength === 'function') {
    const len = calcPathLength(obj);
    if (len) return len;
  }
  return 100;
};

export const walkObjects = (obj, fn) => {
  fn(obj);
  if (obj.type === 'group' || obj._objects) {
    obj._objects.forEach(c => walkObjects(c, fn));
  }
};

export const isRealFill = (fill) => {
  if (!fill) return false;
  if (typeof fill === 'string') {
    const lower = fill.toLowerCase().trim();
    if (lower === 'transparent' || lower === 'none' || lower === '') return false;
  }
  return true;
};

export const isRealStroke = (stroke, strokeWidth) => {
  if (!stroke || !strokeWidth || strokeWidth <= 0) return false;
  if (typeof stroke === 'string') {
    const lower = stroke.toLowerCase().trim();
    if (lower === 'transparent' || lower === 'none' || lower === '') return false;
  }
  return true;
};

// ─────────────────────────────────────────────────────────────
// PATH HELPERS
// ─────────────────────────────────────────────────────────────

export const getDrawablePaths = (fabricObj) => getOrderedDrawablePaths(fabricObj);

export const getNonPaths = (fabricObj) => {
  const items = [];
  const collect = (obj) => {
    if (obj.type === 'group' || obj._objects) {
      obj._objects.forEach(collect);
    } else if (!obj.path && !['line', 'rect', 'circle', 'polygon', 'polyline', 'ellipse'].includes(obj.type)) {
      items.push(obj);
    }
  };
  collect(fabricObj);
  return items;
};

const isNeutralFill = (fill) => {
  if (!isRealFill(fill) || typeof fill !== 'string') return false;

  const normalized = fill.toLowerCase().replace(/\s+/g, '');
  return normalized === '#fff' ||
    normalized === '#ffffff' ||
    normalized === 'white' ||
    normalized === 'rgb(255,255,255)' ||
    normalized === 'rgba(255,255,255,1)' ||
    normalized === 'rgba(255,255,255,1.0)';
};

const TRANSPARENT_FILL = 'rgba(0,0,0,0)';

const buildTextRevealText = (text, visibleCount) => {
  const source = typeof text === 'string' ? text : `${text ?? ''}`;
  const clampedCount = Math.max(0, Math.min(source.length, visibleCount));
  if (clampedCount >= source.length) return source;
  return source.slice(0, clampedCount) + source.slice(clampedCount).replace(/[^\n]/g, ' ');
};

const getRestorableText = (obj) => {
  if (typeof obj?._drawOriginalText === 'string') return obj._drawOriginalText;
  return typeof obj?.text === 'string' ? obj.text : `${obj?.text ?? ''}`;
};

const getRestorableFill = (child) => {
  if (isRealFill(child?._drawOriginalFill)) return child._drawOriginalFill;
  if (isRealFill(child?._origFill)) return child._origFill;
  return isRealFill(child?.fill) ? child.fill : null;
};

const hideFillForDraw = (child) => {
  const fill = getRestorableFill(child);
  if (!fill) {
    child._drawOriginalFill = null;
    return null;
  }
  child._drawOriginalFill = fill;
  child.set({ fill: TRANSPARENT_FILL });
  return fill;
};

const primeSvgDrawState = (obj) => {
  const paths = getDrawablePaths(obj);
  obj._noDrawPaths = paths.length === 0;

  paths.forEach((child) => {
    const len = child._pathLength || 100;
    const hasStroke = isRealStroke(child.stroke, child.strokeWidth);
    const fill = getRestorableFill(child);
    const hasFill = isRealFill(fill);

    if (hasStroke) {
      child.set({ strokeDashArray: [len, len], strokeDashOffset: len, opacity: 1 });
      if (hasFill) hideFillForDraw(child);
    } else if (hasFill) {
      child._drawOriginalFill = fill;
      child.set({ opacity: 0 });
    } else {
      child._drawOriginalFill = null;
      child.set({ opacity: 0 });
    }
  });

  getNonPaths(obj).forEach((child) => child.set({ opacity: 0 }));
  return paths;
};

const primeTextDrawState = (obj) => {
  const fullText = getRestorableText(obj);
  obj._drawOriginalText = fullText;
  obj.set({ text: buildTextRevealText(fullText, 0) });
  return fullText;
};

// ─────────────────────────────────────────────────────────────
// SHARED DRAW ANIMATION BUILDER
// FIX: Single path for both buildTimeline and animateObject.
// FIX: Fill restoration uses opacity tween, not color string tween.
//      GSAP cannot reliably tween between named colors and 'transparent'.
// ─────────────────────────────────────────────────────────────

/**
 * Add draw-in tweens for a single SVG/shape object to a GSAP timeline.
 * @param {gsap.core.Timeline} tl
 * @param {fabric.Object} obj
 * @param {string} itemType  'svg' | 'shape'
 * @param {number} startTime  absolute timeline position in seconds
 * @param {number} duration   total draw duration in seconds
 * @returns {number} time at which all tweens finish (startTime + actual total duration)
 */
function addDrawTweens(tl, obj, itemType, startTime, duration) {
  if (itemType === 'text') {
    const fullText = getRestorableText(obj);
    if (!fullText.trim()) {
      tl.fromTo(obj, { opacity: 0 }, { opacity: 1, duration, ease: 'power2.out' }, startTime);
      return startTime + duration;
    }

    const revealState = { count: 0 };
    tl.set(obj, { opacity: 1 }, startTime);
    tl.to(revealState, {
      count: fullText.length,
      duration,
      ease: 'none',
      snap: { count: 1 },
      onStart: () => {
        obj._drawOriginalText = fullText;
        obj.set({ text: buildTextRevealText(fullText, 0), opacity: 1 });
      },
      onUpdate: () => {
        obj.set({ text: buildTextRevealText(fullText, revealState.count), opacity: 1 });
      },
      onComplete: () => {
        obj.set({ text: fullText, opacity: 1 });
        obj._drawOriginalText = null;
      },
    }, startTime);
    return startTime + duration;
  }

  if (itemType === 'svg') {
    const paths = getDrawablePaths(obj);
    if (paths.length === 0 || obj._noDrawPaths) {
      // No drawable paths — fade in as fallback
      tl.fromTo(obj, { opacity: 0 }, { opacity: 1, duration, ease: 'power2.out' }, startTime);
      return startTime + duration;
    }

    const schedule = buildDrawSchedule(paths, duration, { startTime });
    const deferredFillChildren = [];

    schedule.segments.forEach(({ path: child, startTime: childStart, duration: childDuration }) => {
      const len = child._pathLength || 100;
      const hasStroke = isRealStroke(child.stroke, child.strokeWidth);
      const fill = getRestorableFill(child);
      const hasFill = isRealFill(fill);

      if (hasStroke) {
        tl.set(child, { strokeDashArray: [len, len], strokeDashOffset: len, opacity: 1 }, childStart);

        if (hasFill) {
          const shouldRestoreFill = !isNeutralFill(fill);
          child._drawOriginalFill = fill;
          tl.set(child, { fill: TRANSPARENT_FILL }, childStart);
          if (shouldRestoreFill) deferredFillChildren.push(child);
        }

        tl.to(child, { strokeDashOffset: 0, duration: childDuration, ease: 'power2.inOut' }, childStart);
      } else if (hasFill) {
        tl.fromTo(child, { opacity: 0 }, { opacity: 1, duration: childDuration, ease: 'power2.inOut' }, childStart);
      }
    });

    if (deferredFillChildren.length > 0) {
      tl.call(() => {
        deferredFillChildren.forEach((child) => {
          if (child._drawOriginalFill != null) {
            child.set({ fill: child._drawOriginalFill });
            child._drawOriginalFill = null;
          }
        });
      }, null, schedule.endTime);
    }

    const nonPaths = getNonPaths(obj);
    if (nonPaths.length > 0) {
      tl.fromTo(nonPaths, { opacity: 0 }, { opacity: 1, duration, ease: 'power2.inOut' }, startTime);
    }

    return schedule.endTime;
  }

  if (itemType === 'shape') {
    if (obj._objects) {
      // Arrow: line + arrowhead
      const [line, head] = obj._objects;
      if (line) {
        const len = getShapeLength(line);
        tl.set(line, { strokeDashArray: [len, len], strokeDashOffset: len }, startTime);
        tl.to(line, { strokeDashOffset: 0, duration: duration * 0.82, ease: 'power2.inOut' }, startTime);
      }
      if (head) {
        tl.fromTo(head,
          { opacity: 0, scaleX: 0.6, scaleY: 0.6 },
          { opacity: 1, scaleX: 1, scaleY: 1, duration: duration * 0.18, ease: 'back.out(1.8)' },
          startTime + duration * 0.72
        );
      }
      return startTime + duration;
    }
    // Simple shape
    const len = getShapeLength(obj);
    tl.set(obj, { strokeDashArray: [len, len], strokeDashOffset: len }, startTime);
    tl.to(obj, { strokeDashOffset: 0, duration, ease: 'power2.inOut' }, startTime);
    return startTime + duration;
  }

  // Fallback
  tl.fromTo(obj, { opacity: 0 }, { opacity: 1, duration, ease: 'power2.inOut' }, startTime);
  return startTime + duration;
}

// ─────────────────────────────────────────────────────────────
// ANIMATION ENGINE HOOK
// ─────────────────────────────────────────────────────────────

export function useAnimationEngine(fabricRef, canvasElRef) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(0);

  const hand = useHandOverlay(fabricRef, canvasElRef);

  const timelineRef = useRef(null);
  const itemsRef = useRef([]);
  const origStatesRef = useRef(new Map());

  // ── Save / Restore ───────────────────────────────────────

  const saveOriginalStates = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const map = new Map();
    canvas.getObjects().forEach(obj => {
      if (!obj.animId) return;
      const state = {
        opacity: obj.opacity ?? 1,
        visible: obj.visible ?? true,
        left: obj.left, top: obj.top,
        scaleX: obj.scaleX, scaleY: obj.scaleY,
        text: obj.text,
      };
      // Save every leaf's stroke and fill state
      const leafStates = [];
      walkObjects(obj, (leaf) => {
        leafStates.push({
          ref: leaf,
          opacity: leaf.opacity ?? 1,
          fill: leaf.fill,
          strokeDashArray: leaf.strokeDashArray ? [...leaf.strokeDashArray] : null,
          strokeDashOffset: leaf.strokeDashOffset ?? 0,
        });
      });
      state.leafStates = leafStates;
      // Also save top-level dash state for simple shapes
      state.strokeDashArray = obj.strokeDashArray ? [...obj.strokeDashArray] : null;
      state.strokeDashOffset = obj.strokeDashOffset ?? 0;
      map.set(obj.animId, state);
    });
    origStatesRef.current = map;
  }, [fabricRef]);

  const restoreOriginalStates = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    canvas.getObjects().forEach(obj => {
      if (!obj.animId) return;
      const state = origStatesRef.current.get(obj.animId);
      if (!state) return;
      obj.set({
        opacity: state.opacity, visible: state.visible,
        left: state.left, top: state.top,
        scaleX: state.scaleX, scaleY: state.scaleY,
        text: state.text,
      });
      if (state.strokeDashArray) {
        obj.set({ strokeDashArray: [...state.strokeDashArray], strokeDashOffset: state.strokeDashOffset });
      } else {
        obj.set({ strokeDashArray: null, strokeDashOffset: 0 });
      }
      // Restore every leaf
      if (state.leafStates) {
        state.leafStates.forEach(ls => {
          ls.ref.set({
            opacity: ls.opacity,
            fill: ls.fill,
            strokeDashArray: ls.strokeDashArray ? [...ls.strokeDashArray] : null,
            strokeDashOffset: ls.strokeDashOffset,
          });
          ls.ref._drawOriginalFill = null;
          ls.ref._drawOriginalText = null;
        });
      }
      // Mark dirty so Fabric re-renders the cached texture
      obj.dirty = true;
      if (obj._objects) obj._objects.forEach(c => { c.dirty = true; });
    });
    canvas.requestRenderAll();
  }, [fabricRef]);

  const findObj = useCallback((animId) => {
    return fabricRef.current?.getObjects().find(o => o.animId === animId) || null;
  }, [fabricRef]);

  // ── Build Timeline ────────────────────────────────────────

  /**
   * FIX: Objects start as visible=true, opacity=0 instead of visible=false.
   *      This makes seek() work at any point — opacity is continuous,
   *      visible is binary and breaks intermediate seek states.
   *
   * FIX: onUpdate only marks the currently-animating objects dirty,
   *      not all objects every frame.
   *
   * FIX: Scene transitions no longer double-tween objects that already
   *      have their own exit animation.
   */
  const buildTimeline = useCallback((items, scenes = [{ id: 'scene-1' }]) => {
    if (timelineRef.current) {
      timelineRef.current.kill();
      timelineRef.current = null;
      restoreOriginalStates();
    }

    const canvas = fabricRef.current;
    if (!canvas || !items.length) { setTotalDuration(0); return; }

    itemsRef.current = items;
    saveOriginalStates();

    // Compute per-scene time boundaries
    const sceneBounds = scenes.map(scene => {
      const sceneItems = items.filter(it => (it.sceneId || 'scene-1') === scene.id);
      if (!sceneItems.length) return { id: scene.id, start: 0, end: 0, items: [], bgColor: scene.bgColor || '#ffffff' };
      const start = Math.min(...sceneItems.map(it => it.startTime));
      const end = Math.max(...sceneItems.map(it => it.startTime + it.duration));
      return { id: scene.id, start, end, items: sceneItems, bgColor: scene.bgColor || '#ffffff' };
    });

    let currentGlobalTime = 0;
    const globalItems = [];
    sceneBounds.forEach((bound) => {
      const sceneDuration = bound.end - bound.start || 2;
      bound.globalStart = currentGlobalTime;
      bound.items.forEach(item => {
        globalItems.push({
          ...item,
          absStart: currentGlobalTime + (item.startTime - bound.start),
          sceneGlobalStart: currentGlobalTime,
          sceneGlobalEnd: currentGlobalTime + sceneDuration,
        });
      });
      bound.globalEnd = currentGlobalTime + sceneDuration;
      currentGlobalTime += sceneDuration + 0.5;
    });

    const totalDur = currentGlobalTime;
    setTotalDuration(totalDur);

    // Set all animated objects to opacity=0, visible=true (seek-safe)
    items.forEach(item => {
      const obj = findObj(item.id);
      if (!obj) return;
      obj.set({ opacity: 0, visible: true });
      // Pre-set draw dashes so object is "empty" at t=0 before its tween fires
      if (item.animation === 'draw') {
        if (item.type === 'shape' && !obj._objects) {
          const len = getShapeLength(obj);
          obj.set({ strokeDashArray: [len, len], strokeDashOffset: len });
        }
        if (item.type === 'svg') {
          primeSvgDrawState(obj);
        }
        if (item.type === 'text') {
          primeTextDrawState(obj);
        }
      }
    });
    canvas.requestRenderAll();

    // Collect animating object IDs so onUpdate is cheap
    const animatingIds = new Set(items.map(it => it.id));

    const bgProxy = { color: sceneBounds[0]?.bgColor || '#ffffff' };
    const tl = gsap.timeline({
      paused: true,
      onUpdate: () => {
        // FIX: Only mark objects currently participating in animation as dirty
        animatingIds.forEach(id => {
          const obj = findObj(id);
          if (!obj) return;
          obj.dirty = true;
          if (obj._objects) obj._objects.forEach(c => { c.dirty = true; });
        });
        canvas.requestRenderAll();
      },
      onComplete: () => { setIsPlaying(false); setCurrentTime(totalDur); },
    });

    hand.attachToTimeline(tl, items, findObj);

    // Scene background color tweens
    sceneBounds.forEach((bound) => {
      tl.to(bgProxy, {
        color: bound.bgColor, duration: 0.5, ease: 'power2.inOut',
        onUpdate: () => { if (fabricRef.current) fabricRef.current.backgroundColor = bgProxy.color; },
      }, bound.globalStart);
    });

    // Per-item animation tweens
    globalItems.forEach(item => {
      const obj = findObj(item.id);
      if (!obj) return;
      const { absStart: st, duration: d, animation: anim } = item;
      const ease = 'power3.inOut';

      // ── ENTRY ──
      tl.set(obj, { opacity: anim === 'draw' && (item.type === 'shape' || item.type === 'svg' || item.type === 'text') ? 1 : 0 }, st);

      switch (anim) {
        case 'draw':
          addDrawTweens(tl, obj, item.type, st, d);
          break;
        case 'fade':
          if (item.type === 'text') {
            const origTop = obj.top;
            tl.fromTo(obj, { opacity: 0, top: origTop + 24 }, { opacity: 1, top: origTop, duration: d, ease: 'power2.out' }, st);
          } else {
            tl.fromTo(obj, { opacity: 0 }, { opacity: 1, duration: d, ease: 'power2.out' }, st);
          }
          break;
        case 'slide': {
          const origTop = obj.top;
          tl.fromTo(obj, { opacity: 0, top: origTop + 40 }, { opacity: 1, top: origTop, duration: d, ease: 'power3.out' }, st);
          break;
        }
        default:
          tl.fromTo(obj, { opacity: 0 }, { opacity: 1, duration: d, ease: 'power2.out' }, st);
      }

      let animTime = st + d;

      // ── EMPHASIS ──
      if (item.emphasisType && item.emphasisType !== 'none') {
        const dur = (item.emphasisDuration || 600) / 1000;
        animTime += (item.emphasisDelay || 300) / 1000;
        switch (item.emphasisType) {
          case 'pulse':
            tl.to(obj, { scaleX: obj.scaleX * 1.1, scaleY: obj.scaleY * 1.1, duration: dur / 2, yoyo: true, repeat: 1, ease }, animTime);
            break;
          case 'bounce':
            tl.to(obj, { top: obj.top - 20, duration: dur / 2, yoyo: true, repeat: 1, ease }, animTime);
            break;
          case 'wiggle':
            tl.to(obj, { angle: obj.angle - 5, duration: dur / 4, ease }, animTime)
              .to(obj, { angle: obj.angle + 5, duration: dur / 2, ease }, animTime + dur / 4)
              .to(obj, { angle: obj.angle, duration: dur / 4, ease }, animTime + dur * 0.75);
            break;
          case 'highlight':
            tl.to(obj, { opacity: 0.6, scaleX: obj.scaleX * 1.05, scaleY: obj.scaleY * 1.05, duration: dur / 2, yoyo: true, repeat: 1, ease }, animTime);
            break;
        }
        animTime += dur;
      }

      // ── EXIT ──
      if (item.exitType && item.exitType !== 'none') {
        const dur = (item.exitDuration || 800) / 1000;
        animTime += (item.exitDelay || 2000) / 1000;
        addExitTweens(tl, obj, item, animTime, dur, ease);
      }
    });

    timelineRef.current = tl;
    setCurrentTime(0);
    setIsPlaying(false);
  }, [fabricRef, findObj, hand, restoreOriginalStates, saveOriginalStates]);

  // ── Controls ─────────────────────────────────────────────

  const play = useCallback(() => {
    const tl = timelineRef.current;
    if (!tl) return;
    if (tl.progress() >= 1) tl.restart();
    else tl.play();
    setIsPlaying(true);
  }, []);

  const pause = useCallback(() => {
    timelineRef.current?.pause();
    setIsPlaying(false);
  }, []);

  const seek = useCallback((time) => {
    const tl = timelineRef.current;
    if (!tl) return;
    tl.seek(Math.max(0, Math.min(time, tl.duration())));
    setCurrentTime(time);
    fabricRef.current?.requestRenderAll();
  }, [fabricRef]);

  const restart = useCallback(() => {
    const tl = timelineRef.current;
    if (!tl) return;
    tl.restart(); tl.pause();
    setCurrentTime(0); setIsPlaying(false);
    fabricRef.current?.requestRenderAll();
  }, [fabricRef]);

  const stop = useCallback(() => {
    if (timelineRef.current) { timelineRef.current.kill(); timelineRef.current = null; }
    restoreOriginalStates();
    setIsPlaying(false); setCurrentTime(0);
  }, [restoreOriginalStates]);

  // ── animateObject (standalone, single-object preview) ───
  // FIX: Delegates to addDrawTweens — no more duplicate logic.

  const animateObject = useCallback((animId, options = {}) => {
    const obj = findObj(animId);
    const canvas = fabricRef.current;
    if (!obj || !canvas) return null;

    const config = obj.animConfig || {
      enter: { type: options.enterType || 'draw', duration: options.enterDuration || 2000 },
      emphasis: { type: options.emphasisType || 'none', duration: options.emphasisDuration || 600, delay: options.emphasisDelay || 300 },
      exit: { type: options.exitType || 'none', duration: options.exitDuration || 800, delay: options.exitDelay || 2000 },
    };
    const ease = 'power3.inOut';

    const tl = gsap.timeline({
      onUpdate: () => {
        obj.dirty = true;
        if (obj._objects) obj._objects.forEach(c => { c.dirty = true; });
        canvas.requestRenderAll();
      },
      onComplete: () => {
        if (config.exit.type && config.exit.type !== 'none') {
          canvas.remove(obj); canvas.requestRenderAll();
        }
      },
    });

    hand.attachToObjectTimeline(tl, obj, config);

    let t = 0;
    const enterDur = config.enter.duration / 1000;
    obj.set({ opacity: 0, visible: true });

    if (config.enter.type === 'draw') {
      const paths = obj.animType === 'svg'
        ? primeSvgDrawState(obj)
        : obj.animType === 'text'
          ? (primeTextDrawState(obj), [])
          : getDrawablePaths(obj);
      if (obj.animType === 'text' || paths.length > 0) {
        obj.set({ opacity: 1 });
      }
      addDrawTweens(tl, obj, obj.animType || 'svg', t, enterDur);
    } else {
      tl.fromTo(obj, { opacity: 0, visible: true }, { opacity: 1, duration: enterDur, ease }, t);
    }
    t += enterDur;

    if (config.emphasis.type && config.emphasis.type !== 'none') {
      t += config.emphasis.delay / 1000;
      const dur = config.emphasis.duration / 1000;
      switch (config.emphasis.type) {
        case 'pulse':
          tl.to(obj, { scaleX: obj.scaleX * 1.1, scaleY: obj.scaleY * 1.1, duration: dur / 2, yoyo: true, repeat: 1, ease }, t);
          break;
        case 'bounce':
          tl.to(obj, { top: obj.top - 20, duration: dur / 2, yoyo: true, repeat: 1, ease }, t);
          break;
        case 'wiggle':
          tl.to(obj, { angle: obj.angle - 5, duration: dur / 4, ease }, t)
            .to(obj, { angle: obj.angle + 5, duration: dur / 2, ease }, t + dur / 4)
            .to(obj, { angle: obj.angle, duration: dur / 4, ease }, t + dur * 0.75);
          break;
        case 'highlight':
          tl.to(obj, { opacity: 0.6, scaleX: obj.scaleX * 1.05, scaleY: obj.scaleY * 1.05, duration: dur / 2, yoyo: true, repeat: 1, ease }, t);
          break;
      }
      t += dur;
    }

    if (config.exit.type && config.exit.type !== 'none') {
      t += config.exit.delay / 1000;
      addExitTweens(tl, obj, { type: obj.animType, exitType: config.exit.type }, t, config.exit.duration / 1000, ease);
    }

    tl.play();
    return tl;
  }, [fabricRef, findObj, hand]);

  useEffect(() => { return () => { timelineRef.current?.kill(); }; }, []);

  return {
    isPlaying, currentTime, totalDuration,
    buildTimeline, play, pause, seek, restart, stop,
    animateObject, timelineRef,
  };
}

// ─────────────────────────────────────────────────────────────
// SHARED EXIT TWEEN BUILDER
// ─────────────────────────────────────────────────────────────

function addExitTweens(tl, obj, item, startTime, duration, ease) {
  switch (item.exitType) {
    case 'fade':
      tl.to(obj, { opacity: 0, duration, ease }, startTime);
      break;
    case 'slide':
      tl.to(obj, { left: obj.left + 100, opacity: 0, duration, ease }, startTime);
      break;
    case 'shrink':
      tl.to(obj, { scaleX: 0, scaleY: 0, opacity: 0, duration, ease }, startTime);
      break;
    case 'erase': {
      const paths = getDrawablePaths(obj);
      if (paths.length > 0) {
        paths.forEach(child => {
          const len = child._pathLength || 100;
          tl.to(child, { strokeDashOffset: len, duration, ease }, startTime);
        });
        const nonPaths = getNonPaths(obj);
        if (nonPaths.length > 0) tl.to(nonPaths, { opacity: 0, duration, ease }, startTime);
      } else {
        tl.to(obj, { opacity: 0, duration, ease }, startTime);
      }
      break;
    }
    default:
      tl.to(obj, { opacity: 0, duration, ease }, startTime);
  }
}
