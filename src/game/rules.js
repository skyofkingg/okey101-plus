export const COLORS = ["SARI", "MAVI", "SIYAH", "KIRMIZI"]; // ekrana güzel gözüksün
export function buildFullSet() {
  const tiles = [];
  let id = 1;
  for (const c of COLORS) {
    for (let n = 1; n <= 13; n++) {
      tiles.push({ id: id++, color: c, num: n });
      tiles.push({ id: id++, color: c, num: n });
    }
  }
  tiles.push({ id: id++, fake: true, label: "R" });
  tiles.push({ id: id++, fake: true, label: "R" });
  return tiles;
}
export function tileLabel(t) {
  if (!t) return "";
  return t.fake ? "R" : `${t.color} ${t.num}`;
}
export function nextSeat(s) { return s === 4 ? 1 : s + 1; }

// ---- Per doğrulama (101’lik için) ----
export function isRun(tiles) {
  // aynı renk ardışık; fake taş(lar) boşluk doldurabilir (basit tolerans)
  const nf = tiles.filter(t => !t.fake);
  const f = tiles.length - nf.length;
  if (!nf.length) return false;
  const color = nf[0].color;
  if (!nf.every(t => t.color === color)) return false;

  const nums = nf.map(t => t.num).sort((a, b) => a - b);
  let gaps = 0;
  for (let i = 1; i < nums.length; i++) gaps += Math.max(0, nums[i] - nums[i - 1] - 1);
  return gaps <= f && tiles.length >= 3;
}
export function isSet(tiles) {
  // farklı renk, aynı numara; fake taş renk tamamlar; min 3, max 4
  const nf = tiles.filter(t => !t.fake);
  const f = tiles.length - nf.length;
  const num = nf[0]?.num;
  if (!num) return false;
  if (!nf.every(t => t.num === num)) return false;
  const colors = new Set(nf.map(t => t.color));
  return colors.size + f >= 3 && colors.size + f <= 4;
}

export function tileScore(t, okey) {
  // 101 açış toplamı: okey taşı ve fake puan sayılmaz; diğer taş kendi numarasıdır
  if (t.fake) return 0;
  if (okey && !okey.fake && t.color === okey.color && t.num === okey.num) return 0;
  return t.num;
}
export function meldScore(tiles, okey) {
  return tiles.reduce((s, t) => s + tileScore(t, okey), 0);
}
export function canOpen101(groups, okey) {
  // groups: [{type:'run'|'set', tiles:[...]}]
  let total = 0;
  for (const g of groups) {
    if (!g.tiles || g.tiles.length < 3) return false;
    const ok = g.type === "run" ? isRun(g.tiles) : isSet(g.tiles);
    if (!ok) return false;
    total += meldScore(g.tiles, okey);
  }
  return total >= 101;
}
