// Flat illustrations per kind of kitchen, used when a restaurant has no photo and on the filter chips.
const svg = (body) => `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;
const plate = '<circle cx="100" cy="106" r="78" fill="#FBF5EC"/><circle cx="100" cy="106" r="64" fill="none" stroke="#E9DFD0" stroke-width="3"/>';

export const ART = {
  pizza: svg(`<circle cx="100" cy="100" r="76" fill="#E9B872"/><circle cx="100" cy="100" r="64" fill="#C8432B"/>
    <path d="M70 70q12-8 20 2t18 0q10-8 20 4t-6 22q8 14-4 22t-22 2q-12 10-24-2t-6-22q-12-14 4-28z" fill="#F8E3A3"/>
    ${[[78, 80], [118, 76], [128, 112], [92, 124], [70, 108], [104, 100]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="#9E2A1E"/>`).join('')}
    <path d="M100 24v152M24 100h152M46 46l108 108M154 46L46 154" stroke="#E9B872" stroke-width="3" opacity=".7"/>`),
  pasta: svg(`${plate}<g fill="none" stroke="#F1C75B" stroke-width="5" stroke-linecap="round">
    <path d="M60 110q20-30 40 0t40 0"/><path d="M58 96q22-26 42 4t42-4"/><path d="M64 124q18-22 36 2t36-2"/><path d="M70 84q16-18 30 6t32-6"/></g>
    <circle cx="88" cy="104" r="11" fill="#8C3B22"/><circle cx="114" cy="112" r="10" fill="#8C3B22"/>
    <path d="M100 80q14-12 22 2q-12 10-22-2z" fill="#6E9A5B"/>`),
  sushi: svg(`<rect x="30" y="60" width="82" height="40" rx="20" fill="#FBF5EC"/><path d="M26 66q40-26 90 0l-6 16q-38-18-78 0z" fill="#F08A5D"/>
    <path d="M44 62l6 14M64 56l4 16M86 56l2 16" stroke="#FBF5EC" stroke-width="4"/>
    <circle cx="134" cy="128" r="36" fill="#1F2A24"/><circle cx="134" cy="128" r="28" fill="#FBF5EC"/><circle cx="134" cy="128" r="12" fill="#F08A5D"/><circle cx="140" cy="124" r="5" fill="#6E9A5B"/>
    <path d="M30 176L150 150M36 186l120-26" stroke="#C8956B" stroke-width="6" stroke-linecap="round"/>`),
  burger: svg(`<path d="M44 96q0-50 56-50t56 50z" fill="#E3A04F"/>
    ${[[78, 66], [100, 58], [122, 66], [90, 80], [112, 80]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="4" ry="2.5" fill="#FBF5EC"/>`).join('')}
    <path d="M40 100l12 10 12-10 12 10 12-10 12 10 12-10 12 10 12-10 12 10 12-10v8H40z" fill="#6E9A5B"/>
    <path d="M46 110h108l-20 16z" fill="#F6C453"/><rect x="42" y="116" width="116" height="22" rx="11" fill="#6B3A22"/>
    <path d="M44 142h112v6q0 18-56 18t-56-18z" fill="#E3A04F"/>`),
  curry: svg(`<ellipse cx="100" cy="112" rx="80" ry="30" fill="#2B1633" opacity=".25"/><path d="M24 96h152q-6 62-76 62t-76-62z" fill="#FBF5EC"/>
    <ellipse cx="100" cy="96" rx="76" ry="22" fill="#E0892B"/><ellipse cx="74" cy="92" rx="26" ry="12" fill="#FBF5EC"/>
    ${[[110, 92], [130, 100], [120, 86], [144, 92]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="#B8571C"/>`).join('')}
    <path d="M140 70q16-22 30-8q-14 2-24 14z" fill="#C8432B"/><path d="M84 86q6-6 12 0" stroke="#6E9A5B" stroke-width="4" fill="none"/>`),
  taco: svg(`<path d="M30 140a70 70 0 0 1 140 0z" fill="#F2C14E"/><path d="M44 136a56 56 0 0 1 112 0" fill="none" stroke="#E3A04F" stroke-width="3"/>
    <path d="M42 112q10-20 22-10 8-18 22-6 10-16 24-4 12-12 22 2 14-6 22 10l-10 12H50z" fill="#6E9A5B"/>
    ${[[70, 104], [96, 96], [122, 100], [144, 110]].map(([x, y]) => `<rect x="${x - 6}" y="${y - 6}" width="12" height="12" rx="3" fill="#C8432B"/>`).join('')}
    ${[[84, 108], [110, 104], [134, 116]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="#FBF5EC"/>`).join('')}`),
  noodles: svg(`<path d="M28 100h144q-4 60-72 60t-72-60z" fill="#C8432B"/><ellipse cx="100" cy="100" rx="72" ry="18" fill="#F6E1B5"/>
    <g fill="none" stroke="#F1C75B" stroke-width="4" stroke-linecap="round"><path d="M80 100q4-40 10-60"/><path d="M92 100q2-40 6-62"/><path d="M104 100q0-40 2-62"/></g>
    <path d="M70 30l60 26M76 22l60 26" stroke="#C8956B" stroke-width="6" stroke-linecap="round"/>
    <ellipse cx="134" cy="100" rx="16" ry="9" fill="#FBF5EC"/><circle cx="134" cy="100" r="6" fill="#F6C453"/><path d="M50 96q8-6 16 0" stroke="#6E9A5B" stroke-width="4" fill="none"/>`),
  salad: svg(`<path d="M24 100h152q-6 62-76 62t-76-62z" fill="#FBF5EC"/>
    ${[[60, 92, 22], [90, 82, 24], [124, 86, 22], [148, 96, 16], [76, 104, 16]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#6E9A5B"/>`).join('')}
    ${[[70, 84], [104, 76], [136, 90]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="#C8432B"/>`).join('')}
    ${[[96, 98], [120, 100]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="8" fill="#CFE0A8" stroke="#4E7A3E" stroke-width="2"/>`).join('')}`),
  croissant: svg(`<path d="M30 120q20-60 70-60t70 60q-20-14-34-8-12-24-36-26-24 2-36 26-14-6-34 8z" fill="#E3A04F"/>
    <path d="M64 112q8-24 20-32M100 86v-24M136 112q-8-24-20-32" stroke="#B8732E" stroke-width="4" fill="none" stroke-linecap="round"/>
    <circle cx="150" cy="156" r="22" fill="#FBF5EC"/><circle cx="150" cy="156" r="14" fill="#6B3A22"/>`),
  greek: svg(`<path d="M30 160L170 40" stroke="#C8956B" stroke-width="6" stroke-linecap="round"/>
    ${[[60, 134, '#8C3B22'], [84, 113, '#F6C453'], [108, 93, '#8C3B22'], [132, 72, '#6E9A5B'], [154, 54, '#C8432B']].map(([x, y, c]) => `<rect x="${x - 15}" y="${y - 15}" width="30" height="30" rx="8" fill="${c}" transform="rotate(-40 ${x} ${y})"/>`).join('')}
    <ellipse cx="62" cy="64" rx="16" ry="12" fill="#3D4A2A"/><ellipse cx="146" cy="150" rx="16" ry="12" fill="#3D4A2A"/>`),
  fish: svg(`${plate}<path d="M50 106q30-34 74-14l24-18v64l-24-18q-44 20-74-14z" fill="#3E7C8C"/>
    <circle cx="70" cy="100" r="5" fill="#FBF5EC"/><path d="M96 92q8 14 0 28M110 90q8 16 0 32" stroke="#FBF5EC" stroke-width="3" fill="none"/>
    <circle cx="140" cy="150" r="9" fill="#F6C453"/>`),
  beer: svg(`<path d="M56 60h70l-6 104q-1 12-13 12H75q-12 0-13-12z" fill="#F2A93B"/>
    <path d="M126 80h14q16 0 16 18v22q0 18-16 18h-17l1-14h14q4 0 4-6V100q0-6-4-6h-12z" fill="#FBF5EC" opacity=".9"/>
    <path d="M50 62q-6-26 20-26 6-14 24-8 14-10 28 4 22 0 18 30z" fill="#FBF5EC"/>
    ${[[78, 110], [96, 130], [86, 150], [104, 100]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="#FBF5EC" opacity=".6"/>`).join('')}`),
  plate: svg(`${plate}<path d="M28 60v40M20 60v20q8 10 16 0V60M28 100v70" stroke="#FBF5EC" stroke-width="5" stroke-linecap="round" fill="none"/>
    <path d="M176 60q-14 20 0 50v60" stroke="#FBF5EC" stroke-width="6" stroke-linecap="round" fill="none"/>
    <g fill="none" stroke="#B9A6BF" stroke-width="4" stroke-linecap="round"><path d="M86 90q-8-12 0-24t0-24"/><path d="M114 90q-8-12 0-24t0-24"/></g>`),
};

export const BG = {
  pizza: '#F6C453', pasta: '#3E7C8C', sushi: '#D98A94', burger: '#3E7C8C', curry: '#6E9A5B', taco: '#D98A94',
  noodles: '#F6C453', salad: '#F29E4C', croissant: '#D98A94', greek: '#F6E1B5', fish: '#F29E4C', beer: '#3E7C8C', plate: '#4A2A57',
};

const RULES = [
  ['pizza', 'pizza'], ['sushi', 'sushi'], ['japanese', 'sushi'], ['hamburger', 'burger'], ['american', 'burger'],
  ['fast_food', 'burger'], ['italian', 'pasta'], ['indian', 'curry'], ['mexican', 'taco'], ['chinese', 'noodles'],
  ['thai', 'noodles'], ['vietnamese', 'noodles'], ['ramen', 'noodles'], ['asian', 'noodles'], ['korean', 'noodles'],
  ['vegetarian', 'salad'], ['vegan', 'salad'], ['french', 'croissant'], ['cafe', 'croissant'], ['bakery', 'croissant'],
  ['greek', 'greek'], ['turkish', 'greek'], ['mediterranean', 'greek'], ['middle_eastern', 'greek'], ['seafood', 'fish'],
  ['wine_bar', 'beer'], ['pub', 'beer'],
];

export function artKey(types = []) {
  for (const [needle, key] of RULES) if (types.some((t) => t.includes(needle))) return key;
  if (types.includes('bar')) return 'beer';
  return 'plate';
}

// The illustrated table on the start screen: two plates, a candle and two phones.
export const TABLE = svg(`
  <defs><radialGradient id="glow"><stop offset="0" stop-color="#F6C453" stop-opacity=".55"/><stop offset="1" stop-color="#F6C453" stop-opacity="0"/></radialGradient></defs>
  <circle cx="100" cy="100" r="96" fill="#3D2247"/><circle cx="100" cy="100" r="88" fill="#FBF5EC"/>
  <circle cx="100" cy="100" r="88" fill="none" stroke="#E9DFD0" stroke-width="2" stroke-dasharray="4 6"/>
  <circle cx="100" cy="100" r="46" fill="url(#glow)"/>
  <g><circle cx="52" cy="100" r="24" fill="#fff" stroke="#E9DFD0" stroke-width="3"/><circle cx="52" cy="100" r="15" fill="none" stroke="#E9DFD0" stroke-width="2"/>
  <path d="M22 84v32M82 84v32" stroke="#B9A6BF" stroke-width="3" stroke-linecap="round"/></g>
  <g><circle cx="148" cy="100" r="24" fill="#fff" stroke="#E9DFD0" stroke-width="3"/><circle cx="148" cy="100" r="15" fill="none" stroke="#E9DFD0" stroke-width="2"/>
  <path d="M118 84v32M178 84v32" stroke="#B9A6BF" stroke-width="3" stroke-linecap="round"/></g>
  <circle cx="100" cy="100" r="9" fill="#F6E1B5" stroke="#E3C88F" stroke-width="2"/><path d="M100 88q6 7 0 12q-6-5 0-12z" fill="#F29E4C"/>
  <g transform="rotate(-14 66 150)"><rect x="54" y="132" width="24" height="40" rx="5" fill="#2B1633"/><rect x="57" y="136" width="18" height="30" rx="3" fill="#6E9A5B"/>
  <path d="M66 157l-5-5a3 3 0 0 1 5-4 3 3 0 0 1 5 4z" fill="#FBF5EC"/></g>
  <g transform="rotate(12 134 48)"><rect x="122" y="28" width="24" height="40" rx="5" fill="#2B1633"/><rect x="125" y="32" width="18" height="30" rx="3" fill="#E8553D"/>
  <path d="M130 42l8 8M138 42l-8 8" stroke="#FBF5EC" stroke-width="2.5" stroke-linecap="round"/></g>`);
