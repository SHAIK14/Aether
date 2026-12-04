/** Stroke icons on a 24×24 grid. */

const PATHS = {
  search: "M11 4 a7 7 0 1 0 0.01 0 M16 16 L21 21",
  plus: "M12 5 V19 M5 12 H19",
  x: "M6 6 L18 18 M18 6 L6 18",
  bell: "M6 16 V11 a6 6 0 0 1 12 0 V16 L20 18 H4 Z M10 21 H14",
  play: "M7 5 L19 12 L7 19 Z",
  pause: "M8 5 V19 M16 5 V19",
  stepFwd: "M6 5 L15 12 L6 19 Z M18 5 V19",
  stepBack: "M18 5 L9 12 L18 19 Z M6 5 V19",
  stop: "M6 6 H18 V18 H6 Z",
  replay: "M4 12 a8 8 0 1 0 2.5 -5.8 M4 4 V9 H9",
  gear: "M12 9 a3 3 0 1 0 0.01 0 M12 2 V5 M12 19 V22 M2 12 H5 M19 12 H22 M4.9 4.9 L7 7 M17 17 L19.1 19.1 M4.9 19.1 L7 17 M17 7 L19.1 4.9",
  eye: "M2 12 C5 6 19 6 22 12 C19 18 5 18 2 12 Z M12 9 a3 3 0 1 0 0.01 0",
  eyeOff: "M3 3 L21 21 M10.5 6.2 C15 5.6 20 8 22 12 C21.3 13.4 20.3 14.6 19 15.6 M6.6 6.7 C4.6 7.9 3 9.7 2 12 C5 18 13 19.6 17.4 17.3",
  trash: "M4 7 H20 M9 7 V4 H15 V7 M6 7 L7 20 H17 L18 7",
  lock: "M6 11 H18 V20 H6 Z M8 11 V8 a4 4 0 0 1 8 0 V11",
  unlock: "M6 11 H18 V20 H6 Z M8 11 V8 a4 4 0 0 1 7.5 -2",
  magnet: "M6 4 V12 a6 6 0 0 0 12 0 V4 M6 4 H10 V12 a2 2 0 0 0 4 0 V4 H18 M6 8 H10 M14 8 H18",
  cursor: "M5 3 L19 12 L12 13.5 L9 20 Z",
  layout1: "M4 4 H20 V20 H4 Z",
  layout2: "M4 4 H20 V20 H4 Z M12 4 V20",
  layout4: "M4 4 H20 V20 H4 Z M12 4 V20 M4 12 H20",
  link: "M10 14 L14 10 M9 7 L11 5 a4 4 0 0 1 6 6 L15 13 M15 17 L13 19 a4 4 0 0 1 -6 -6 L9 11",
  fit: "M4 9 V4 H9 M15 4 H20 V9 M20 15 V20 H15 M9 20 H4 V15",
  chart: "M4 20 V4 M4 20 H20 M8 16 V11 M12 16 V7 M16 16 V12",
  candles: "M7 4 V20 M5 8 H9 V16 H5 Z M17 4 V20 M15 6 H19 V12 H15 Z",
  list: "M8 6 H20 M8 12 H20 M8 18 H20 M4 6 H4.01 M4 12 H4.01 M4 18 H4.01",
  info: "M12 3 a9 9 0 1 0 0.01 0 M12 11 V17 M12 7.5 V8",
  compare: "M4 18 L9 11 L13 14 L20 5 M4 13 L9 16 L13 9 L20 12",
  chevron: "M7 10 L12 15 L17 10",
  edit: "M4 20 H8 L19 9 L15 5 L4 16 Z",
  save: "M5 4 H16 L20 8 V20 H5 Z M8 4 V9 H15 V4 M8 20 V14 H16 V20",
  flash: "M13 3 L5 14 H11 L10 21 L19 9 H13 Z",
  layers: "M12 3 L21 8 L12 13 L3 8 Z M3 12 L12 17 L21 12 M3 16 L12 21 L21 16",
  undo: "M9 7 L4 12 L9 17 M4 12 H15 a5 5 0 0 1 0 10 H12",
  redo: "M15 7 L20 12 L15 17 M20 12 H9 a5 5 0 0 0 0 10 H12",
  code: "M8 7 L3 12 L8 17 M16 7 L21 12 L16 17 M14 4 L10 20",
  spark: "M12 3 L13.8 9.2 L20 11 L13.8 12.8 L12 19 L10.2 12.8 L4 11 L10.2 9.2 Z M19 3 V6 M17.5 4.5 H20.5",
  camera: "M4 8 H8 L10 5 H14 L16 8 H20 V19 H4 Z M12 10 a3.5 3.5 0 1 0 0.01 0",
  news: "M5 5 H17 V19 H6 a2 2 0 0 1 -2 -2 V8 H5 Z M17 9 H20 V17 a2 2 0 0 1 -2 2 M8 9 H14 M8 12 H14 M8 15 H12",
} as const;

export type IconName = keyof typeof PATHS;

/** Stroke icon. `dots` are filled anchor points (drawing tools show where you click). */
export function Icon({ name, path, size = 18, dots }: { name?: IconName; path?: string; size?: number; dots?: [number, number][] }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={path ?? (name ? PATHS[name] : "")} />
      {dots?.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={1.9} fill="var(--ce-panel, #fff)" strokeWidth={1.4} />)}
    </svg>
  );
}
