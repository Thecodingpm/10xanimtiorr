import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { MonitorPlay, Download, Play, Pause, RotateCcw, MousePointer2, Settings2, Sparkles, ChevronLeft, ChevronRight } from 'lucide-react';
import useHistory from './hooks/useHistory';
import { useFabricCanvas } from './canvas/useFabricCanvas';
import { useAnimationEngine } from './animations/useAnimationEngine';
import { estimateDrawDurationForObject } from './animations/drawSchedule';
import { useExport } from './export/useExport';
import Header from './ui/Header';
import LeftPanel from './ui/LeftPanel';
import CanvasWorkspace from './ui/CanvasWorkspace';
import RightPanel from './ui/RightPanel';
import Timeline from './ui/Timeline';
import ExportModal from './ui/ExportModal';
import AssetLibrary from './ui/AssetLibrary';

let _id = 0;
const uid = (prefix) => `${prefix}-${Date.now()}-${++_id}`;

const CANVAS_W = 1280;
const CANVAS_H = 720;
const MIN_PANEL = 180;
const MAX_PANEL = 400;
const MIN_TL = 100;
const MAX_TL = 400;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function ResizeHandle({ direction, onDrag }) {
  const isH = direction === 'horizontal';
  const onDown = (e) => {
    e.preventDefault();
    const start = isH ? e.clientX : e.clientY;
    const onMove = (ev) => onDrag((isH ? ev.clientX : ev.clientY) - start);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };
  return (
    <div
      className={`resize-handle ${isH ? 'resize-handle-h' : 'resize-handle-v'}`}
      onMouseDown={onDown}
    />
  );
}

export default function App() {
  const [tool, setTool] = useState('select');
  const [showExport, setShowExport] = useState(false);
  const [leftW, setLeftW] = useState(240);
  const [rightW, setRightW] = useState(260);
  const [tlH, setTlH] = useState(180);
  const [isCompact, setIsCompact] = useState(false);
  
  const { state: items, set: commit, undo, redo, canUndo, canRedo } = useHistory([]);
  
  const [scenes, setScenes] = useState([{ id: 'scene-1', name: 'Scene 1', bgColor: '#ffffff' }]);
  const [activeSceneId, setActiveSceneId] = useState('scene-1');
  const [showLibrary, setShowLibrary] = useState(false);

  const activeScene = scenes.find(s => s.id === activeSceneId) || scenes[0];
  const bgColor = activeScene.bgColor;

  const handleSetBgColor = (color) => {
    setScenes(scenes.map(s => s.id === activeSceneId ? { ...s, bgColor: color } : s));
  };

  const canvas = useFabricCanvas({ width: CANVAS_W, height: CANVAS_H, bgColor });
  const engine = useAnimationEngine(canvas.fabricRef, canvas.canvasElRef);
  const { isExporting, exportProgress, exportVideo, cancelExport } = useExport();

  useEffect(() => {
    const updateLayout = () => {
      setIsCompact(window.innerWidth < 1100);
    };

    updateLayout();
    window.addEventListener('resize', updateLayout);
    return () => window.removeEventListener('resize', updateLayout);
  }, []);

  /* ── Sync canvas object modifications → items state ── */
  useEffect(() => {
    canvas.onObjectChange((animId, changes) => {
      commit(items.map(it => it.id === animId ? { ...it, ...changes } : it));
    });
  }, [canvas, commit, items]);

  // Handle Edit Mode Visibility
  useEffect(() => {
    if (!canvas.fabricRef?.current) return;
    if (engine.isPlaying) return;
    canvas.getAllAnimObjects().forEach(o => {
      const item = items.find(it => it.id === o.animId);
      const sId = item?.sceneId || 'scene-1';
      if (sId === activeSceneId) {
        o.set({ visible: true, evented: true, selectable: true, opacity: 1 });
      } else {
        o.set({ visible: false, evented: false, selectable: false, opacity: 0 });
      }
    });
    const activeObj = canvas.fabricRef.current.getActiveObject();
    if (activeObj && !activeObj.visible) {
      canvas.fabricRef.current.discardActiveObject();
      canvas.setSelectedId(null);
    }
    canvas.fabricRef.current.requestRenderAll();
  }, [activeSceneId, items, engine.isPlaying, canvas]);

  /* ── Helpers ── */
  const nextStart = useCallback(() => {
    if (!items.length) return 0;
    return Math.max(...items.map(it => it.startTime + it.duration)) + 0.3;
  }, [items]);

  const sceneDuration = useMemo(() => {
    if (!items.length) return 0;
    return Math.max(...items.map(it => it.startTime + it.duration)) + 0.5;
  }, [items]);

  const timelineKey = useMemo(() => JSON.stringify(
    items.map((item) => ({
      animation: item.animation,
      duration: item.duration,
      id: item.id,
      startTime: item.startTime,
      type: item.type,
    })),
  ), [items]);

  const ensureTimeline = useCallback(() => {
    if (!items.length) return false;
    engine.buildTimeline(items, scenes);
    return true;
  }, [engine, items, scenes]);

  const returnToEditMode = useCallback(() => {
    engine.stop();
  }, [engine]);

  const handleAddText = useCallback((text = 'Text') => {
    returnToEditMode();
    const id = canvas.addText(text);
    if (!id) return;
    commit([...items, {
      id, type: 'text', name: 'Text', sceneId: activeSceneId,
      startTime: nextStart(), duration: 2, animation: 'draw',
      fontSize: 36, fill: '#e2e8f0', fontWeight: '700', text
    }]);
    setTool('select');
  }, [canvas, items, commit, nextStart, returnToEditMode, activeSceneId]);

  const handleAddRect = useCallback(() => {
    returnToEditMode();
    const id = canvas.addRect();
    if (!id) return;
    commit([...items, {
      id, type: 'shape', name: 'Rectangle', sceneId: activeSceneId,
      startTime: nextStart(), duration: 1.5, animation: 'draw',
      stroke: '#6366f1', strokeWidth: 3, fill: 'transparent',
    }]);
    setTool('select');
  }, [canvas, items, commit, nextStart, returnToEditMode, activeSceneId]);

  const handleAddLine = useCallback(() => {
    returnToEditMode();
    const id = canvas.addLine();
    if (!id) return;
    commit([...items, {
      id, type: 'shape', name: 'Line', sceneId: activeSceneId,
      startTime: nextStart(), duration: 1, animation: 'draw',
      stroke: '#6366f1', strokeWidth: 3,
    }]);
    setTool('select');
  }, [canvas, items, commit, nextStart, returnToEditMode, activeSceneId]);

  const handleAddArrow = useCallback(() => {
    returnToEditMode();
    const id = canvas.addArrow();
    if (!id) return;
    commit([...items, {
      id, type: 'shape', name: 'Arrow', sceneId: activeSceneId,
      startTime: nextStart(), duration: 1.5, animation: 'draw',
      stroke: '#6366f1', strokeWidth: 3,
    }]);
    setTool('select');
  }, [canvas, items, commit, nextStart, returnToEditMode, activeSceneId]);

  const handleAddCircle = useCallback(() => {
    returnToEditMode();
    const id = canvas.addCircle();
    if (!id) return;
    commit([...items, {
      id, type: 'shape', name: 'Circle', sceneId: activeSceneId,
      startTime: nextStart(), duration: 1.5, animation: 'draw',
      stroke: '#6366f1', strokeWidth: 3, fill: 'transparent',
    }]);
    setTool('select');
  }, [canvas, items, commit, nextStart, returnToEditMode, activeSceneId]);

  const handleLoadSVG = useCallback(async (svgString) => {
    returnToEditMode();
    
    const rasterizeSVG = async (rawSvg) => {
      // Fix missing width/height which causes 0x0 rendering of foreignObjects in browser engine
      let fixedSvg = rawSvg;
      try {
        const parser = new DOMParser();
        const doc = parser.parseFromString(rawSvg, "image/svg+xml");
        const svgEl = doc.documentElement;
        
        // Ensure explicit dimensions are set for canvas rendering
        if (!svgEl.getAttribute('width') || !svgEl.getAttribute('height')) {
          const viewBox = svgEl.getAttribute('viewBox');
          if (viewBox) {
            const parts = viewBox.split(/[ ,]+/);
            if (parts.length >= 4) {
              svgEl.setAttribute('width', parts[2]);
              svgEl.setAttribute('height', parts[3]);
            }
          } else {
            svgEl.setAttribute('width', '800');
            svgEl.setAttribute('height', '600');
          }
        }
        
        // Ensure xmlns is present
        if (!svgEl.getAttribute('xmlns')) {
          svgEl.setAttribute('xmlns', "http://www.w3.org/2000/svg");
        }
        
        fixedSvg = new XMLSerializer().serializeToString(doc.documentElement);
      } catch (e) {
        console.error("Failed to parse/fix SVG for rasterization", e);
      }

      // Use Blob instead of Base64 to avoid encoding issues with complex unicode
      const blob = new Blob([fixedSvg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const imgId = await canvas.loadRasterImage(url);
      
      // Clean up memory
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return imgId;
    };

    let id = await canvas.loadSVG(svgString);
    
    // If native load failed, fallback
    if (!id) {
      try {
        id = await rasterizeSVG(svgString);
        if (id) {
           commit([...items, {
             id, type: 'image', name: 'SVG (Rasterized)', sceneId: activeSceneId,
             startTime: nextStart(), duration: 1.5, animation: 'fade',
           }]);
        }
      } catch (e) { console.error("Fallback SVG rasterization failed", e); }
      setTool('select');
      return;
    }
    
    commit([...items, {
      id, type: 'svg', name: 'SVG Image', sceneId: activeSceneId,
      startTime: nextStart(),
      duration: Number((estimateDrawDurationForObject(canvas.getObject(id)) || 3).toFixed(2)),
      animation: 'draw',
    }]);
    setTool('select');
  }, [canvas, items, commit, nextStart, returnToEditMode, activeSceneId]);

  const handleLoadImage = useCallback(async (dataUrl) => {
    returnToEditMode();
    const id = await canvas.loadRasterImage(dataUrl);
    if (!id) return;
    commit([...items, {
      id, type: 'image', name: 'Image', sceneId: activeSceneId,
      startTime: nextStart(), duration: 1.5, animation: 'fade',
    }]);
    setTool('select');
  }, [canvas, items, commit, nextStart, returnToEditMode, activeSceneId]);

  const handleRemoveItem = useCallback((animId) => {
    returnToEditMode();
    canvas.removeObject(animId);
    commit(items.filter(it => it.id !== animId));
  }, [canvas, items, commit, returnToEditMode]);

  const handleUpdateItem = useCallback((animId, updates) => {
    returnToEditMode();
    if (updates.fill !== undefined || updates.stroke !== undefined || updates.strokeWidth !== undefined || updates.fontSize !== undefined || updates.text !== undefined) {
      canvas.updateObject(animId, updates);
    }
    commit(items.map(it => it.id === animId ? { ...it, ...updates } : it));
  }, [canvas, items, commit, returnToEditMode]);

  const handleSelectItem = useCallback((animId) => {
    returnToEditMode();
    canvas.setSelectedId(animId);
  }, [canvas, returnToEditMode]);

  /* ── Playback ── */
  const handlePlay = useCallback(() => {
    if (!ensureTimeline()) return;
    engine.play();
  }, [engine, ensureTimeline]);

  const handleRestart = useCallback(() => {
    engine.buildTimeline(items);
  }, [engine, items]);

  const handleSeek = useCallback((time) => {
    if (!ensureTimeline()) return;
    engine.seek(time);
  }, [engine, ensureTimeline]);

  /* ── Export ── */
  const handleExport = async (settings) => {
    // Rebuild timeline to ensure freshness
    engine.buildTimeline(items, scenes);
    await exportVideo({
      fabricRef: canvas.fabricRef,
      timelineRef: engine.timelineRef,
      totalDuration: engine.totalDuration,
      format: settings?.format || 'webm',
      fps: settings?.fps || 60,
      quality: settings?.quality || 8000000
    });
  };

  const selectedItem = items.find(it => it.id === canvas.selectedId) || null;

  // Scene Switcher Handlers
  const activeSceneIndex = scenes.findIndex(s => s.id === activeSceneId);
  const handleAddScene = () => {
    returnToEditMode();
    const id = uid('scene');
    setScenes([...scenes, { id, name: `Scene ${scenes.length + 1}`, bgColor: '#ffffff' }]);
    setActiveSceneId(id);
  };

  return (
    <div className="app-shell">
      <Header
        tool={tool} onSetTool={setTool}
        isPlaying={engine.isPlaying}
        onPlay={handlePlay} onPause={engine.pause} onRestart={handleRestart}
        onExport={() => setShowExport(true)}
        hasElements={items.length > 0}
        onUndo={undo} onRedo={redo} canUndo={canUndo} canRedo={canRedo}
        scenes={scenes} activeSceneId={activeSceneId}
        onAddScene={handleAddScene} onSetScene={(id) => { returnToEditMode(); setActiveSceneId(id); }}
        onToggleLibrary={() => setShowLibrary(true)}
      />

      <div className={`main-body ${isCompact ? 'main-body-compact' : ''}`}>
        <div className="panel" style={{ width: 280, minWidth: 280 }}>
          <LeftPanel
            items={items.filter(it => (it.sceneId || 'scene-1') === activeSceneId)} 
            selectedId={canvas.selectedId}
            onSelectItem={handleSelectItem}
            onAddText={handleAddText} onAddRect={handleAddRect}
            onAddLine={handleAddLine} onAddArrow={handleAddArrow}
            onAddCircle={handleAddCircle}
            onLoadSVG={handleLoadSVG} onLoadImage={handleLoadImage}
            onRemoveItem={handleRemoveItem}
            onBringForward={canvas.bringForward}
            onSendBackward={canvas.sendBackward}
          />
        </div>

        {!isCompact && (
          <ResizeHandle direction="horizontal" onDrag={dx => setLeftW(w => clamp(w + dx, MIN_PANEL, MAX_PANEL))} />
        )}

        <CanvasWorkspace
          canvasElRef={canvas.canvasElRef}
          tool={tool}
          onCanvasClick={(x, y) => {
            if (tool === 'text') {
              handleAddText('Text', { x, y });
            }
          }}
        />

        {!isCompact && (
          <ResizeHandle direction="horizontal" onDrag={dx => setRightW(w => clamp(w - dx, MIN_PANEL, MAX_PANEL))} />
        )}

        <div style={{ width: isCompact ? '100%' : rightW, flexShrink: 0, overflow: 'hidden' }}>
          <RightPanel
            selectedItem={selectedItem}
            onUpdateItem={handleUpdateItem}
            bgColor={bgColor} onSetBgColor={handleSetBgColor}
          />
        </div>
      </div>

      {!isCompact && (
        <ResizeHandle direction="vertical" onDrag={dy => setTlH(h => clamp(h - dy, MIN_TL, MAX_TL))} />
      )}
      <div style={{ height: isCompact ? 220 : tlH, flexShrink: 0 }}>
        <Timeline
          engine={engine}
          items={items} selectedId={canvas.selectedId}
          totalDuration={sceneDuration}
          onSelectItem={handleSelectItem}
          onUpdateItem={handleUpdateItem}
        />
      </div>

      {showLibrary && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.6)', zIndex: 99999,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          backdropFilter: 'blur(5px)', padding: 20
        }}>
          <div style={{ position: 'relative', width: '100%', maxWidth: 850, height: '80vh', maxHeight: 650, background: 'var(--bg-base, #090a0c)', borderRadius: 16, overflow: 'hidden', border: '1px solid var(--border, #2a2b32)', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7)' }}>
            <button 
              onClick={() => setShowLibrary(false)} 
              style={{ position: 'absolute', top: 16, right: 16, background: 'rgba(255, 255, 255, 0.1)', color: 'white', border: 'none', padding: '6px 12px', borderRadius: 6, cursor: 'pointer', zIndex: 10, fontWeight: 'bold', fontSize: 13, transition: '0.2s' }}
              onMouseEnter={e => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.2)'}
              onMouseLeave={e => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.1)'}
            >
              Close
            </button>
            <div style={{ height: '100%', overflowY: 'auto' }}>
               <AssetLibrary onAddToCanvas={(svg) => {
                 handleLoadSVG(svg);
                 setShowLibrary(false);
               }} />
            </div>
          </div>
        </div>
      )}

      {showExport && (
        <ExportModal
          onClose={() => setShowExport(false)}
          onExport={() => { setShowExport(false); handleExport(); }}
          isExporting={isExporting}
          exportProgress={exportProgress}
          onCancel={cancelExport}
        />
      )}
    </div>
  );
}
