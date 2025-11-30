// server.js
const path = require("path");
const express = require("express");
const http = require("http");
const WebSocket = require("ws");

const app = express();

// Serve static files from /public
app.use(express.static(path.join(__dirname, "public")));

const server = http.createServer(app);

// WebSocket server
const wss = new WebSocket.Server({ server });

// Broadcast helper
function broadcast(sender, data) {
  for (const client of wss.clients) {
    if (client !== sender && client.readyState === WebSocket.OPEN) {
      client.send(data);
    }
  }
}

wss.on("connection", (ws) => {
  console.log("Client connected");

  ws.on("message", (data) => {
    // Data is already JSON string from the browser
    broadcast(ws, data);
  });

  ws.on("close", () => {
    console.log("Client disconnected");
  });
});

// Use PORT from environment when deployed, fallback to 8080 locally
const PORT = process.env.PORT || 8080;
server.listen(PORT, () => {
  console.log(`SyncShot listening on http://localhost:${PORT}`);
});
