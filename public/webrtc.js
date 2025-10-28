/* global SimplePeer */
window._webrtcInit = function(socket, audiosBox, getLocalStream, getIceServers) {
  const peers = new Map(); // sid -> SimplePeer

  function createPeer(targetId, initiator){
    const stream = getLocalStream();
    const ice = getIceServers() || [{ urls: ["stun:stun.l.google.com:19302"] }];
    const p = new SimplePeer({
      initiator,
      trickle:false,
      stream: stream || undefined,
      config: { iceServers: ice }
    });
    p.on('signal', data=>{
      if(data.type==='offer') socket.emit('voice:offer', { to: targetId, offer: data });
      else if(data.type==='answer') socket.emit('voice:answer', { to: targetId, answer: data });
    });
    p.on('stream', rs=>{
      const a=document.createElement('audio'); a.autoplay=true; a.playsInline=true; a.srcObject=rs;
      a.dataset.peer=targetId; audiosBox.appendChild(a);
    });
    p.on('close', ()=>{ const a=audiosBox.querySelector(`audio[data-peer="${targetId}"]`); if(a) a.remove(); });
    p.on('error', ()=>{ const a=audiosBox.querySelector(`audio[data-peer="${targetId}"]`); if(a) a.remove(); });
    peers.set(targetId,p); return p;
  }

  socket.on('voice:peer', ({id})=>{
    if(peers.has(id)) return;
    createPeer(id, true);
  });
  socket.on('voice:offer', ({from,offer})=>{
    let p=peers.get(from); if(!p) p=createPeer(from,false);
    p.signal(offer);
  });
  socket.on('voice:answer', ({from,answer})=>{
    const p=peers.get(from); if(p) p.signal(answer);
  });
};
