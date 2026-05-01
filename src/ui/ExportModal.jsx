import { useState } from 'react';
import { Download, X } from 'lucide-react';

/**
 * Export Modal — shows export progress and controls
 */
export default function ExportModal({ onClose, onExport, isExporting, exportProgress, onCancel }) {
  const [fps, setFps] = useState(60);
  const [quality, setQuality] = useState(8_000_000); // 8 Mbps
  const [format, setFormat] = useState('webm');
  
  // Check if browser natively supports MP4 recording
  const isMp4Supported = typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('video/mp4');

  return (
    <div className="modal-overlay" onClick={!isExporting ? onClose : undefined} id="export-modal">
      <div className="modal" onClick={e => e.stopPropagation()}>
        {!isExporting ? (
          <>
            <h2>Export Animation</h2>
            <p>
              Export your whiteboard animation as a video file.
            </p>
            <div className="prop-row">
              <span className="prop-label">Format</span>
              <select 
                value={format} 
                onChange={e => setFormat(e.target.value)}
                style={{ background: 'var(--bg-input)', color: '#fff', border: '1px solid var(--border)', borderRadius: 4, padding: '4px 8px' }}
              >
                <option value="webm">WebM (Recommended)</option>
                <option value="mp4">MP4 (Best Compatibility)</option>
              </select>
            </div>
            
            {format === 'mp4' && !isMp4Supported && (
              <div style={{ background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', padding: '10px 14px', borderRadius: 6, fontSize: 13, marginBottom: 16, border: '1px solid rgba(239, 68, 68, 0.3)', lineHeight: 1.4 }}>
                <strong>Note:</strong> Your browser (Chrome/Firefox) does not natively support MP4 recording. The engine will safely fallback to WebM format to ensure your video is saved.
              </div>
            )}

            <div className="prop-row">
              <span className="prop-label">Quality</span>
              <select 
                value={quality} 
                onChange={e => setQuality(Number(e.target.value))}
                style={{ background: 'var(--bg-input)', color: '#fff', border: '1px solid var(--border)', borderRadius: 4, padding: '4px 8px' }}
              >
                <option value={15_000_000}>Ultra (15 Mbps)</option>
                <option value={8_000_000}>High (8 Mbps)</option>
                <option value={4_000_000}>Standard (4 Mbps)</option>
                <option value={2_000_000}>Draft (2 Mbps)</option>
              </select>
            </div>
            <div className="prop-row">
              <span className="prop-label">Framerate</span>
              <select 
                value={fps} 
                onChange={e => setFps(Number(e.target.value))}
                style={{ background: 'var(--bg-input)', color: '#fff', border: '1px solid var(--border)', borderRadius: 4, padding: '4px 8px' }}
              >
                <option value={60}>60 FPS (Smooth)</option>
                <option value={30}>30 FPS (Standard)</option>
                <option value={24}>24 FPS (Cinematic)</option>
              </select>
            </div>
            <div className="prop-row">
              <span className="prop-label">Resolution</span>
              <span style={{ fontSize: 13, color: 'var(--text-primary)' }}>1280 × 720</span>
            </div>
            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={onClose} id="export-cancel">
                Cancel
              </button>
              <button className="btn btn-primary" onClick={() => onExport({ format, fps, quality })} id="export-start">
                <Download size={14} />
                Start Export
              </button>
            </div>
          </>
        ) : (
          <>
            <h2>Exporting…</h2>
            <p>
              Recording animation frames. Please wait — do not close this window.
            </p>
            <div className="progress-bar">
              <div className="progress-bar-fill" style={{ width: `${exportProgress}%` }} />
            </div>
            <div style={{ textAlign: 'center', fontSize: 14, fontWeight: 700, color: 'var(--accent)', marginBottom: 8 }}>
              {exportProgress}%
            </div>
            <div className="modal-actions">
              <button className="btn btn-danger" onClick={onCancel} id="export-abort">
                <X size={14} />
                Cancel Export
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
