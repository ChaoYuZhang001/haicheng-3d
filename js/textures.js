import * as THREE from 'three';

export const FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",sans-serif';
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[(Math.random() * a.length) | 0];

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function makeTex(c, repeat = true, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// Facade styles. One texture tile = 4 window columns x 4 floors = 16m x 14m.
const STYLES = {
  glass:  { wall: '#26394a', win: ['#5a86a6', '#4c7896', '#6d98b5', '#3d6580'], gx: 0.06, gy: 0.16, lit: 0.22, litCol: ['#fff0c8', '#dcefff', '#fff8e6'], mull: '#a9bccb' },
  glass2: { wall: '#4c5a52', win: ['#7f9a8e', '#6c8b7e', '#93ad9f'], gx: 0.05, gy: 0.12, lit: 0.2, litCol: ['#fff4d6', '#e8f6ff'], mull: '#c4cfc7' },
  office: { wall: '#b7b1a6', win: ['#2d3843', '#36434f', '#3f4d59'], gx: 0.32, gy: 0.36, lit: 0.45, litCol: ['#ffe8b0', '#fff5d8', '#d8ecff'] },
  resi:   { wall: '#d9cdb5', win: ['#3f4f59', '#4a5c67'], gx: 0.44, gy: 0.44, lit: 0.55, litCol: ['#ffd890', '#ffe7b5', '#fff2d0'], balcony: true },
  resi2:  { wall: '#c9c4c0', win: ['#3a4650', '#44525d'], gx: 0.4, gy: 0.42, lit: 0.5, litCol: ['#ffd18a', '#ffeccc'], balcony: true },
  stone:  { wall: '#cdb98f', win: ['#2f2a24', '#3a332b'], gx: 0.46, gy: 0.3, lit: 0.45, litCol: ['#ffc874', '#ffd998'], arch: true },
  brick:  { wall: '#6f6a66', win: ['#2e2622', '#3b302a'], gx: 0.55, gy: 0.46, lit: 0.5, litCol: ['#ffb45a', '#ffcf86'], brick: true },
  metal:  { wall: '#8b949a', win: [], gx: 1, gy: 1, lit: 0, litCol: ['#fff'], corr: true },
};

export function facade(style) {
  const S = STYLES[style];
  const N = 256, cell = 64;
  const c = canvas(N, N), g = c.getContext('2d');
  const e = canvas(N, N), ge = e.getContext('2d');
  g.fillStyle = S.wall; g.fillRect(0, 0, N, N);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, N, N);
  for (let i = 0; i < 2500; i++) {
    const v = Math.random() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${v},${v},${v},0.05)`;
    g.fillRect(Math.random() * N, Math.random() * N, 2, 2);
  }
  if (S.brick) {
    g.strokeStyle = 'rgba(40,36,34,0.35)'; g.lineWidth = 1;
    for (let y = 0; y < N; y += 4) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(N, y); g.stroke();
      for (let x = (y / 4) % 2 ? 0 : 6; x < N; x += 12) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 4); g.stroke(); }
    }
    g.fillStyle = '#8c3b2e';
    for (let r = 0; r < 4; r++) g.fillRect(0, r * cell + cell - 8, N, 3);
  }
  if (S.corr) {
    for (let x = 0; x < N; x += 6) { g.fillStyle = x % 12 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.1)'; g.fillRect(x, 0, 3, N); }
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 0, N, 6);
  }
  const rowLit = [0, 1, 2, 3].map(() => Math.random() < 0.5);
  if (style.startsWith('glass')) { ge.fillStyle = 'rgba(40,60,90,0.35)'; ge.fillRect(0, 0, N, N); }
  if (S.win.length) {
    for (let r = 0; r < 4; r++) {
      for (let col = 0; col < 4; col++) {
        const x = col * cell + cell * S.gx / 2, y = r * cell + cell * S.gy / 2;
        const w = cell * (1 - S.gx), h = cell * (1 - S.gy);
        const path = new Path2D();
        if (S.arch) {
          path.moveTo(x, y + h); path.lineTo(x, y + w / 2);
          path.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); path.lineTo(x + w, y + h); path.closePath();
        } else path.rect(x, y, w, h);
        const gr = g.createLinearGradient(x, y, x + w, y + h);
        const base = pick(S.win);
        gr.addColorStop(0, base); gr.addColorStop(0.55, base); gr.addColorStop(1, 'rgba(255,255,255,0.25)');
        g.fillStyle = gr; g.fill(path);
        g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2; g.stroke(path);
        if (S.balcony) {
          g.fillStyle = 'rgba(230,230,225,0.9)'; g.fillRect(x - 3, y + h, w + 6, 3);
          if (Math.random() < 0.4) { g.fillStyle = '#e8e8e2'; g.fillRect(x + w + 2, y + h - 12, 9, 8); }
        }
        if (Math.random() < S.lit * (rowLit[r] ? 1.8 : 0.5)) {
          ge.globalAlpha = rnd(0.35, style.startsWith('glass') ? 0.75 : 1);
          ge.fillStyle = pick(S.litCol); ge.fill(path);
          if (Math.random() < 0.3) { ge.fillStyle = 'rgba(0,0,0,0.6)'; ge.fillRect(x + w * rnd(0.2, 0.6), y, w * 0.25, h); }
          ge.globalAlpha = 1;
        }
      }
    }
  }
  if (style.startsWith('glass')) {
    g.fillStyle = S.mull;
    for (let r = 0; r <= 4; r++) g.fillRect(0, r * cell - 4, N, 8);
    for (let col = 0; col <= 4; col++) g.fillRect(col * cell - 1, 0, 2, N);
  }
  return { map: makeTex(c), emissiveMap: makeTex(e) };
}

// Road strip texture: across = 22m (u), along = 24m (v)
export function roadTex() {
  const c = canvas(256, 512), g = c.getContext('2d');
  g.fillStyle = '#3a3b3d'; g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 9000; i++) {
    const v = 40 + Math.random() * 40;
    g.fillStyle = `rgba(${v},${v},${v + 3},0.5)`;
    g.fillRect(Math.random() * 256, Math.random() * 512, 2, 2);
  }
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(52, 0, 22, 512); g.fillRect(182, 0, 22, 512);
  g.fillStyle = '#e8e6df';
  g.fillRect(6, 0, 4, 512); g.fillRect(246, 0, 4, 512);
  for (let y = 0; y < 512; y += 128) { g.fillRect(63, y, 4, 64); g.fillRect(189, y, 4, 64); }
  g.fillStyle = '#e3b62e';
  g.fillRect(122, 0, 4, 512); g.fillRect(130, 0, 4, 512);
  return makeTex(c);
}

export function junctionTex() {
  const c = canvas(256, 256), g = c.getContext('2d');
  g.fillStyle = '#3a3b3d'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5000; i++) {
    const v = 40 + Math.random() * 40;
    g.fillStyle = `rgba(${v},${v},${v + 3},0.5)`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  g.fillStyle = '#e8e6df';
  for (let i = 14; i < 242; i += 18) {
    g.fillRect(i, 2, 9, 26); g.fillRect(i, 228, 9, 26);
    g.fillRect(2, i, 26, 9); g.fillRect(228, i, 26, 9);
  }
  return makeTex(c, false);
}

export function pavingTex(color = '#9a9890', line = 'rgba(0,0,0,0.12)', size = 32) {
  const c = canvas(128, 128), g = c.getContext('2d');
  g.fillStyle = color; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1500; i++) {
    g.fillStyle = `rgba(0,0,0,${Math.random() * 0.06})`;
    g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
  }
  g.strokeStyle = line; g.lineWidth = 2;
  for (let i = 0; i <= 128; i += size) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke();
  }
  return makeTex(c);
}

// Glowing sign (used as map + emissiveMap)
export function signTex(text, color = '#ff3b5c', vertical = false, bg = '#150a10') {
  const len = [...text].length;
  const W = vertical ? 128 : 96 * len + 64, H = vertical ? 96 * len + 64 : 128;
  const c = canvas(W, H), g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.strokeStyle = color; g.lineWidth = 6; g.shadowColor = color; g.shadowBlur = 18;
  g.strokeRect(10, 10, W - 20, H - 20);
  g.font = `bold 80px ${FONT}`; g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowBlur = 24;
  if (vertical) [...text].forEach((ch, i) => g.fillText(ch, W / 2, 80 + i * 96));
  else g.fillText(text, W / 2, H / 2 + 4);
  g.fillStyle = color; g.globalAlpha = 0.35;
  if (vertical) [...text].forEach((ch, i) => g.fillText(ch, W / 2, 80 + i * 96));
  else g.fillText(text, W / 2, H / 2 + 4);
  const t = makeTex(c, false);
  return { tex: t, aspect: W / H };
}

export function labelTex(text, color = '#fff', bg = 'rgba(0,0,0,0)', size = 64) {
  const c = canvas(size * [...text].length + 32, size + 32), g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.font = `bold ${size}px ${FONT}`; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, c.height / 2 + 2);
  return { tex: makeTex(c, false), aspect: c.width / c.height };
}
