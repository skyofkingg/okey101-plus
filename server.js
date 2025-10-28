import express from "express";
import http from "http";
import { Server } from "socket.io";
import cors from "cors";
import dotenv from "dotenv";
import fetch from "node-fetch";
import { v4 as uuidv4 } from "uuid";

import { GameEngine101 } from "./src/game/engine.js";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.static("public"));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

/** ------- Oda/State ------- **/
const rooms = new Map(); // id -> {id, options, players:[{sid,name,seat}], engine, scores:{}}

function newRoom(options) {
  const id = genRoomCode();
  rooms.set(id, { id, options, players: [], engine: null, scores: {} });
  return rooms.get(id);
}
function genRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let r = "";
  for (let i = 0; i < 5; i++) r += chars[Math.floor(Math.random() * chars.length)];
  return r;
}
function findRoomOf(sid) {
  for (const [, r] of rooms) if (r.players.some(p => p.sid === sid)) return r;
  return null;
}
function seatOf(room, sid) {
  return room.players.find(p => p.sid === sid)?.seat;
}
function publicRoom(room) {
  return {
    id: room.id,
    options: room.options,
    players: room.players.map(p => ({ name: p.name, seat: p.seat, sid: p.sid })),
    scores: room.scores
  };
}

function broadcastRoom(room) {
  io.to(room.id).emit("room_update", publicRoom(room));
  if (room.engine) {
    io.to(room.id).emit("game_update", {
      deckCount: room.engine.deck.length,
      discardCount: room.engine.discard.length,
      currentTurn: room.engine.turnSeat,
      melds: room.engine.melds.map(m => ({ owner: seatOf(room, m.ownerSid), type: m.type, tilesCount: m.tiles.length }))
    });
  }
}

/** ------- TURN / ICE endpoint ------- **/
app.get("/ice", async (req, res) => {
  try {
    const servers = await getIceServers();
    res.json({ iceServers: servers });
  } catch (e) {
    // fallback: stun only
    res.json({ iceServers: [{ urls: ["stun:stun.l.google.com:19302"] }] });
  }
});

async function getIceServers() {
  // Xirsys REST:
  // Docs: https://docs.xirsys.com/
  const url = process.env.TURN_API_URL;
  const username = process.env.TURN_USERNAME;
  const secret = process.env.TURN_SECRET;

  if (!url || !username || !secret) {
    return [{ urls: ["stun:stun.l.google.com:19302"] }];
  }

  const r = await fetch(url, {
    method: "PUT",
    headers: {
      "Authorization": "Basic " + Buffer.from(username + ":" + secret).toString("base64"),
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ format: "urls" })
  });
  const data = await r.json();
  if (data?.v?.iceServers?.length) return data.v.iceServers;
  return [{ urls: ["stun:stun.l.google.com:19302"] }];
}

/** ------- Sockets ------- **/
io.on("connection", (socket) => {

  socket.on("create_room", (name, options, cb) => {
    const room = newRoom({
      katlamali: !!options?.katlamali,
      cezali: !!options?.cezali
    });
    socket.join(room.id);
    room.players.push({ sid: socket.id, name: name || "Oyuncu", seat: 1 });
    cb?.({ ok: true, room: publicRoom(room) });
    broadcastRoom(room);
  });

  socket.on("join_room", ({ roomId, name }, cb) => {
    const room = rooms.get((roomId || "").trim().toUpperCase());
    if (!room) return cb?.({ ok: false, error: "Oda bulunamadı" });
    if (room.players.length >= 4) return cb?.({ ok: false, error: "Oda dolu" });
    const used = new Set(room.players.map(p => p.seat));
    const seat = [1, 2, 3, 4].find(s => !used.has(s));
    socket.join(room.id);
    room.players.push({ sid: socket.id, name: name || "Oyuncu", seat });
    cb?.({ ok: true, room: publicRoom(room) });
    broadcastRoom(room);
  });

  socket.on("start_game", (cb) => {
    const room = findRoomOf(socket.id);
    if (!room) return cb?.({ ok: false, error: "Oda yok" });
    if (room.players.length !== 4) return cb?.({ ok: false, error: "4 oyuncu gerek" });
    if (seatOf(room, socket.id) !== 1) return cb?.({ ok: false, error: "Sadece Seat1 başlatır" });

    room.engine = new GameEngine101(room.players, room.options);
    room.engine.start();

    // herkese kendi eli
    for (const p of room.players) {
      io.to(p.sid).emit("game_started", room.engine.stateFor(p.sid));
    }
    broadcastRoom(room);
    cb?.({ ok: true });
  });

  socket.on("draw", ({ from }, cb) => {
    const room = findRoomOf(socket.id);
    if (!room?.engine) return cb?.({ ok: false, error: "Oyun yok" });
    const r = room.engine.draw(socket.id, from);
    if (!r.ok) return cb?.({ ok: false, error: r.msg });
    io.to(socket.id).emit("game_started", room.engine.stateFor(socket.id));
    broadcastRoom(room);
    cb?.({ ok: true });
  });

  socket.on("discard", ({ tileId }, cb) => {
    const room = findRoomOf(socket.id);
    if (!room?.engine) return cb?.({ ok: false, error: "Oyun yok" });
    const r = room.engine.discard(socket.id, tileId);
    if (!r.ok) return cb?.({ ok: false, error: r.msg });

    // herkese güncel el + masa
    for (const p of room.players) {
      io.to(p.sid).emit("game_started", room.engine.stateFor(p.sid));
    }
    broadcastRoom(room);
    cb?.({ ok: true });
  });

  socket.on("open_meld", ({ groups }, cb) => {
    const room = findRoomOf(socket.id);
    if (!room?.engine) return cb?.({ ok: false, error: "Oyun yok" });
    const r = room.engine.openMelds(socket.id, groups);
    if (!r.ok) return cb?.({ ok: false, error: r.msg });

    for (const p of room.players) {
      io.to(p.sid).emit("game_started", room.engine.stateFor(p.sid));
    }
    broadcastRoom(room);
    cb?.({ ok: true });
  });

  socket.on("declare_win", (cb) => {
    const room = findRoomOf(socket.id);
    if (!room?.engine) return cb?.({ ok: false, error: "Oyun yok" });
    const r = room.engine.declareWin(socket.id);
    if (!r.ok) return cb?.({ ok: false, error: r.msg });

    io.to(room.id).emit("game_finished", { winner: seatOf(room, socket.id) });
    room.engine = null;
    cb?.({ ok: true });
  });

  socket.on("chat", ({ text }, cb) => {
    const room = findRoomOf(socket.id);
    if (!room) return cb?.({ ok: false });
    const p = room.players.find(p => p.sid === socket.id);
    io.to(room.id).emit("chat", { from: p?.name || "?", text: String(text || "").slice(0, 400) });
    cb?.({ ok: true });
  });

  // WebRTC signal + ICE
  socket.on("webrtc:need-ice", async (cb) => {
    try {
      const servers = await getIceServers();
      cb?.({ ok: true, iceServers: servers });
    } catch {
      cb?.({ ok: true, iceServers: [{ urls: ["stun:stun.l.google.com:19302"] }] });
    }
  });

  socket.on("voice:join", () => {
    const room = findRoomOf(socket.id);
    if (!room) return;
    socket.to(room.id).emit("voice:peer", { id: socket.id });
  });
  socket.on("voice:offer", d => io.to(d.to).emit("voice:offer", { from: socket.id, offer: d.offer }));
  socket.on("voice:answer", d => io.to(d.to).emit("voice:answer", { from: socket.id, answer: d.answer }));

  socket.on("disconnect", () => {
    const room = findRoomOf(socket.id);
    if (!room) return;
    room.players = room.players.filter(p => p.sid !== socket.id);
    if (!room.players.length) rooms.delete(room.id);
    else broadcastRoom(room);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log("✅ Sunucu çalışıyor:", PORT));
