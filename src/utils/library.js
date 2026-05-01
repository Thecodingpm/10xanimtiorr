export const saveAssetToLibrary = (name, type, dataUrl) => {
  try {
    const stored = localStorage.getItem('animation_tool_assets');
    const assets = stored ? JSON.parse(stored) : [];
    const newAsset = { id: Date.now().toString(), name, type, url: dataUrl };
    assets.unshift(newAsset);
    localStorage.setItem('animation_tool_assets', JSON.stringify(assets));
  } catch (e) { 
    console.error("Storage error:", e); 
  }
};
