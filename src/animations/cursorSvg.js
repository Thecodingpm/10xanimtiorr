const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-5 -5 100 100" width="80" height="80">
  <!-- Rotated so it points naturally from the bottom right to the top left (origin 0,0) -->
  <g transform="rotate(-25 0 0)">
    <!-- Pointy Tip -->
    <path d="M 0 0 L 8 20 L -8 20 Z" fill="#1e1e1e" />
    <!-- Cone/Cap base -->
    <path d="M 10 20 L -10 20 L -14 45 L 14 45 Z" fill="#334155" />
    <!-- Main Body -->
    <rect x="-14" y="45" width="28" height="90" fill="#f8fafc" rx="4" stroke="#1e1e1e" stroke-width="2"/>
    <!-- Black cap piece at back -->
    <rect x="-14" y="115" width="28" height="20" fill="#1e1e1e" rx="4"/>
    <!-- Label -->
    <text x="50" y="-2" font-family="Arial, sans-serif" font-weight="900" font-size="12" fill="#64748b" transform="rotate(90)">MARKER</text>
  </g>
</svg>`;

export const HAND_CURSOR_URL = `data:image/svg+xml;utf8,${encodeURIComponent(SVG)}`;
