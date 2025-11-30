// server.js
const path = require("path");
const express = require("express");
const http = require("http");
const WebSocket = require("ws");

const app = express();

// Serve static files from /public
app.use(express.static(path.join(__dirname, "public")));

const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// roomId -> { clients: Set<ws> }
const rooms = new Map();

function getRoom(roomId) {
  let room = rooms.get(roomId);
  if (!room) {
    room = { clients: new Set() };
    rooms.set(roomId, room);
  }
  return room;
}

function broadcastToRoom(roomId, sender, message) {
  const room = rooms.get(roomId);
  if (!room) return;
  for (const client of room.clients) {
    if (client !== sender && client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  }
}

function sendRoomUpdate(roomId) {
  const room = rooms.get(roomId);
  if (!room) return;

  const users = Array.from(room.clients).map((client) => ({
    id: client.userId,
    name: client.displayName || "Guest",
  }));

  const payload = JSON.stringify({
    event: "roomUpdate",
    roomId,
    users,
  });

  for (const client of room.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

wss.on("connection", (ws) => {
  console.log("Client connected");

  ws.on("message", (raw) => {
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch (e) {
      console.warn("Received non-JSON message, ignoring");
      return;
    }

    const evt = data.event;

    // Handle joinRoom separately
    if (evt === "joinRoom") {
      const roomId = String(data.roomId || "").trim().toUpperCase();
      if (!roomId) return;

      const name = String(data.name || "Guest").trim() || "Guest";

      // attach metadata to ws
      ws.roomId = roomId;
      ws.userId = ws.userId || Math.random().toString(36).slice(2, 10);
      ws.displayName = name.slice(0, 32);

      const room = getRoom(roomId);
      room.clients.add(ws);

      // Confirm join to this client
      ws.send(
        JSON.stringify({
          event: "roomJoined",
          roomId,
          userId: ws.userId,
        })
      );

      // Send participant list to everyone in the room
      sendRoomUpdate(roomId);
      return;
    }

    // For any other event (play/pause/seek), require a room
    if (!ws.roomId) return;

    // Re-broadcast the original message string to others in the same room
    broadcastToRoom(ws.roomId, ws, raw.toString());
  });

  ws.on("close", () => {
    console.log("Client disconnected");
    const roomId = ws.roomId;
    if (!roomId) return;

    const room = rooms.get(roomId);
    if (!room) return;

    room.clients.delete(ws);

    if (room.clients.size === 0) {
      rooms.delete(roomId);
    } else {
      // update remaining members
      sendRoomUpdate(roomId);
    }
  });
});

// Use PORT from environment when deployed, fallback to 8080 locally
const PORT = process.env.PORT || 8080;
server.listen(PORT, () => {
  console.log(`SyncShot listening on http://localhost:${PORT}`);
});
