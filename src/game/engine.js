import { shuffle } from "../util/shuffle.js";
import { buildFullSet, nextSeat, isRun, isSet, canOpen101 } from "./rules.js";

export class GameEngine101 {
  constructor(players, options = {}) {
    // players => [{sid,name,seat}]
    this.players = players;
    this.options = options;
    this.deck = [];
    this.discard = []; // {tile, bySeat}
    this.hands = {};   // sid -> tiles[]
    this.melds = [];   // {ownerSid, type:'run'|'set', tiles:[...]}
    this.turnSeat = 1;
    this.indicator = null;
    this.okey = null;
    this.mustOpenThisTurn = new Set(); // soldan alanlar için
    this.opened = new Set(); // kim açtı
  }

  start() {
    this.deck = buildFullSet();
    shuffle(this.deck);

    // Gösterge ve okey
    this.indicator = this.deck.pop();
    this.okey = this.indicator.fake ? { fake: true } : {
      color: this.indicator.color,
      num: this.indicator.num === 13 ? 1 : this.indicator.num + 1
    };

    // dağıtım: seat1=22, diğerleri=21
    const order = this.players.slice().sort((a, b) => a.seat - b.seat);
    order.forEach((p, idx) => {
      const n = idx === 0 ? 22 : 21;
      this.hands[p.sid] = this.deck.splice(this.deck.length - n, n);
    });

    this.turnSeat = 1; // başlayan seat1
  }

  seatOf(sid) {
    return this.players.find(p => p.sid === sid)?.seat;
  }
  sidOfSeat(seat) {
    return this.players.find(p => p.seat === seat)?.sid;
  }

  stateFor(sid) {
    return {
      you: { sid, seat: this.seatOf(sid) },
      indicator: this.indicator,
      okey: this.okey,
      turnSeat: this.turnSeat,
      deckCount: this.deck.length,
      discardTop: this.discard[this.discard.length - 1]?.tile || null,
      hand: this.hands[sid] || [],
      melds: this.melds
    };
  }

  isFirstMoveOfSeat1() {
    const s1 = this.sidOfSeat(1);
    return this.discard.length === 0 && this.turnSeat === 1 && (this.hands[s1]?.length === 22);
  }

  draw(sid, from) {
    const seat = this.seatOf(sid);
    if (this.turnSeat !== seat) return { ok: false, msg: "Sıra sende değil" };

    if (this.isFirstMoveOfSeat1()) {
      return { ok: false, msg: "İlk tur: seat1 çekemez, önce atmalıdır." };
    }

    if (from === "deck") {
      const t = this.deck.pop();
      if (!t) return { ok: false, msg: "Deste bitti" };
      this.hands[sid].push(t);
      return { ok: true, hand: this.hands[sid] };
    }
    if (from === "discard") {
      if (!this.discard.length) return { ok: false, msg: "Ortada taş yok" };
      const top = this.discard[this.discard.length - 1];
      this.hands[sid].push(top.tile);
      this.discard.pop();

      // soldan alma zorunluluğu (sol komşunun attığı ise)
      const leftSeat = nextSeat(seat);
      if (top.bySeat === leftSeat) {
        this.mustOpenThisTurn.add(sid);
      }
      return { ok: true, hand: this.hands[sid] };
    }
    return { ok: false, msg: "Geçersiz kaynak" };
  }

  discard(sid, tileId) {
    const seat = this.seatOf(sid);
    if (this.turnSeat !== seat) return { ok: false, msg: "Sıra sende değil" };

    // soldan aldıysan bu tur 101 açmadan atamazsın
    if (this.mustOpenThisTurn.has(sid) && !this.opened.has(sid)) {
      return { ok: false, msg: "Soldan aldın; bu tur 101 açman zorunlu!" };
    }

    const hand = this.hands[sid];
    const ix = hand.findIndex(t => String(t.id) === String(tileId));
    if (ix < 0) return { ok: false, msg: "Taş sende yok" };
    const tile = hand.splice(ix, 1)[0];
    this.discard.push({ tile, bySeat: seat });

    this.turnSeat = nextSeat(this.turnSeat);
    return { ok: true, hand };
  }

  // groups: [{type:'run'|'set', ids:[...]}]
  openMelds(sid, groups) {
    const hand = this.hands[sid];
    const toGroups = groups.map(g => ({
      type: g.type,
      tiles: g.ids.map(id => hand.find(t => String(t.id) === String(id))).filter(Boolean)
    }));
    // ilk açışsa 101 kontrolü
    if (!this.opened.has(sid)) {
      if (!canOpen101(toGroups, this.okey)) return { ok: false, msg: "İlk açış ≥ 101 olmalı ve geçerli per'lerden oluşmalı" };
    } else {
      // açmışsa sadece per geçerliliğini kontrol et
      for (const g of toGroups) {
        const ok = g.type === "run" ? isRun(g.tiles) : isSet(g.tiles);
        if (!ok) return { ok: false, msg: "Geçersiz per" };
      }
    }
    // elden çıkar ve tabloya ekle
    for (const g of toGroups) {
      for (const t of g.tiles) {
        const i = hand.findIndex(x => x.id === t.id);
        if (i >= 0) hand.splice(i, 1);
      }
      this.melds.push({ ownerSid: sid, type: g.type, tiles: g.tiles });
    }
    this.opened.add(sid);
    // soldan alma zorunluluğu kalkar
    if (this.mustOpenThisTurn.has(sid)) this.mustOpenThisTurn.delete(sid);
    return { ok: true, hand, melds: this.melds };
  }

  declareWin(sid) {
    const hand = this.hands[sid];
    if (hand.length !== 1) return { ok: false, msg: "Bitirmek için 1 taş kalmalı" };
    return { ok: true };
  }
}
