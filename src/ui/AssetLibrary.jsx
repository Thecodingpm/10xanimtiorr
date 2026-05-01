import React, { useState, useEffect } from 'react';
import { Upload, Trash2, Search, Library, Image as ImageIcon } from 'lucide-react';

export default function AssetLibrary({ onAddToCanvas }) {
  // 1. Asset Library State
  const [assets, setAssets] = useState([]);
  const [selectedAssetId, setSelectedAssetId] = useState(null);
  const [svgColors, setSvgColors] = useState([]); // Array of { original, hex }
  const [editedSvgUrl, setEditedSvgUrl] = useState(null);
  const [previewSvgUrl, setPreviewSvgUrl] = useState(null);
  const [assetStyle, setAssetStyle] = useState('full'); // full, outline, silhouette
  
  // Search
  const [searchQuery, setSearchQuery] = useState('');

  // Load from localStorage
  useEffect(() => {
    try {
      const stored = localStorage.getItem('animation_tool_assets');
      if (stored) {
        setAssets(JSON.parse(stored));
      }
    } catch (e) {
      console.error("Failed to load assets", e);
    }
  }, []);

  const saveAssets = (newAssets) => {
    setAssets(newAssets);
    try {
      localStorage.setItem('animation_tool_assets', JSON.stringify(newAssets));
    } catch (e) {
      console.error("Storage limit reached", e);
      alert("Storage limit reached! Please delete some assets.");
    }
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (ev) => {
      const newAsset = {
        id: Date.now().toString(),
        name: file.name,
        type: file.type,
        url: ev.target.result
      };
      saveAssets([newAsset, ...assets]);
      handleSelectAsset(newAsset);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const colorToHex = (color) => {
    if (color.startsWith('#')) {
      return color.length === 4 
        ? '#' + color[1]+color[1]+color[2]+color[2]+color[3]+color[3] 
        : color.toLowerCase();
    }
    const match = color.match(/\d+/g);
    if (!match || match.length < 3) return '#000000';
    const r = parseInt(match[0]).toString(16).padStart(2, '0');
    const g = parseInt(match[1]).toString(16).padStart(2, '0');
    const b = parseInt(match[2]).toString(16).padStart(2, '0');
    return `#${r}${g}${b}`;
  };

  const handleSelectAsset = (asset) => {
    setSelectedAssetId(asset.id);
    setEditedSvgUrl(asset.url);
    setAssetStyle('full');
    
    if (asset.type.includes('svg') || asset.name.endsWith('.svg')) {
      try {
        const base64Data = asset.url.split(',')[1];
        const svgText = atob(base64Data);
        const hexMatches = svgText.match(/#[0-9a-fA-F]{3,6}\b/gi) || [];
        const rgbMatches = svgText.match(/rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*[\d.]+)?\s*\)/gi) || [];
        const allMatches = [...hexMatches, ...rgbMatches];
        
        if (allMatches.length > 0) {
          const unique = [...new Set(allMatches)];
          setSvgColors(unique.map(c => ({ original: c, hex: colorToHex(c) })));
        } else {
          setSvgColors([]);
        }
      } catch (e) { console.error(e); setSvgColors([]); }
    } else {
      setSvgColors([]);
    }
  };

  const handleAssetColorChange = (originalColor, newHex) => {
    const asset = assets.find(a => a.id === selectedAssetId);
    if (!asset) return;
    try {
      const base64Data = asset.url.split(',')[1];
      let svgText = atob(base64Data);
      
      const safeOriginal = originalColor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(safeOriginal, 'gi');
      svgText = svgText.replace(regex, newHex);
      
      const newUrl = `data:image/svg+xml;base64,${btoa(svgText)}`;
      setEditedSvgUrl(newUrl);
      
      setSvgColors(prev => prev.map(c => 
        c.original === originalColor ? { original: newHex, hex: newHex } : c
      ));
      
      const newAssets = assets.map(a => a.id === selectedAssetId ? { ...a, url: newUrl } : a);
      saveAssets(newAssets);
    } catch(e) { console.error("Color replacement failed", e); }
  };

  const applySvgStyle = (svgText, style) => {
    if (style === 'full') return svgText;
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(svgText, "image/svg+xml");
      const elements = doc.querySelectorAll('path, circle, rect, polygon, ellipse, line, polyline');
      
      elements.forEach(el => {
        if (style === 'outline') {
          el.setAttribute('fill', 'none');
          if (!el.getAttribute('stroke') || el.getAttribute('stroke') === 'none') {
            el.setAttribute('stroke', '#000000');
            el.setAttribute('stroke-width', '2');
          }
        } else if (style === 'silhouette') {
          el.setAttribute('fill', '#000000');
          el.setAttribute('stroke', 'none');
        }
      });
      return new XMLSerializer().serializeToString(doc.documentElement);
    } catch(e) {
      console.error('Style apply failed', e);
      return svgText;
    }
  };

  useEffect(() => {
    if (!editedSvgUrl) {
      setPreviewSvgUrl(null);
      return;
    }
    try {
      const base64Data = editedSvgUrl.split(',')[1];
      const rawSvg = atob(base64Data);
      const styledSvg = applySvgStyle(rawSvg, assetStyle);
      setPreviewSvgUrl(`data:image/svg+xml;base64,${btoa(styledSvg)}`);
    } catch(e) {
      setPreviewSvgUrl(editedSvgUrl);
    }
  }, [editedSvgUrl, assetStyle]);

  const handleDeleteAsset = (id, e) => {
    e.stopPropagation();
    saveAssets(assets.filter(a => a.id !== id));
    if (selectedAssetId === id) setSelectedAssetId(null);
  };

  const handleAddAssetToCanvas = () => {
    if (!onAddToCanvas || !editedSvgUrl) return;
    const base64Data = editedSvgUrl.split(',')[1];
    const rawSvg = atob(base64Data);
    const styledSvg = applySvgStyle(rawSvg, assetStyle);
    onAddToCanvas(styledSvg);
  };

  const filteredAssets = assets.filter(a => a.name.toLowerCase().includes(searchQuery.toLowerCase()));

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20, color: 'var(--text-primary, #fff)', fontFamily: 'sans-serif', background: 'var(--bg-base, #090a0c)', height: '100%' }}>
      
      {/* ─── Header ─── */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ display: 'flex', alignItems: 'center', gap: 10, margin: 0, fontSize: 20, fontWeight: 700 }}>
          <Library size={20} color="var(--primary, #6366f1)" /> Your Assets
        </h2>
        
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', paddingRight: 40 }}>
          <div style={{ position: 'relative' }}>
             <Search size={14} style={{ position: 'absolute', left: 12, top: 9, color: '#a1a1aa' }} />
             <input 
               type="text" 
               placeholder="Search assets..." 
               value={searchQuery} 
               onChange={e => setSearchQuery(e.target.value)} 
               style={{ padding: '6px 12px 6px 32px', borderRadius: 6, background: 'var(--bg-surface, #14151a)', border: '1px solid var(--border)', color: '#fff', width: 220, fontSize: 13 }} 
             />
          </div>
          
          <label style={{ 
            display: 'flex', alignItems: 'center', gap: 6, 
            padding: '6px 14px', background: 'var(--primary, #6366f1)', color: '#fff', 
            borderRadius: 6, cursor: 'pointer', fontSize: 13, fontWeight: 600, transition: '0.2s', border: 'none'
          }}>
            <Upload size={14} /> Upload
            <input 
              type="file" 
              accept=".svg, .png, image/svg+xml, image/png" 
              onChange={handleFileUpload} 
              style={{ display: 'none' }} 
            />
          </label>
        </div>
      </div>

      {/* ─── Grid ─── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 16, flex: 1, overflowY: 'auto', alignContent: 'start', paddingRight: 8, paddingBottom: 20 }}>
        {assets.length === 0 ? (
          <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: 160, color: 'var(--text-secondary, #a1a1aa)', border: '2px dashed var(--border)', borderRadius: 12 }}>
            <ImageIcon size={32} opacity={0.5} style={{ marginBottom: 12 }} />
            <span style={{ fontSize: 14 }}>Your library is empty.</span>
            <span style={{ fontSize: 12, opacity: 0.7, marginTop: 4 }}>Upload an SVG or PNG to get started.</span>
          </div>
        ) : filteredAssets.length === 0 ? (
          <div style={{ gridColumn: '1 / -1', color: 'var(--text-secondary)', textAlign: 'center', padding: 40 }}>
            No assets match your search.
          </div>
        ) : (
          filteredAssets.map(asset => (
            <div key={asset.id} onClick={() => handleSelectAsset(asset)} style={{ 
              position: 'relative', border: `2px solid ${selectedAssetId === asset.id ? 'var(--primary, #6366f1)' : 'transparent'}`, borderRadius: 8, 
              padding: 10, background: 'var(--bg-surface, #14151a)', display: 'flex', flexDirection: 'column', alignItems: 'center',
              boxShadow: selectedAssetId === asset.id ? '0 0 0 2px rgba(99, 102, 241, 0.2)' : '0 2px 4px rgba(0,0,0,0.1)', 
              cursor: 'pointer', transition: 'all 0.15s ease'
            }}>
              <div style={{ width: '100%', height: 70, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
                <img src={asset.url} alt={asset.name} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
              </div>
              <div style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', width: '100%', textAlign: 'center', color: '#e2e8f0', fontWeight: 500 }}>
                {asset.name}
              </div>
              <button 
                onClick={(e) => handleDeleteAsset(asset.id, e)}
                title="Delete Asset"
                style={{ 
                  position: 'absolute', top: -6, right: -6, background: '#ef4444', 
                  border: 'none', color: '#fff', borderRadius: '50%', width: 20, height: 20, 
                  display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                  boxShadow: '0 2px 4px rgba(0,0,0,0.2)', opacity: selectedAssetId === asset.id ? 1 : 0.7, transition: '0.2s'
                }}
              >
                <Trash2 size={10} />
              </button>
            </div>
          ))
        )}
      </div>

      {/* ─── Editor Panel ─── */}
      {selectedAssetId && (
        <div style={{ marginTop: 'auto', padding: 16, background: 'var(--bg-surface, #14151a)', borderRadius: 10, border: '1px solid var(--border)', display: 'flex', gap: 24, boxShadow: '0 -10px 40px rgba(0,0,0,0.2)' }}>
          <div style={{ width: 100, height: 100, background: '#1e1f26', borderRadius: 6, padding: 12, border: '1px solid var(--border)' }}>
             <img src={previewSvgUrl || editedSvgUrl} style={{ width: '100%', height: '100%', objectFit: 'contain' }} alt="Selected" />
          </div>
          
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Asset Editor</h3>
              <button 
                onClick={handleAddAssetToCanvas}
                style={{ background: 'var(--primary, #6366f1)', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: 6, cursor: 'pointer', fontWeight: 700, fontSize: 13, boxShadow: '0 4px 12px rgba(99, 102, 241, 0.3)' }}
              >
                Add to Canvas
              </button>
            </div>
            
            <div style={{ display: 'flex', gap: 24 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>Render Style</span>
                <select 
                  value={assetStyle} 
                  onChange={e => setAssetStyle(e.target.value)}
                  style={{ padding: '6px 10px', background: '#090a0c', border: '1px solid var(--border)', color: '#fff', borderRadius: 6, fontSize: 13, minWidth: 140 }}
                >
                  <option value="full">Full Color</option>
                  <option value="outline">Outline Only</option>
                  <option value="silhouette">Silhouette</option>
                </select>
              </div>

              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>Colors</span>
                {svgColors.length === 0 ? (
                  <div style={{ fontSize: 12, color: '#a1a1aa', padding: '4px 0' }}>No editable colors found.</div>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, opacity: assetStyle !== 'full' ? 0.3 : 1, pointerEvents: assetStyle !== 'full' ? 'none' : 'auto', maxHeight: 60, overflowY: 'auto', paddingRight: 8 }}>
                    {svgColors.map(colorObj => (
                      <label key={colorObj.original} style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#090a0c', padding: '4px 8px', borderRadius: 6, border: '1px solid var(--border)', cursor: 'pointer' }}>
                        <input 
                          type="color" 
                          value={colorObj.hex} 
                          onChange={(e) => handleAssetColorChange(colorObj.original, e.target.value)}
                          style={{ width: 16, height: 16, padding: 0, border: 'none', cursor: 'pointer', background: 'transparent' }}
                        />
                        <span style={{ fontSize: 11, fontFamily: 'monospace', color: '#e2e8f0', maxWidth: 50, overflow: 'hidden', textOverflow: 'ellipsis' }}>{colorObj.hex}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
