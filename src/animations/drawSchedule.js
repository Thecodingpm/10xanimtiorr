const DRAWABLE_TYPES = ['line', 'rect', 'circle', 'polygon', 'polyline', 'ellipse'];
const MIN_PATH_LENGTH = 20;
const MIN_SEGMENT_DURATION = 0.12;
const MAX_SEGMENT_DURATION = 2.5;
const DEFAULT_GAP = 0.12;
const DEFAULT_OVERLAP = 0.82;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export const getOrderedDrawablePaths = (fabricObj) => {
  const all = [];
  const collect = (obj) => {
    if (!obj) return;
    if (obj.type === 'group' || obj._objects) {
      obj._objects.forEach(collect);
      return;
    }
    if (obj.path || DRAWABLE_TYPES.includes(obj.type)) {
      all.push(obj);
    }
  };

  collect(fabricObj);

  const meaningful = all.filter((path) => (path._pathLength || 0) >= MIN_PATH_LENGTH);
  return meaningful.length > 0 ? meaningful : all;
};

const getScheduleEnd = (durations, gap, overlapFactor) => {
  let cursor = 0;
  let end = 0;

  durations.forEach((duration) => {
    end = cursor + duration;
    cursor += duration * overlapFactor + gap;
  });

  return end;
};

export const buildDrawSchedule = (paths, duration, { startTime = 0, gap = DEFAULT_GAP, overlapFactor = DEFAULT_OVERLAP } = {}) => {
  if (!paths.length) {
    return {
      segments: [],
      endTime: startTime,
      totalPathLength: 0,
      gap: 0,
      overlapFactor,
    };
  }

  const totalPathLength = paths.reduce((sum, path) => sum + Math.max(path._pathLength || 0, 1), 0);
  const durationBudget = Math.max(duration, 0.1);
  const rawDurations = paths.map((path) => {
    const length = Math.max(path._pathLength || 0, 1);
    const weighted = (length / totalPathLength) * durationBudget;
    return clamp(weighted, MIN_SEGMENT_DURATION, MAX_SEGMENT_DURATION);
  });

  const rawEnd = getScheduleEnd(rawDurations, gap, overlapFactor);
  const scale = rawEnd > 0 ? durationBudget / rawEnd : 1;
  const scaledGap = gap * scale;
  const durations = rawDurations.map((value) => value * scale);

  let cursor = startTime;
  const segments = paths.map((path, index) => {
    const segment = {
      path,
      duration: durations[index],
      startTime: cursor,
      endTime: cursor + durations[index],
    };
    cursor += durations[index] * overlapFactor + scaledGap;
    return segment;
  });

  return {
    segments,
    endTime: segments[segments.length - 1]?.endTime ?? startTime,
    totalPathLength,
    gap: scaledGap,
    overlapFactor,
  };
};

export const estimateDrawDurationForPaths = (paths) => {
  if (!paths.length) return 2.5;

  const totalPathLength = paths.reduce((sum, path) => sum + Math.max(path._pathLength || 0, 1), 0);
  const estimate = 0.85 + paths.length * 0.28 + totalPathLength / 900;
  return clamp(estimate, 2.5, 12);
};

export const estimateDrawDurationForObject = (fabricObj) => {
  return estimateDrawDurationForPaths(getOrderedDrawablePaths(fabricObj));
};
