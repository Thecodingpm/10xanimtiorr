import { useRef } from 'react';

/**
 * Canvas Workspace — mounts and displays the Fabric.js canvas
 */
export default function CanvasWorkspace({ canvasElRef, tool, onCanvasClick }) {
  const containerRef = useRef(null);

  return (
    <div
      className="canvas-workspace"
      id="canvas-workspace"
      ref={containerRef}
      onClick={(event) => {
        if (tool !== 'text' || !onCanvasClick) return;
        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect) return;
        onCanvasClick(event.clientX - rect.left, event.clientY - rect.top);
      }}
    >
      <div className="canvas-container">
        <canvas ref={canvasElRef} id="fabric-canvas" />
      </div>
    </div>
  );
}
