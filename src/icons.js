const paths = {
  discover:'<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-1.9 5.1-5.1 1.9 1.9-5.1 5.1-1.9Z"/>',
  browse:'<rect x="3" y="3" width="7" height="7" rx="1.1"/><rect x="14" y="3" width="7" height="7" rx="1.1"/><rect x="3" y="14" width="7" height="7" rx="1.1"/><rect x="14" y="14" width="7" height="7" rx="1.1"/>',
  search:'<circle cx="10.8" cy="10.8" r="6.3"/><path d="m16 16 4 4"/>',
  library:'<path d="M5 4h4v16H5zM10 4h4v16h-4zM16 5l3-1 4 15-3 1z"/>',
  book:'<path d="M12 6.5C9 4 6 4 3 5v14c3-1 6-1 9 1.5 3-2.5 6-2.5 9-1.5V5c-3-1-6-1-9 1.5Zm0 0v14"/>',
  manga:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M7.5 7h9m-9 4h4m2 0h3m-9 5h9"/>',
  manhwa:'<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M10 7h4m-4 3.5h4M11 18h2"/>',
  manhua:'<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm-8 4.5 8 4.5 8-4.5m-8 4.5v9"/>',
  comics:'<path d="M4 5h16v13H9l-5 3v-3H3V6a1 1 0 0 1 1-1Z"/><path d="M7 9h9m-9 4h6"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',
  back:'<path d="M20 12H5m6-6-6 6 6 6"/>',
  previous:'<path d="m15 5-7 7 7 7"/>',
  next:'<path d="m9 5 7 7-7 7"/>',
  down:'<path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4"/>',
  bookmark:'<path d="M6 4h12v17l-6-4-6 4V4Z"/>',
  checked:'<path d="M6 4h12v17l-6-4-6 4V4Z" fill="currentColor"/>',
  external:'<path d="M13 4h7v7m0-7-9 9M9 6H5v13h13v-4"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8v.1"/>',
  file:'<path d="M6 3h8l4 4v14H6zM14 3v5h4m-9 5h6m-6 4h6"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  scroll:'<rect x="6" y="3" width="12" height="18" rx="1"/><path d="M9 8h6m-6 4h6m-6 4h6"/>',
  page:'<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 4v16"/>',
  offline:'<path d="M3 9c5-4 13-4 18 0m-15 3a9 9 0 0 1 12 0m-9 3a4.5 4.5 0 0 1 6 0m-3 4v.1M3 3l18 18"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
  slopes:'<path d="m3 18 5-6 4 4 5-8 4 4"/>',
};
export function icon(name, size = 20) {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    (paths[name] ?? '') + '</svg>';
}
