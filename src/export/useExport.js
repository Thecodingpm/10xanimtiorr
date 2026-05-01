import { useRef, useCallback, useState } from 'react';

/**
 * Export hook — records Fabric.js canvas animation to WebM video
 * Uses canvas.captureStream() + MediaRecorder API
 */
export function useExport() {
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const cancelRef = useRef(false);

  const exportVideo = useCallback(async ({ fabricRef, timelineRef, totalDuration, format = 'webm', fps = 60, quality = 8000000 }) => {
    const canvas = fabricRef.current;
    const tl = timelineRef.current;
    if (!canvas || !tl) {
      alert('Nothing to export. Build the animation first.');
      return;
    }

    setIsExporting(true);
    setExportProgress(0);
    cancelRef.current = false;

    try {
      // Get the lower canvas element (actual rendered canvas)
      const canvasEl = canvas.lowerCanvasEl || canvas.getElement();
      if (!canvasEl) throw new Error('Canvas element not found');

      const stream = canvasEl.captureStream(fps);

      // Pick format
      let mimeType = 'video/webm;codecs=vp9';
      let ext = 'webm';
      
      if (format === 'mp4') {
        if (MediaRecorder.isTypeSupported('video/mp4')) {
          mimeType = 'video/mp4';
          ext = 'mp4';
        } else {
          alert("MP4 is not natively supported by your browser's recording engine. Falling back to WebM.");
        }
      } else {
        if (MediaRecorder.isTypeSupported('video/webm;codecs=vp9')) {
          mimeType = 'video/webm;codecs=vp9';
        } else if (MediaRecorder.isTypeSupported('video/webm;codecs=vp8')) {
          mimeType = 'video/webm;codecs=vp8';
        } else if (MediaRecorder.isTypeSupported('video/webm')) {
          mimeType = 'video/webm';
        }
      }

      const recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: quality,
      });

      const chunks = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };

      const donePromise = new Promise((resolve) => {
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: mimeType });
          resolve(blob);
        };
      });

      // Reset timeline to start, forcing all visibility callbacks to trigger
      tl.pause();
      tl.seek(0, false);
      canvas.renderAll();

      recorder.start();
      
      // Play timeline in real-time so MediaRecorder captures the exact pacing and visible elements
      tl.play();

      // Monitor progress
      await new Promise((resolve) => {
        const updateProgress = setInterval(() => {
          if (cancelRef.current) {
            clearInterval(updateProgress);
            tl.pause();
            resolve();
            return;
          }
          
          const p = tl.progress();
          setExportProgress(Math.round(p * 100));
          
          // GSAP progress reaches exactly 1 when finished
          if (p === 1) {
            clearInterval(updateProgress);
            resolve();
          }
        }, 100);
      });

      recorder.stop();
      const blob = await donePromise;

      if (!cancelRef.current && blob.size > 0) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `whiteboard-animation-${Date.now()}.${ext}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }
    } catch (err) {
      console.error('Export failed:', err);
      alert('Export failed: ' + err.message);
    }

    setIsExporting(false);
    setExportProgress(0);
  }, []);

  const cancelExport = useCallback(() => { cancelRef.current = true; }, []);

  return { isExporting, exportProgress, exportVideo, cancelExport };
}
