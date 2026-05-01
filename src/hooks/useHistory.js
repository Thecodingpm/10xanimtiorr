import { useState, useCallback, useRef } from 'react';

export default function useHistory(initialState) {
  const [state, setState] = useState(initialState);
  const historyRef = useRef([initialState]);
  const histIdxRef = useRef(0);
  const [historyMeta, setHistoryMeta] = useState({ index: 0, length: 1 });

  const syncHistoryMeta = useCallback(() => {
    setHistoryMeta({
      index: histIdxRef.current,
      length: historyRef.current.length,
    });
  }, []);

  const set = useCallback((newState) => {
    const h = historyRef.current;
    const i = histIdxRef.current;
    const next = [...h.slice(0, i + 1), newState].slice(-50);
    historyRef.current = next;
    histIdxRef.current = next.length - 1;
    setState(newState);
    syncHistoryMeta();
  }, [syncHistoryMeta]);

  const undo = useCallback(() => {
    if (histIdxRef.current <= 0) return;
    histIdxRef.current -= 1;
    setState(historyRef.current[histIdxRef.current]);
    syncHistoryMeta();
  }, [syncHistoryMeta]);

  const redo = useCallback(() => {
    if (histIdxRef.current >= historyRef.current.length - 1) return;
    histIdxRef.current += 1;
    setState(historyRef.current[histIdxRef.current]);
    syncHistoryMeta();
  }, [syncHistoryMeta]);

  return {
    state,
    set,
    undo,
    redo,
    canUndo: historyMeta.index > 0,
    canRedo: historyMeta.index < historyMeta.length - 1,
  };
}
