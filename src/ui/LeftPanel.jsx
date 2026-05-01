import { useRef, useState } from 'react';
import {
  Type, Square, Minus, ArrowRight, Upload, Image as ImageIcon,
  Trash2, ChevronUp, ChevronDown, Layers, Circle, Loader
} from 'lucide-react';
import * as ImageTracer from 'imagetracerjs';
import { saveAssetToLibrary } from '../utils/library';

export default function LeftPanel({
  items, selectedId, onSelectItem,
  onAddText, onAddRect, onAddLine, onAddArrow, onAddCircle, onLoadSVG, onLoadImage,
  onRemoveItem, onBringForward, onSendBackward,
}) {
  const fileRef = useRef(null);
  const [dragOver, setDragOver] = useState(false);
  const [isTracing, setIsTracing] = useState(false);

  const processFile = (file) => {
    if (!file) return;
    if (file.type === 'image/svg+xml' || file.name.endsWith('.svg')) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const svgStr = ev.target.result;
        onLoadSVG(svgStr);
        saveAssetToLibrary(file.name, 'image/svg+xml', `data:image/svg+xml;base64,${btoa(svgStr)}`);
      };
      reader.readAsText(file);
    } else if (file.type.startsWith('image/')) {
      // Auto-trace PNG/JPG to SVG
      setIsTracing(true);
      const reader = new FileReader();
      reader.onload = (ev) => {
        const dataUrl = ev.target.result;
        
        // Downscale image before tracing to prevent browser freeze
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          const maxDim = 400; // max width/height
          let w = img.width;
          let h = img.height;
          
          if (w > maxDim || h > maxDim) {
            const ratio = Math.min(maxDim / w, maxDim / h);
            w *= ratio;
            h *= ratio;
          }
          
          canvas.width = w;
          canvas.height = h;
          // Draw white background so transparent PNGs don't trace weirdly
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          
          const imgData = ctx.getImageData(0, 0, w, h);
          
          // Use setTimeout so the UI loader has a chance to render
          setTimeout(() => {
            try {
              const svgString = ImageTracer.imagedataToSVG(imgData, 'posterized2');
              setIsTracing(false);
              onLoadSVG(svgString);
              saveAssetToLibrary(file.name + '.svg', 'image/svg+xml', `data:image/svg+xml;base64,${btoa(svgString)}`);
            } catch (err) {
              console.error('Tracing failed:', err);
              setIsTracing(false);
            }
          }, 100);
        };
        img.onerror = () => setIsTracing(false);
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSVGUpload = (e) => {
    processFile(e.target.files?.[0]);
    e.target.value = '';
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    processFile(e.dataTransfer.files?.[0]);
  };

  const typeIcons = {
    text: <Type size={14} />,
    svg: <ImageIcon size={14} />,
    shape: <Square size={14} />,
  };

  return (
    <div className="panel" style={{ width: '100%', height: '100%' }} id="left-panel">
      <div className="panel-header">Add Elements</div>

      {/* Tool Grid */}
      <div className="panel-section">
        <div className="tool-grid">
          <button className="tool-btn" onClick={() => onAddText('Text')} id="add-text">
            <Type size={20} />
            Text
          </button>
          <button className="tool-btn" onClick={onAddRect} id="add-rect">
            <Square size={20} />
            Rectangle
          </button>
          <button className="tool-btn" onClick={onAddLine} id="add-line">
            <Minus size={20} />
            Line
          </button>
          <button className="tool-btn" onClick={onAddArrow} id="add-arrow">
            <ArrowRight size={20} />
            Arrow
          </button>
          <button className="tool-btn" onClick={onAddCircle} id="add-circle">
            <Circle size={20} />
            Circle
          </button>
        </div>
      </div>

      {/* SVG Upload */}
      <div className="panel-section">
        <div className="panel-section-title">Import Image</div>
        <div
          className={`upload-zone ${dragOver ? 'drag-over' : ''} ${isTracing ? 'tracing' : ''}`}
          onClick={() => !isTracing && fileRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          id="svg-upload"
          style={{ cursor: isTracing ? 'wait' : 'pointer', opacity: isTracing ? 0.7 : 1 }}
        >
          {isTracing ? (
            <>
              <Loader size={20} style={{ marginBottom: 4 }} className="animate-spin" />
              <div>Auto-tracing to SVG...</div>
            </>
          ) : (
            <>
              <Upload size={20} style={{ marginBottom: 4 }} />
              <div>Drop Image (SVG, PNG, JPG)</div>
            </>
          )}
        </div>
        <input ref={fileRef} type="file" accept=".svg,.png,.jpg,.jpeg" style={{ display: 'none' }} onChange={handleSVGUpload} />
      </div>

      {/* Layer List */}
      <div className="panel-section" style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div className="panel-section-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Layers size={12} /> Layers ({items.length})
        </div>
        <div className="panel-scroll">
          <div className="layer-list">
            {items.length === 0 && (
              <div className="empty-state">
                <Layers size={28} />
                <p>No elements yet.<br />Add text, shapes, or SVGs.</p>
              </div>
            )}
            {[...items].reverse().map((item) => (
              <div
                key={item.id}
                className={`layer-item ${selectedId === item.id ? 'selected' : ''}`}
                onClick={() => onSelectItem(item.id)}
              >
                <div className="layer-icon">
                  {typeIcons[item.type] || <Square size={14} />}
                </div>
                <span className="layer-label">{item.name}</span>
                <div className="layer-actions">
                  <button className="btn btn-icon" style={{ width: 24, height: 24, padding: 0 }}
                    onClick={(e) => { e.stopPropagation(); onBringForward(item.id); }}>
                    <ChevronUp size={12} />
                  </button>
                  <button className="btn btn-icon" style={{ width: 24, height: 24, padding: 0 }}
                    onClick={(e) => { e.stopPropagation(); onSendBackward(item.id); }}>
                    <ChevronDown size={12} />
                  </button>
                  <button className="btn btn-icon" style={{ width: 24, height: 24, padding: 0 }}
                    onClick={(e) => { e.stopPropagation(); onRemoveItem(item.id); }}>
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
