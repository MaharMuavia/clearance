/** Line icons drawn here, so nothing is fetched and every verdict has a mark as well as a colour. */

const PATHS = {
  check: 'M3 8.5l3.2 3.2L13 4.8',
  hold: 'M5.5 3v10M10.5 3v10',
  refuse: 'M4 4l8 8M12 4l-8 8',
  clock: 'M8 4.5V8l2.2 1.6M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0z',
  alert: 'M8 5.5v3.2M8 11.2v.1M7 2.6L1.7 12a1.1 1.1 0 0 0 1 1.7h10.6a1.1 1.1 0 0 0 1-1.7L9 2.6a1.1 1.1 0 0 0-2 0z',
  info: 'M8 7.2v3.6M8 5v.1M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0z',
  home: 'M2.5 7.5L8 2.8l5.5 4.7V13a.5.5 0 0 1-.5.5h-3v-3.7H6v3.7H3a.5.5 0 0 1-.5-.5z',
  inbox: 'M2.5 9l1.7-5.4a.8.8 0 0 1 .8-.6h6a.8.8 0 0 1 .8.6L13.5 9M2.5 9v3.2c0 .4.4.8.8.8h9.4c.4 0 .8-.4.8-.8V9M2.5 9h3.2l.8 1.6h3l.8-1.6h3.2',
  user: 'M8 8.2a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4zM2.8 13.5c.5-2.3 2.6-3.6 5.2-3.6s4.700 1.300 5.200 3.600',
  history: 'M2.5 8a5.500 5.500 0 1 0 1.700-4M2.500 2.500V4.500h2M8 5v3.200l2 1.300',
  undo: 'M5.500 3L2.500 6l3 3M2.500 6h6.500a3.500 3.500 0 0 1 0 7H6',
  chevron: 'M6 3.500L10.500 8 6 12.500',
  back: 'M10 3.500L5.500 8 10 12.500',
  link: 'M6.500 9.500l3-3M7 4.500l1-1a2.500 2.500 0 0 1 3.500 3.500l-1 1M9 11.500l-1 1A2.500 2.500 0 0 1 4.500 9l1-1',
  broken: 'M7 4.500l1-1a2.500 2.500 0 0 1 3.500 3.500l-1 1M9 11.500l-1 1A2.500 2.500 0 0 1 4.500 9l1-1M3 3l1.500 1.500M13 13l-1.500-1.500',
  refresh: 'M13.500 8A5.500 5.500 0 1 1 11.800 4M13.500 2.500V4.500h-2',
  shield: 'M8 2l5 1.800V8c0 3-2.200 5-5 6-2.800-1-5-3-5-6V3.800z',
  spark: 'M8 2.500v3M8 10.500v3M2.500 8h3M10.500 8h3M4.200 4.200l1.800 1.800M10 10l1.800 1.800M11.800 4.200L10 6M6 10l-1.800 1.800',
  close: 'M4 4l8 8M12 4l-8 8',
  eye: 'M1.500 8S4 3.500 8 3.500 14.500 8 14.500 8 12 12.500 8 12.500 1.500 8 1.500 8zM8 9.800a1.800 1.800 0 1 0 0-3.600 1.800 1.800 0 0 0 0 3.600z',
  flask: 'M6 2.500h4M6.500 2.500v4L3 12.500a.7.7 0 0 0 .6 1h8.800a.7.7 0 0 0 .6-1L9.500 6.500v-4',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size, label }: { name: IconName; size?: 'lg'; label?: string }) {
  return (
    <svg className={size === 'lg' ? 'ck-icon lg' : 'ck-icon'} viewBox="0 0 16 16" role={label === undefined ? undefined : 'img'} aria-label={label} aria-hidden={label === undefined ? true : undefined}>
      <path d={PATHS[name]} />
    </svg>
  );
}
