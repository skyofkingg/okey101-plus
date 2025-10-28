// Basit ceza puanı defteri iskeleti (genişletilebilir)
export class ScoreBoard {
  constructor() {
    this.map = new Map(); // seat -> score
  }
  ensure(seat) {
    if (!this.map.has(seat)) this.map.set(seat, 0);
  }
  add(seat, delta) {
    this.ensure(seat);
    this.map.set(seat, this.map.get(seat) + delta);
  }
  toJSON() {
    const o = {};
    for (const [k, v] of this.map.entries()) o[k] = v;
    return o;
  }
}
