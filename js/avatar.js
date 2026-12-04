

// Fish avatar drawn as an SVG data URL. Only colours from this list are accepted.
export const COLOURS = ['#ff8a4c', '#35b6c9', '#8e7cf0', '#ef5da8', '#4cbf7a', '#f2c14e'];
export function fishAvatar(colour) {
  const c = COLOURS.includes(colour) ? colour : COLOURS[0];
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 70"><polygon points="28,35 2,10 2,60" fill="' + c + '" opacity=".75"/>' +
    '<path d="M20 35 Q40 6 78 12 Q104 18 112 35 Q104 52 78 58 Q40 64 20 35Z" fill="' + c + '"/>' +
    '<circle cx="94" cy="30" r="5" fill="#fff"/><circle cx="95" cy="30" r="2.4" fill="#0b2545"/></svg>';
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
