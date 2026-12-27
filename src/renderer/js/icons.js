// Iconos de trazo propios, en cuadrícula de 24.
const P = {
  set: 'M3 4h18v10H3zM3 14l-1 6h20l-1-6M9 17h6', delay: 'M12 21a8 8 0 100-16 8 8 0 000 16zM12 9v4.500l3 2M9 2h6', slides: 'M4 4h16v11H4zM12 15v3M8 21l4-3 4 3M10 7v5l4-2.500z', fx: 'M5 19L15 9M13 7l4 4M18 3v4M16 5h4M7 4v3M5.500 5.500h3M19 14v3M17.500 15.500h3',
  replay: 'M4.5 12a7.5 7.5 0 107.5-7.5H6M9 1.5l-3 3 3 3M10.5 9v6l4.5-3z', photos: 'M7 3h14v12H7zM3 8v13h14M10 12l3-3.5 2.5 2.5 1.5-1.5 2.5 2.5', split: 'M3 5h18v14H3zM12 5v14', chat: 'M4 5h16v11H11l-4.5 4v-4H4zM8 9.5h8M8 12.5h5',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.500 9.700l5.900-.8z', send: 'M12 20V6M6 11.500l6-6 6 6', multi: 'M12 14v6M12 14L5 6M12 14l7-8M3 5h4M17 5h4', refresh: 'M20 12a8 8 0 11-2.500-5.800M20 3v4.500h-4.500', out: 'M9 5H5v14h14v-4M13 4h7v7M20 4l-9 9',
  plus: 'M12 5v14M5 12h14', gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4.5v5M10 14.5v5', close: 'M6 6l12 12M18 6L6 18',
  left: 'M14 6l-6 6 6 6', right: 'M10 6l6 6-6 6', play: 'M7 4.5v15l12-7.5z', pause: 'M8 5v14M16 5v14', prev: 'M18 5v14L8 12zM6 5v14', next: 'M6 5v14l10-7zM18 5v14',
  freeze: 'M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9', sound: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 010 6M18 6.5a8 8 0 010 11', mute: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  phones: 'M4 15v-2a8 8 0 0116 0v2M4 14h3v6H5a1 1 0 01-1-1zM20 14h-3v6h2a1 1 0 001-1z', pip: 'M3 5h18v14H3zM12 12h6v4.5h-6z', vertical: 'M8 3h8a1 1 0 011 1v16a1 1 0 01-1 1H8a1 1 0 01-1-1V4a1 1 0 011-1zM11 18h2',
  clip: 'M6.5 9a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM6.5 20a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM8.6 8L20 18M8.6 16L20 6', live: 'M12 13.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM8.2 15.8a5.4 5.4 0 010-7.6M15.8 8.2a5.4 5.4 0 010 7.6M5.3 18.7a9.5 9.5 0 010-13.4M18.7 5.3a9.5 9.5 0 010 13.4',
  rec: 'M12 18.5a6.5 6.5 0 100-13 6.5 6.5 0 000 13z', photo: 'M4 8h3.5L9 5.5h6L16.5 8H20v11H4zM12 16.5a3.2 3.2 0 100-6.4 3.2 3.2 0 000 6.4z', screen: 'M3 5h18v11H3zM9 20h6M12 16v4', folder: 'M3 6h6l2 2.5h10V19H3z',
  cam: 'M3 7h12v10H3zM15 10.5l6-3.5v10l-6-3.5z', user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4.5 20a7.5 7.5 0 0115 0', network: 'M12 12.5a.5.5 0 100-1 .5.5 0 000 1zM4 12a8 8 0 018-8M20 12a8 8 0 01-8 8M8 12a4 4 0 014-4M16 12a4 4 0 01-4 4', mic: 'M12 14a3 3 0 003-3V6a3 3 0 00-6 0v5a3 3 0 003 3zM6 11a6 6 0 0012 0M12 17v4', film: 'M4 5h16v14H4zM8 5v14M16 5v14M4 9.7h4M4 14.3h4M16 9.7h4M16 14.3h4', image: 'M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15.5 9.5h.01', title: 'M4 5h16v14H4zM7 15.5h7M7 12.5h4', web: 'M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18', bars: 'M4 5h16v14H4zM8 5v14M12 5v14M16 5v14', down: 'M7 10l5 5 5-5',
  fundido: 'M4 6h16v12H4zM4 18L20 6', mezclar: 'M9.5 16.5a5 5 0 100-9 5 5 0 000 9zM14.5 16.5a5 5 0 100-9', barrido: 'M4 6h16v12H4zM12 6v12M15 9.5l2.5 2.5-2.5 2.5', cubo: 'M12 3.5l7.5 4v9l-7.5 4-7.5-4v-9zM12 11.5l7.5-4M12 11.5l-7.5-4M12 11.5v9',
  plugin: 'M9 4v4M15 4v4M6.5 8h11v4a5.5 5.5 0 01-11 0zM12 17.5V21', ptz: 'M12 3v5M12 16v5M3 12h5M16 12h5M9.8 5.2L12 3l2.2 2.2M9.8 18.8L12 21l2.2-2.2M5.2 9.8L3 12l2.2 2.2M18.8 9.8L21 12l-2.2 2.2M12 13.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3z', mixer: 'M6 4v7M6 15v5M12 4v3M12 11v9M18 4v10M18 18v2M4 13h4M10 9h4M16 16h4', auto: 'M4 12a8 8 0 0113.7-5.6L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 01-13.7 5.6L4 15.5M4 20v-4.5h4.5', keys: 'M3 7h18v10H3zM7 10.5h.01M11 10.5h.01M15 10.5h.01M8 14h8', trash: 'M5 7h14M10 4h4M7 7l1 13h8l1-13'
};
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ico'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', P[name]);
  s.append(p);
  return s;
}
