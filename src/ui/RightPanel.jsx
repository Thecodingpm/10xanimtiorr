import { Settings, Palette } from 'lucide-react';

/**
 * Right Panel — properties editor for selected object + animation settings
 */
export default function RightPanel({
  selectedItem, onUpdateItem, bgColor, onSetBgColor,
}) {
  if (!selectedItem) {
    return (
      <div className="panel panel-right" style={{ width: '100%', height: '100%' }} id="right-panel">
        <div className="panel-header">Properties</div>
        <div className="panel-section">
          <div className="panel-section-title"><Palette size={12} style={{ marginRight: 4 }} />Scene Background</div>
          <div className="prop-row">
            <span className="prop-label">Color</span>
            <div style={{ display: 'flex', gap: 8, flex: 1 }}>
              <input type="color" className="prop-color" value={bgColor} onChange={e => onSetBgColor(e.target.value)} id="bg-color" />
              <input type="text" className="prop-input" value={bgColor} onChange={e => onSetBgColor(e.target.value)}
                style={{ flex: 1, fontFamily: 'monospace', fontSize: 11 }} />
            </div>
          </div>
        </div>
        <div className="empty-state" style={{ marginTop: 40 }}>
          <Settings size={28} />
          <p>Select an element to<br />edit its properties</p>
        </div>
      </div>
    );
  }

  const { id, type, name, startTime, duration, animation } = selectedItem;

  return (
    <div className="panel panel-right" style={{ width: '100%', height: '100%' }} id="right-panel">
      <div className="panel-header">Properties</div>

      {/* Object Info */}
      <div className="panel-section">
        <div className="panel-section-title">Element</div>
        <div className="prop-row">
          <span className="prop-label">Name</span>
          <input type="text" className="prop-input" value={name}
            onChange={e => onUpdateItem(id, { name: e.target.value })} id="prop-name" />
        </div>
        <div className="prop-row">
          <span className="prop-label">Type</span>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)', textTransform: 'capitalize' }}>{type}</span>
        </div>
      </div>

      {/* Appearance */}
      <div className="panel-section">
        <div className="panel-section-title">Appearance</div>
        {type === 'text' && (
          <>
            <div className="prop-row">
              <span className="prop-label">Copy</span>
              <input
                type="text"
                className="prop-input"
                value={selectedItem.text || ''}
                onChange={e => onUpdateItem(id, { text: e.target.value, name: e.target.value.substring(0, 20) || 'Text' })}
                id="prop-text"
              />
            </div>
            <div className="prop-row">
              <span className="prop-label">Font Size</span>
              <input type="number" className="prop-input" value={selectedItem.fontSize || 36} min={8} max={200}
                onChange={e => onUpdateItem(id, { fontSize: parseInt(e.target.value) || 36 })} id="prop-fontsize" />
            </div>
            <div className="prop-row">
              <span className="prop-label">Color</span>
              <input type="color" className="prop-color" value={selectedItem.fill || '#1a1a2e'}
                onChange={e => onUpdateItem(id, { fill: e.target.value })} id="prop-text-color" />
            </div>
          </>
        )}
        {(type === 'shape') && (
          <>
            <div className="prop-row">
              <span className="prop-label">Stroke</span>
              <input type="color" className="prop-color" value={selectedItem.stroke || '#6366f1'}
                onChange={e => onUpdateItem(id, { stroke: e.target.value })} id="prop-stroke" />
            </div>
            <div className="prop-row">
              <span className="prop-label">Width</span>
              <input type="number" className="prop-input" value={selectedItem.strokeWidth || 3} min={1} max={20}
                onChange={e => onUpdateItem(id, { strokeWidth: parseInt(e.target.value) || 3 })} id="prop-stroke-width" />
            </div>
            <div className="prop-row">
              <span className="prop-label">Fill</span>
              <input type="color" className="prop-color" value={selectedItem.fill || '#fffdf7'}
                onChange={e => onUpdateItem(id, { fill: e.target.value })} id="prop-fill" />
            </div>
          </>
        )}
      </div>

      {/* Enter Animation */}
      <div className="panel-section">
        <div className="panel-section-title">Enter Animation</div>
        <div className="prop-row">
          <span className="prop-label">Effect</span>
          <select className="prop-select" value={animation}
            onChange={e => onUpdateItem(id, { animation: e.target.value })} id="prop-animation">
            <option value="draw">Draw</option>
            <option value="fade">Fade In</option>
            <option value="slide">Slide Up</option>
          </select>
        </div>
        <div className="prop-row">
          <span className="prop-label">Start (s)</span>
          <input type="number" className="prop-input" value={startTime} min={0} step={0.1}
            onChange={e => onUpdateItem(id, { startTime: parseFloat(e.target.value) || 0 })} id="prop-start" />
        </div>
        <div className="prop-row">
          <span className="prop-label">Duration (s)</span>
          <input type="number" className="prop-input" value={duration} min={0.1} step={0.1}
            onChange={e => onUpdateItem(id, { duration: parseFloat(e.target.value) || 1 })} id="prop-duration" />
        </div>
      </div>

      {/* Emphasis Animation */}
      <div className="panel-section">
        <div className="panel-section-title">Emphasis Animation</div>
        <div className="prop-row">
          <span className="prop-label">Effect</span>
          <select className="prop-select" value={selectedItem.emphasisType || 'none'}
            onChange={e => onUpdateItem(id, { emphasisType: e.target.value })}>
            <option value="none">None</option>
            <option value="pulse">Pulse</option>
            <option value="bounce">Bounce</option>
            <option value="wiggle">Wiggle</option>
            <option value="highlight">Highlight</option>
          </select>
        </div>
        {selectedItem.emphasisType && selectedItem.emphasisType !== 'none' && (
          <>
            <div className="prop-row">
              <span className="prop-label">Delay (s)</span>
              <input type="number" className="prop-input" value={(selectedItem.emphasisDelay || 300) / 1000} min={0} step={0.1}
                onChange={e => onUpdateItem(id, { emphasisDelay: (parseFloat(e.target.value) || 0) * 1000 })} />
            </div>
            <div className="prop-row">
              <span className="prop-label">Duration (s)</span>
              <input type="number" className="prop-input" value={(selectedItem.emphasisDuration || 600) / 1000} min={0.1} step={0.1}
                onChange={e => onUpdateItem(id, { emphasisDuration: (parseFloat(e.target.value) || 0.6) * 1000 })} />
            </div>
          </>
        )}
      </div>

      {/* Exit Animation */}
      <div className="panel-section">
        <div className="panel-section-title">Exit Animation</div>
        <div className="prop-row">
          <span className="prop-label">Effect</span>
          <select className="prop-select" value={selectedItem.exitType || 'none'}
            onChange={e => onUpdateItem(id, { exitType: e.target.value })}>
            <option value="none">None</option>
            <option value="fade">Fade Out</option>
            <option value="slide">Slide Away</option>
            <option value="shrink">Shrink</option>
            <option value="erase">Erase (Reverse Draw)</option>
          </select>
        </div>
        {selectedItem.exitType && selectedItem.exitType !== 'none' && (
          <>
            <div className="prop-row">
              <span className="prop-label">Delay (s)</span>
              <input type="number" className="prop-input" value={(selectedItem.exitDelay || 2000) / 1000} min={0} step={0.1}
                onChange={e => onUpdateItem(id, { exitDelay: (parseFloat(e.target.value) || 0) * 1000 })} />
            </div>
            <div className="prop-row">
              <span className="prop-label">Duration (s)</span>
              <input type="number" className="prop-input" value={(selectedItem.exitDuration || 800) / 1000} min={0.1} step={0.1}
                onChange={e => onUpdateItem(id, { exitDuration: (parseFloat(e.target.value) || 0.8) * 1000 })} />
            </div>
          </>
        )}
      </div>

      {/* Canvas BG */}
      <div className="panel-section">
        <div className="panel-section-title"><Palette size={12} style={{ marginRight: 4 }} />Scene Background</div>
        <div className="prop-row">
          <span className="prop-label">Color</span>
          <div style={{ display: 'flex', gap: 8, flex: 1 }}>
            <input type="color" className="prop-color" value={bgColor} onChange={e => onSetBgColor(e.target.value)} id="bg-color-picker" />
            <input type="text" className="prop-input" value={bgColor} onChange={e => onSetBgColor(e.target.value)} style={{ flex: 1, fontFamily: 'monospace', fontSize: 11 }} id="bg-color-text" />
          </div>
        </div>
      </div>
    </div>
  );
}
