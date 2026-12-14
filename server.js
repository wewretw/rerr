const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: process.env.ALLOWED_ORIGIN || "*" } });
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, "public")));
app.get("/health", (_req, res) => res.json({ ok: true, app: "Arshia Room" }));

// In-memory room signaling. For production, add authentication, persistence,
// rate limits, moderation and a TURN service.
const rooms = new Map();

io.on("connection", socket => {
  socket.on("join-room", ({ roomId, name }) => {
    if (!roomId || !name) return;
    const room = String(roomId).slice(0, 64);
    const displayName = String(name).slice(0, 40);
    socket.data.roomId = room;
    socket.data.name = displayName;
    socket.join(room);
    if (!rooms.has(room)) rooms.set(room, new Map());
    const members = rooms.get(room);
    const existing = [...members.entries()].map(([id, n]) => ({ id, name: n }));
    members.set(socket.id, displayName);
    socket.emit("room-users", existing);
    socket.to(room).emit("user-joined", { id: socket.id, name: displayName });
    io.to(room).emit("participants", [...members.entries()].map(([id,n])=>({id,name:n})));
  });

  socket.on("signal", ({ to, data }) => {
    if (to && data) io.to(to).emit("signal", { from: socket.id, data });
  });

  socket.on("chat-message", ({ text }) => {
    const room = socket.data.roomId;
    if (!room || typeof text !== "string") return;
    const clean = text.trim().slice(0, 1000);
    if (!clean) return;
    io.to(room).emit("chat-message", {
      id: socket.id, name: socket.data.name || "کاربر",
      text: clean, time: new Date().toISOString()
    });
  });

  socket.on("disconnect", () => {
    const room = socket.data.roomId;
    if (!room || !rooms.has(room)) return;
    const members = rooms.get(room);
    members.delete(socket.id);
    socket.to(room).emit("user-left", { id: socket.id });
    io.to(room).emit("participants", [...members.entries()].map(([id,n])=>({id,name:n})));
    if (!members.size) rooms.delete(room);
  });
});

server.listen(PORT, () => console.log(`Arshia Room running on ${PORT}`));