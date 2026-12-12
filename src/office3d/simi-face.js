// Mặt robot SIMI (linh vật công ty) dạng SVG cho Sảnh 3D: biển tên Trợ lý trên đầu NPC và vách quầy lễ tân.
// p = tiền tố id gradient (mỗi chỗ dùng 1 tiền tố riêng để không trùng id trong trang).
export function simiFaceSvg(p = 'sf') {
  return `<svg viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs>`
    + `<linearGradient id="${p}h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e4e8ee"/></linearGradient>`
    + `<linearGradient id="${p}f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f2414a"/><stop offset="1" stop-color="#c3141c"/></linearGradient></defs>`
    + `<rect x="22.9" y="4.5" width="2.2" height="6" rx="1.1" fill="#d61f26"/><circle cx="24" cy="4" r="3.1" fill="#e5252a"/>`
    + `<rect x="0.8" y="20" width="6" height="12" rx="3" fill="#2a2d34"/><rect x="41.2" y="20" width="6" height="12" rx="3" fill="#2a2d34"/>`
    + `<rect x="4.5" y="9.5" width="39" height="34" rx="14" fill="url(#${p}h)" stroke="#c9d0da" stroke-width="1"/>`
    + `<rect x="8.5" y="13.5" width="31" height="26" rx="10.5" fill="url(#${p}f)"/>`
    + `<path d="M28.6 16.4H22.4a2.9 2.9 0 0 0 0 5.8h3.2a2.9 2.9 0 0 1 0 5.8h-6.2" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`
    + `<ellipse cx="14.6" cy="26.2" rx="1.75" ry="2.3" fill="#fff"/><ellipse cx="33.4" cy="26.2" rx="1.75" ry="2.3" fill="#fff"/>`
    + `<path d="M20.3 32.6q3.7 2.9 7.4 0" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/></svg>`;
}
