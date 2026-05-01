import {
  Play, Pause, RotateCcw, Download, MousePointer2, Type, Square,
  Minus, ArrowRight, Undo2, Redo2, MonitorPlay, ChevronLeft, ChevronRight, Library
} from 'lucide-react';

export default function Header({
  tool, onSetTool, isPlaying,
  onPlay, onPause, onRestart,
  onExport, hasElements,
  onUndo, onRedo, canUndo, canRedo,
  scenes = [], activeSceneId, onAddScene, onSetScene,
  onToggleLibrary
}) {
  const activeSceneIndex = scenes.findIndex(s => s.id === activeSceneId);

  return (
    <header className="header" id="header">
      {/* Logo */}
      <div className="header-logo">
        <div className="logo-icon"><MonitorPlay size={16} /></div>
        <span>10x Animator</span>
      </div>

      <button className="btn btn-primary" style={{ marginLeft: 24, padding: '6px 12px' }} onClick={onToggleLibrary}>
        <Library size={14} /> Library
      </button>

      {/* Scene Switcher */}
      {scenes.length > 0 && (
        <div className="header-tools" style={{ padding: '4px 12px', gap: '8px', minWidth: 200, justifyContent: 'center', marginLeft: 32 }}>
          <button className="btn btn-icon" onClick={() => onSetScene(scenes[activeSceneIndex - 1].id)} disabled={activeSceneIndex <= 0}>
            <ChevronLeft size={16} />
          </button>
          <span style={{ fontSize: 13, fontWeight: 700, minWidth: 60, textAlign: 'center' }}>{scenes[activeSceneIndex]?.name}</span>
          <button className="btn btn-icon" onClick={() => onSetScene(scenes[activeSceneIndex + 1].id)} disabled={activeSceneIndex >= scenes.length - 1}>
            <ChevronRight size={16} />
          </button>
          <button className="btn btn-primary" style={{ padding: '4px 8px', fontSize: 11, marginLeft: 8 }} onClick={onAddScene}>
            + SCENE
          </button>
        </div>
      )}

      {/* Tool Switcher */}
      <div className="header-tools" style={{ marginLeft: 'auto' }}>
        <button
          className={`btn btn-icon ${tool === 'select' ? 'active' : ''}`}
          onClick={() => onSetTool('select')}
          data-tooltip="Select (V)"
          id="tool-select"
        >
          <MousePointer2 size={16} />
        </button>
        <button
          className={`btn btn-icon ${tool === 'text' ? 'active' : ''}`}
          onClick={() => onSetTool('text')}
          data-tooltip="Text (T)"
          id="tool-text"
        >
          <Type size={16} />
        </button>
        <button
          className={`btn btn-icon ${tool === 'rect' ? 'active' : ''}`}
          onClick={() => onSetTool('rect')}
          data-tooltip="Rectangle"
          id="tool-rect"
        >
          <Square size={16} />
        </button>
        <button
          className={`btn btn-icon ${tool === 'line' ? 'active' : ''}`}
          onClick={() => onSetTool('line')}
          data-tooltip="Line"
          id="tool-line"
        >
          <Minus size={16} />
        </button>
        <button
          className={`btn btn-icon ${tool === 'arrow' ? 'active' : ''}`}
          onClick={() => onSetTool('arrow')}
          data-tooltip="Arrow"
          id="tool-arrow"
        >
          <ArrowRight size={16} />
        </button>

        <div style={{ width: 1, height: 20, background: 'var(--border)', margin: '0 4px' }} />

        <button className="btn btn-icon" onClick={onUndo} disabled={!canUndo} data-tooltip="Undo" id="btn-undo">
          <Undo2 size={16} />
        </button>
        <button className="btn btn-icon" onClick={onRedo} disabled={!canRedo} data-tooltip="Redo" id="btn-redo">
          <Redo2 size={16} />
        </button>
      </div>

      {/* Actions */}
      <div className="header-actions">
        <button className="btn btn-icon" onClick={onRestart} disabled={!hasElements} data-tooltip="Restart" id="btn-restart">
          <RotateCcw size={16} />
        </button>
        <button
          className="btn btn-icon"
          onClick={isPlaying ? onPause : onPlay}
          disabled={!hasElements}
          data-tooltip={isPlaying ? 'Pause' : 'Play'}
          id="btn-play"
        >
          {isPlaying ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <button className="btn btn-primary" onClick={onExport} disabled={!hasElements} id="btn-export">
          <Download size={14} />
          Export
        </button>
      </div>
    </header>
  );
}
