const socket = io();
const $ = id => document.getElementById(id);
let localStream = null, screenStream = null, roomId = "", displayName = "";
const peers = new Map(), participants = new Map(), tiles = new Map();
const rtcConfig = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };

$("joinForm").addEventListener("submit", async e => {
  e.preventDefault();
  displayName = $("nameInput").value.trim();
  roomId = $("roomInput").value.trim();
  if (!displayName || !roomId) return;
  $("welcome").classList.add("hidden"); $("classroom").classList.remove("hidden");
  $("roomLabel").textContent = "شناسه: " + roomId;
  $("classTitle").textContent = "کلاس " + roomId;
  history.replaceState({}, "", "?room=" + encodeURIComponent(roomId));
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
    addTile(socket.id, displayName, localStream);
    $("connectionStatus").textContent = "دوربین و میکروفون فعال";
  } catch (err) {
    $("connectionStatus").textContent = "بدون دسترسی رسانه‌ای؛ امکان چت فعال است";
    addTile(socket.id, displayName, null);
  }
  socket.emit("join-room", { roomId, name: displayName });
});
const params = new URLSearchParams(location.search);
if (params.get("room")) $("roomInput").value = params.get("room");

function addTile(id, name, stream) {
  $("emptyState")?.remove();
  if (tiles.has(id)) return;
  const tile = document.createElement("div"); tile.className = "video-tile";
  if (stream) { const video = document.createElement("video"); video.autoplay = true; video.playsInline = true; video.muted = id === socket.id; video.srcObject = stream; tile.appendChild(video); }
  else { const avatar = document.createElement("div"); avatar.textContent = "👤"; avatar.style.fontSize = "42px"; tile.appendChild(avatar); }
  const label = document.createElement("span"); label.className = "video-name"; label.textContent = name; tile.appendChild(label);
  $("videoGrid").appendChild(tile); tiles.set(id, tile);
}
function removeTile(id) { tiles.get(id)?.remove(); tiles.delete(id); if (!tiles.size) $("videoGrid").innerHTML = '<div class="empty-state" id="emptyState"><div class="empty-icon">▣</div><b>اتصال برقرار نیست</b></div>'; }
function createPeer(id, initiator) {
  if (peers.has(id)) return peers.get(id);
  const pc = new RTCPeerConnection(rtcConfig);
  if (localStream) localStream.getTracks().forEach(t => pc.addTrack(t, localStream));
  pc.onicecandidate = e => { if (e.candidate) socket.emit("signal", { to:id, data:{ candidate:e.candidate } }); };
  pc.ontrack = e => {
    const name = participants.get(id) || "شرکت‌کننده";
    addTile(id, name, e.streams[0]);
  };
  pc.onconnectionstatechange = () => { if (["failed","closed","disconnected"].includes(pc.connectionState)) { removeTile(id); } };
  peers.set(id, pc);
  if (initiator) pc.createOffer().then(o=>pc.setLocalDescription(o)).then(()=>socket.emit("signal",{to:id,data:{description:pc.localDescription}})).catch(console.error);
  return pc;
}
socket.on("room-users", users => {
  users.forEach(u => { participants.set(u.id,u.name); createPeer(u.id,true); });
  updatePeople();
});
socket.on("user-joined", u => { participants.set(u.id,u.name); updatePeople(); });
socket.on("signal", async ({from,data}) => {
  const pc = createPeer(from,false);
  try {
    if (data.description) {
      await pc.setRemoteDescription(data.description);
      if (data.description.type === "offer") {
        const answer = await pc.createAnswer(); await pc.setLocalDescription(answer);
        socket.emit("signal",{to:from,data:{description:pc.localDescription}});
      }
    } else if (data.candidate) await pc.addIceCandidate(data.candidate);
  } catch (e) { console.error("WebRTC signaling:",e); }
});
socket.on("user-left", ({id}) => { peers.get(id)?.close(); peers.delete(id); participants.delete(id); removeTile(id); updatePeople(); });
socket.on("participants", list => { participants.clear(); list.forEach(p=>participants.set(p.id,p.name)); updatePeople(); });
function updatePeople() {
  $("count").textContent = participants.size + 1;
  $("peopleList").innerHTML = "";
  [ {id:socket.id,name:displayName}, ...[...participants].filter(([id])=>id!==socket.id).map(([id,name])=>({id,name})) ]
    .forEach(p=>{ const el=document.createElement("div"); el.className="person"; el.textContent=p.name+(p.id===socket.id?" (شما)":""); $("peopleList").appendChild(el); });
}
socket.on("chat-message", m => {
  const item=document.createElement("div"); item.className="message";
  const name=document.createElement("b"); name.textContent=m.name;
  const body=document.createElement("p"); body.textContent=m.text;
  const time=document.createElement("time"); time.textContent=new Date(m.time).toLocaleTimeString("fa-IR",{hour:"2-digit",minute:"2-digit"});
  item.append(name,body,time); $("messages").appendChild(item); $("messages").scrollTop=$("messages").scrollHeight;
});
$("chatForm").addEventListener("submit",e=>{e.preventDefault(); const text=$("chatInput").value.trim(); if(text){socket.emit("chat-message",{text});$("chatInput").value="";}});
document.querySelectorAll(".tab").forEach(btn=>btn.addEventListener("click",()=>{
  document.querySelectorAll(".tab").forEach(b=>b.classList.toggle("active",b===btn));
  document.querySelectorAll(".panel").forEach(p=>p.classList.toggle("hidden",p.id!==btn.dataset.tab));
}));
$("micBtn").onclick=()=>toggleTrack("audio",$("micBtn"));
$("cameraBtn").onclick=()=>toggleTrack("video",$("cameraBtn"));
function toggleTrack(kind,btn){const track=localStream?.getTracks().find(t=>t.kind===kind);if(!track)return alert("برای استفاده از این قابلیت، اجازه دسترسی مرورگر را فعال کنید.");track.enabled=!track.enabled;btn.classList.toggle("off",!track.enabled);}
$("screenBtn").onclick=async()=>{
  try{
    screenStream=await navigator.mediaDevices.getDisplayMedia({video:true});
    const track=screenStream.getVideoTracks()[0];
    for(const pc of peers.values()){const sender=pc.getSenders().find(s=>s.track?.kind==="video");if(sender)await sender.replaceTrack(track);}
    const own=tiles.get(socket.id)?.querySelector("video");if(own)own.srcObject=screenStream;
    track.onended=async()=>{const cam=localStream?.getVideoTracks()[0];for(const pc of peers.values()){const sender=pc.getSenders().find(s=>s.track?.kind==="video");if(sender&&cam)await sender.replaceTrack(cam);}if(own&&localStream)own.srcObject=localStream;};
  }catch(e){console.warn(e);}
};
$("copyInvite").onclick=async()=>{const url=location.origin+location.pathname+"?room="+encodeURIComponent(roomId);try{await navigator.clipboard.writeText(url);$("copyInvite").textContent="لینک کپی شد";}catch{$("copyInvite").textContent=url;}};
$("leaveBtn").onclick=()=>{peers.forEach(pc=>pc.close());localStream?.getTracks().forEach(t=>t.stop());screenStream?.getTracks().forEach(t=>t.stop());socket.disconnect();location.href=location.pathname;};
