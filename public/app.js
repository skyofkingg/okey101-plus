/* global SimplePeer */
const socket    = io();
const $         = s=>document.querySelector(s);

// lobi
const nameIn    = $('#name');
const createBtn = $('#create');
const joinBtn   = $('#join');
const roomIn    = $('#roomCode');
const katCb     = $('#optKat');
const cezCb     = $('#optCezali');
const lobby     = $('#lobby');
const lobbyInfo = $('#lobbyInfo');

// oyun
const game      = $('#game');
const btnStart  = $('#btnStart');
const btnLeave  = $('#btnLeave');
const roomLabel = $('#roomLabel');
const playersTop = $('#playersTop');
const playersBottom = $('#playersBottom');
const infoIndicator = $('#indicator');
const infoOkey      = $('#okey');
const pileDiscard   = $('#discard');
const pileDeck      = $('#deck');
const tableArea     = $('#tableArea');

// chat
const chatBox   = $('#chatBox');
const msgIn     = $('#msg');
const sendBtn   = $('#send');

// ses/mic
const btnSound  = $('#btnSound');
const btnMic    = $('#btnMic');
const audiosBox = $('#audios');

// durum
let mySid=null,mySeat=1,myRoom=null,amOwner=false;
let myHand=[], turnSeat=1, soundOn=true, localStream=null;
let iceServersCache=null;

// sesler
const ac = new (window.AudioContext || window.webkitAudioContext)();
const beep = (f=500,t=0.06,g=0.04)=>{ if(!soundOn) return; const o=ac.createOscillator(), ga=ac.createGain(); o.frequency.value=f;o.type="square";ga.gain.value=g;o.connect(ga).connect(ac.destination);o.start();setTimeout(()=>o.stop(),t*1000); };
const sClick=()=>beep(1200,0.04,0.05), sTile=()=>beep(400,0.12,0.05), sTable=()=>beep(180,0.18,0.08);

btnSound.onclick=()=>{soundOn=!soundOn;btnSound.textContent=soundOn?'🔊 Ses Açık':'🔇 Ses Kapalı';sClick();};

// lobi akışı
createBtn.onclick=()=>{
  const name = (nameIn.value||'Oyuncu').trim();
  const opts={ katlamali: katCb.checked, cezali: cezCb.checked };
  socket.emit('create_room', name, opts, (res)=>{
    if(!res?.ok)return alert(res?.error||'Oda açılamadı');
    amOwner=true; myRoom=res.room.id; enterRoom(res.room);
    btnStart.classList.remove('hidden');
  });
};
joinBtn.onclick=()=>{
  const name=(nameIn.value||'Oyuncu').trim();
  const code=(roomIn.value||'').trim().toUpperCase();
  if(!code) return alert('Oda kodu gir!');
  socket.emit('join_room', { roomId: code, name }, (res)=>{
    if(!res?.ok)return alert(res?.error||'Katılım başarısız');
    amOwner=false; myRoom=res.room.id; enterRoom(res.room);
    btnStart.classList.add('hidden');
  });
};

function enterRoom(room){
  lobby.classList.add('hidden'); game.classList.remove('hidden');
  roomLabel.textContent=`Oda: ${room.id}`;
  renderPlayers(room.players);
}
function renderPlayers(players){
  playersTop.innerHTML=''; playersBottom.innerHTML='';
  players.forEach(p=>{
    const el=document.createElement('div'); el.className='playerCard';
    el.textContent=`${p.name} (S${p.seat})`;
    (p.seat<=2?playersTop:playersBottom).appendChild(el);
    if(p.sid===socket.id){ mySid=p.sid; mySeat=p.seat; }
  });
}

btnStart.onclick=()=>socket.emit('start_game',(r)=>{if(!r?.ok)alert(r?.error||'Başlamadı');});
btnLeave.onclick=()=>location.reload();

socket.on('room_update', r=>{ renderPlayers(r.players||[]); });

socket.on('game_started', s=>{
  mySeat=s.you.seat; mySid=s.you.sid; turnSeat=s.turnSeat;
  myHand=s.hand||[];
  setInfoTile(infoIndicator, s.indicator);
  setInfoTile(infoOkey, s.okey);
  renderHand();
  sTable();
});

socket.on('game_update', g=>{
  turnSeat=g.currentTurn;
});

function setInfoTile(div, t){
  div.innerHTML=''; div.className='tile';
  if(!t){div.textContent='-';return;}
  div.dataset.color = t.fake ? 'SARI' : t.color;
  if(t.fake)div.dataset.fake=true; else div.dataset.fake=false;
  const n=document.createElement('div'); n.textContent = t.fake?'R':t.num;
  const i=document.createElement('div'); i.className='id'; i.textContent = t.fake?'S':'';
  div.append(n,i);
}

function renderHand(){
  tableArea.innerHTML='';
  const rack=document.createElement('div'); rack.className='istaka mine';
  (myHand||[]).forEach(t=>{
    const el=document.createElement('div'); el.className='tile';
    if(t.color) el.dataset.color=t.color; if(t.fake) el.dataset.fake=true;
    const vv=document.createElement('div'); vv.textContent=t.fake?'R':t.num;
    const idv=document.createElement('div'); idv.className='id'; idv.textContent=String(t.id);
    el.append(vv,idv);
    el.draggable=true;
    el.addEventListener('dragstart', e=>{e.dataTransfer.setData('text/plain',String(t.id)); sTile();});
    rack.appendChild(el);
  });
  tableArea.appendChild(rack);
}

// çek / at alanları
pileDeck.onclick=()=>socket.emit('draw',{from:'deck'}, (r)=>{ if(!r?.ok) alert(r?.error); });
pileDiscard.onclick=()=>socket.emit('draw',{from:'discard'}, (r)=>{ if(!r?.ok) alert(r?.error); });
pileDiscard.ondragover=e=>e.preventDefault();
pileDiscard.ondrop=e=>{e.preventDefault(); const id=e.dataTransfer.getData('text/plain'); if(!id) return; socket.emit('discard',{tileId:id}, (r)=>{ if(!r?.ok) alert(r?.error); });};

// chat
sendBtn.onclick=()=>{ const t=(msgIn.value||'').trim(); if(!t) return; socket.emit('chat',{text:t},()=>{msgIn.value='';}); };
socket.on('chat', m=>{ const d=document.createElement('div'); d.textContent=`${m.from}: ${m.text}`; chatBox.appendChild(d); chatBox.scrollTop=chatBox.scrollHeight; });

// per açma (örn: "run: 12,13,14 | set: 21,35,40")
$('#btnOpen').onclick=()=>{
  const raw=($('#meldInput').value||'').trim(); if(!raw) return;
  const groups=raw.split('|').map(s=>{
    const [t,list]=s.split(':');
    return { type:t.trim(), ids:list.split(',').map(x=>x.trim()) };
  });
  socket.emit('open_meld',{groups}, (r)=>{ if(!r?.ok) alert(r?.error); });
};

// mic
btnMic.onclick=async()=>{
  if(!localStream){
    try{
      // izin penceresi burada açılır
      localStream=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
      btnMic.textContent='🔇 Mikrofon Kapat';
      // ICE server bilgisi al
      if(!iceServersCache){
        await new Promise(res=>socket.emit('webrtc:need-ice',(r)=>{iceServersCache=r.iceServers; res();}));
      }
      // odaya ses için katıl
      socket.emit('voice:join');
    }catch(e){ alert('Mikrofon izni gerekiyor'); }
  }else{
    localStream.getTracks().forEach(t=>t.stop()); localStream=null; btnMic.textContent='🎤 Mikrofon Aç';
    // audio elemanlarını temizle
    audiosBox.innerHTML='';
  }
};

// WebRTC sinyalleşme — webrtc.js kullanır
window._webrtcInit(socket, audiosBox, ()=>localStream, ()=>iceServersCache);

function $(sel){ return document.querySelector(sel); }
