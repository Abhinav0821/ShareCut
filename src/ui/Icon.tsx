const PATHS = {
  keep: 'M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3M8 10h8M8 14h5',
  draw: 'M4 20l1-4L16 5l3 3L8 19zM13 8l3 3',
  wallpaper: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9h.01',
  undo: 'M9 7L4 12l5 5M4 12h10a5 5 0 0 1 0 10',
  reset: 'M5 5v5h5M5.5 10a7.5 7.5 0 1 1-1 5',
  add: 'M12 5v14M5 12h14',
  save: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  share: 'M12 15V4M8 7l4-4 4 4M6 11H5v10h14V11h-1',
}
export const Icon = ({ name }: { name: keyof typeof PATHS }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
