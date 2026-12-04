const paths: Record<string,string> = {
  account:'<circle cx="12" cy="8" r="3.25"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/>',
  brand:'<path d="M4 20V4h16v16H4zm0-10h8v10m0-7h8"/><circle cx="16" cy="8" r="1" fill="currentColor" stroke="none"/>',
  layout:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18m-12 0v11"/>',
  download:'<path d="M12 3v12m-4-4 4 4 4-4m-12 5v4h16v-4"/>',chevron:'<path d="m6 9 6 6 6-6"/>',
  settings:'<path d="M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-7 0v6"/>',home:'<path d="m3 10 9-7 9 7v10H3z M9 20v-6h6v6"/>',
  ruler:'<path d="m3 16 13-13 5 5L8 21zm5-5 2 2m1-5 2 2m1-5 2 2"/>',image:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 3-3 6 6"/>',
  grid:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 12h18M12 3v18"/>',cube:'<path d="m12 2 9 5v10l-9 5-9-5V7zm0 10 9-5m-9 5L3 7m9 5v10"/>',
  cursor:'<path d="m5 3 14 10-7 1-3 6z"/>',plus:'<path d="M12 5v14M5 12h14"/>',minus:'<path d="M5 12h14"/>',socket:'<rect x="4" y="5" width="16" height="14" rx="3"/><path d="M9 10v3m6-3v3"/>',
  polygon:'<path d="m4 5 15 1 1 13-12 1-4-9z"/><path d="M4 5h.01M19 6h.01M20 19h.01M8 20h.01" stroke-width="4"/>',
  edit:'<path d="m4 16 13-13 4 4L8 20H4zm10-10 4 4"/>',x:'<path d="m6 6 12 12M18 6 6 18"/>',
  undo:'<path d="M8 5 4 9l4 4M4 9h11a5 5 0 0 1 0 10h-3"/>',
  redo:'<path d="m16 5 4 4-4 4m4-4H9a5 5 0 0 0 0 10h3"/>',
  sparkles:'<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5zM19 2v4m-2-2h4"/>',
  sofa:'<path d="M5 12V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v4M3 12h4v3h10v-3h4v6H3zm2 6v2m14-2v2"/>',
  shelf:'<rect x="5" y="3" width="14" height="17" rx="1"/><path d="M5 9h14M5 14h14M7 20v2m10-2v2"/>',
  table:'<path d="M3 9h18v4H3zm3 4v7m12-7v7"/>',bed:'<path d="M3 17V8m18 9v-6m-18 4h18M6 9h4v4H6zm4 0h8a3 3 0 0 1 3 3v1H10"/>',
  chair:'<path d="M7 4h9v10H7zm0 10-2 2h13m-11 0-1 5m10-5 1 5"/>',
  layers:'<path d="m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5m-18 4 9 5 9-5"/>',
  database:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 14h18m-5 2h2"/>',
  search:'<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/>',
  check:'<path d="m4 12 5 5L20 6"/>'
};
export const icon = (name: string) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(paths[name] || paths.cube)+'</svg>';
