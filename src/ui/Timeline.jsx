import { useRef, useState, useCallback, useEffect } from 'react';
import { Play, Pause, SkipBack, ZoomIn, ZoomOut } from 'lucide-react';

/**
 * Timeline — Professional NLE Timeline with zooming, scrolling, trimming, and dragging.
 */
export default function Timeline({
  engine, items, selectedId, totalDuration,
  onSelectItem, onUpdateItem, onPlay, onPause, onRestart, onSeek
}) {
  const [zoom, setZoom] = useState(100); // pixels per second
  const viewportRef = useRef(null);
  const playheadRef = useRef(null);
  const timeLabelRef = useRef(null);
  const timeRulerRef = useRef(null);

  const formatTime = (t) => {
    const s = Math.max(0, t);
    const mins = Math.floor(s / 60);
    const secs = Math.floor(s % 60);
    const ms = Math.floor((s % 1) * 10);
    return `${mins}:${String(secs).padStart(2, '0')}.${ms}`;
  };

  // Safe duration (at least 10 seconds or actual + 5)
  const renderDuration = Math.max(10, totalDuration + 5);
  const timelineWidth = Math.max(renderDuration * zoom, 0);

  // High performance playhead loop
  useEffect(() => {
    let raf;
    const loop = () => {
      if (engine && engine.timelineRef && engine.timelineRef.current) {
        const time = engine.timelineRef.current.time();
        // Playhead position is time * zoom + labelOffset (which is 106px)
        const leftPx = time * zoom + 106;
        
        if (playheadRef.current) {
          playheadRef.current.style.transform = `translateX(${leftPx}px)`;
        }
        if (timeLabelRef.current) {
          timeLabelRef.current.textContent = `${formatTime(time)} / ${formatTime(totalDuration)}`;
        }
        
        // Auto-scroll if playing and playhead goes out of view
        if (engine.isPlaying && viewportRef.current) {
          const vp = viewportRef.current;
          const scrollRightEdge = vp.scrollLeft + vp.clientWidth;
          if (leftPx > scrollRightEdge - 50) {
             vp.scrollLeft = leftPx - vp.clientWidth + 100;
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [engine, totalDuration, zoom]);

  const handleSeekEvent = useCallback((e) => {
    if (!timeRulerRef.current) return;
    const rect = timeRulerRef.current.getBoundingClientRect();
    // 106 is the left label area width
    const x = e.clientX - rect.left - 106; 
    const time = Math.max(0, x / zoom);
    onSeek(time);
  }, [zoom, onSeek]);

  const handleScrubDown = useCallback((e) => {
    handleSeekEvent(e);
    const onMove = (ev) => handleSeekEvent(ev);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [handleSeekEvent]);

  // Calculate snap points from other items
  const getSnapPoints = (excludeId) => {
    const points = [0]; // Always snap to 0
    if (engine?.timelineRef?.current) {
      points.push(engine.timelineRef.current.time()); // Snap to playhead
    }
    items.forEach(i => {
      if (i.id === excludeId) return;
      const emphasisDur = (i.emphasisType && i.emphasisType !== 'none') ? (i.emphasisDuration || 600) / 1000 : 0;
      const emphasisDelay = (i.emphasisType && i.emphasisType !== 'none') ? (i.emphasisDelay || 300) / 1000 : 0;
      const exitDur = (i.exitType && i.exitType !== 'none') ? (i.exitDuration || 800) / 1000 : 0;
      const exitDelay = (i.exitType && i.exitType !== 'none') ? (i.exitDelay || 2000) / 1000 : 0;
      points.push(i.startTime);
      points.push(i.startTime + i.duration); // End of enter phase
      points.push(i.startTime + i.duration + emphasisDelay + emphasisDur + exitDelay + exitDur); // Total end
    });
    return points;
  };

  const snapTime = (time, points, zoomLevel) => {
    const snapThreshold = 15 / zoomLevel; // 15 pixels snapping radius
    let closest = time;
    let minDiff = snapThreshold;
    for (const p of points) {
      if (Math.abs(p - time) < minDiff) {
        minDiff = Math.abs(p - time);
        closest = p;
      }
    }
    return closest;
  };

  // Drag entire clip to move startTime
  const handleTrackMouseDown = (e, item) => {
    e.stopPropagation();
    onSelectItem(item.id);

    const startX = e.clientX;
    const startStartTime = item.startTime;
    const snapPoints = getSnapPoints(item.id);

    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      const dt = dx / zoom;
      let newTime = Math.max(0, startStartTime + dt);
      
      // Apply snapping
      newTime = snapTime(newTime, snapPoints, zoom);

      if (onUpdateItem) onUpdateItem(item.id, { startTime: Number(newTime.toFixed(2)) });
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Trim Left edge (changes startTime and duration)
  const handleTrimLeft = (e, item) => {
    e.stopPropagation();
    onSelectItem(item.id);
    const startX = e.clientX;
    const startStartTime = item.startTime;
    const startDuration = item.duration;
    const snapPoints = getSnapPoints(item.id);

    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      const dt = dx / zoom;
      let newTime = Math.max(0, startStartTime + dt);
      
      newTime = snapTime(newTime, snapPoints, zoom);

      const newDur = Math.max(0.1, startDuration - (newTime - startStartTime));
      if (onUpdateItem && newTime <= startStartTime + startDuration - 0.1) {
        onUpdateItem(item.id, { startTime: Number(newTime.toFixed(2)), duration: Number(newDur.toFixed(2)) });
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Trim Right edge (changes duration only)
  const handleTrimRight = (e, item) => {
    e.stopPropagation();
    onSelectItem(item.id);
    const startX = e.clientX;
    const startDuration = item.duration;
    
    // Snapping for right edge needs to check the absolute time of the right edge
    const startEndTime = item.startTime + item.duration;
    const snapPoints = getSnapPoints(item.id);

    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      const dt = dx / zoom;
      let newEndTime = startEndTime + dt;
      
      newEndTime = snapTime(newEndTime, snapPoints, zoom);
      
      const newDur = Math.max(0.1, newEndTime - item.startTime);
      if (onUpdateItem) onUpdateItem(item.id, { duration: Number(newDur.toFixed(2)) });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleZoom = (delta) => {
    setZoom(z => Math.max(10, Math.min(500, z + delta)));
  };

  // Generate dynamic ticks based on zoom level
  const tickInterval = zoom > 200 ? 1 : zoom > 80 ? 2 : zoom > 30 ? 5 : 10;
  const numTicks = Math.ceil(renderDuration / tickInterval);

  return (
    <div className="timeline capcut-timeline" id="timeline">
      {/* Controls Row */}
      <div className="timeline-controls">
        <button className="btn btn-icon" onClick={onRestart} data-tooltip="Restart">
          <SkipBack size={14} />
        </button>
        <button className="btn btn-icon" onClick={engine?.isPlaying ? onPause : onPlay}
          data-tooltip={engine?.isPlaying ? 'Pause' : 'Play'}>
          {engine?.isPlaying ? <Pause size={14} /> : <Play size={14} />}
        </button>
        <span className="timeline-time" ref={timeLabelRef}>
          0:00.0 / {formatTime(totalDuration)}
        </span>
        <div style={{ flex: 1 }} />
        {/* Zoom Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginRight: 16 }}>
          <button className="btn btn-icon" onClick={() => handleZoom(-20)} title="Zoom Out"><ZoomOut size={14} /></button>
          <input type="range" min="10" max="500" value={zoom} onChange={e => setZoom(Number(e.target.value))} style={{ width: 100 }} />
          <button className="btn btn-icon" onClick={() => handleZoom(20)} title="Zoom In"><ZoomIn size={14} /></button>
        </div>
      </div>

      {/* Track Area Container (Scrollable) */}
      <div className="timeline-viewport" ref={viewportRef}>
        <div className="timeline-canvas" style={{ width: timelineWidth + 106, minWidth: '100%' }}>
          
          {/* Time Ruler */}
          <div className="timeline-ruler" ref={timeRulerRef} onMouseDown={handleScrubDown}>
            <div className="timeline-ruler-ticks">
              {Array.from({ length: numTicks + 1 }).map((_, i) => {
                const timeStr = i * tickInterval;
                return (
                 <div key={i} className="ruler-tick" style={{ left: `${(timeStr) * zoom}px` }}>
                   <span className="tick-label">{timeStr}s</span>
                   <div className="tick-mark"></div>
                 </div>
                );
              })}
            </div>
          </div>

          {/* Universal Playhead */}
          <div className="capcut-playhead" ref={playheadRef}>
            <div className="playhead-top">
               <div className="playhead-polygon"></div>
            </div>
            <div className="playhead-line"></div>
          </div>

          {/* Track Bars */}
          <div className="timeline-tracks" style={{ paddingBottom: 60 }}>
            {items.length === 0 && (
              <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 11, padding: 16, position: 'sticky', left: 0 }}>
                Add elements and set their animation timing
              </div>
            )}
            {items.map((item) => {
              const leftPx = item.startTime * zoom;
              
              // Standard Enter duration
              const enterWidth = item.duration * zoom;
              
              // Total lifecycle duration including delays
              const emphasisDur = (item.emphasisType && item.emphasisType !== 'none') ? (item.emphasisDuration || 600) / 1000 : 0;
              const emphasisDelay = (item.emphasisType && item.emphasisType !== 'none') ? (item.emphasisDelay || 300) / 1000 : 0;
              const exitDur = (item.exitType && item.exitType !== 'none') ? (item.exitDuration || 800) / 1000 : 0;
              const exitDelay = (item.exitType && item.exitType !== 'none') ? (item.exitDelay || 2000) / 1000 : 0;
              const totalItemLife = item.duration + emphasisDelay + emphasisDur + exitDelay + exitDur;
              const totalWidthPx = Math.max(totalItemLife * zoom, 10);
              
              return (
                <div className="timeline-track" key={item.id}>
                  <div className="timeline-track-label-wrap">
                    <span className="timeline-track-label" title={item.name}>{item.name}</span>
                  </div>
                  <div className="timeline-track-bar-container">
                    <div
                      className={`capcut-clip type-${item.type} ${selectedId === item.id ? 'selected' : ''}`}
                      style={{ left: `${leftPx}px`, width: `${totalWidthPx}px` }}
                      onMouseDown={(e) => handleTrackMouseDown(e, item)}
                    >
                      <div className="clip-handle clip-handle-left" onMouseDown={(e) => handleTrimLeft(e, item)} />
                      <div className="clip-content">
                        <span className="clip-name">{item.animation}</span>
                      </div>
                      <div className="clip-handle clip-handle-right" onMouseDown={(e) => handleTrimRight(e, item)} />
                      
                      {/* Visual indicator for enter phase vs total life */}
                      {totalItemLife > item.duration && (
                        <div className="clip-enter-phase" style={{ width: `${enterWidth}px` }} />
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
