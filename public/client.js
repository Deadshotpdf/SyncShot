// DOM references
const video = document.getElementById("video");
const statusEl = document.getElementById("status");
const fileInput = document.getElementById("fileInput");
const subInput = document.getElementById("subInput");
const videoNameEl = document.getElementById("videoName");
const subNameEl = document.getElementById("subName");
const playPauseBtn = document.getElementById("playPauseBtn");
const progressBar = document.getElementById("progressBar");
const currentTimeLabel = document.getElementById("currentTimeLabel");
const durationLabel = document.getElementById("durationLabel");
const volumeSlider = document.getElementById("volumeSlider");
const fullscreenBtn = document.getElementById("fullscreenBtn");
const playerShell = document.getElementById("playerShell");
const controls = document.getElementById("controls");

const nameInput = document.getElementById("nameInput");
const roomInput = document.getElementById("roomInput");
const createRoomBtn = document.getElementById("createRoomBtn");
const joinRoomBtn = document.getElementById("joinRoomBtn");
const roomStatusHint = document.getElementById("roomStatusHint");
const roomCodeDisplay = document.getElementById("roomCodeDisplay");
const participantsList = document.getElementById("participantsList");
const roomIndicator = document.getElementById("roomIndicator");

// WebSocket (works locally and when deployed)
const ws = new WebSocket(
  (location.protocol === "https:" ? "wss://" : "ws://") + location.host
);
ws.binaryType = "arraybuffer";

// state
let hasVideoLoaded = false;
let ignoreEvents = false;
let lastKnownTime = 0;
let currentTrackUrl = null;
let isDraggingProgress = false;
let hideControlsTimeout = null;
let hideCursorTimeout = null;

let currentRoomId = null;
let myUserId = null;

// helpers
function formatTime(sec) {
  if (!isFinite(sec)) return "0:00";
  const s = Math.floor(sec % 60)
    .toString()
    .padStart(2, "0");
  const m = Math.floor(sec / 60);
  return `${m}:${s}`;
}

function randomRoomCode() {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

// --- WebSocket status
ws.addEventListener("open", () => {
  statusEl.textContent = "WebSocket: connected ✅";
  statusEl.classList.add("status-ok");
  statusEl.classList.remove("status-error");
});

ws.addEventListener("close", () => {
  statusEl.textContent = "WebSocket: disconnected ❌";
  statusEl.classList.remove("status-ok");
  statusEl.classList.add("status-error");
});

ws.addEventListener("error", () => {
  statusEl.textContent = "WebSocket: error ⚠️";
  statusEl.classList.remove("status-ok");
  statusEl.classList.add("status-error");
});

// --- Room UI helpers
function updateRoomUINotJoined() {
  currentRoomId = null;
  myUserId = null;
  roomCodeDisplay.textContent = "—";
  roomStatusHint.textContent =
    "Not in a room. Create one or join with a code.";
  participantsList.innerHTML = "";
  roomIndicator.textContent = "No room";
}

function updateRoomUIJoined(roomId) {
  roomCodeDisplay.textContent = roomId;
  roomStatusHint.textContent =
    "In room " + roomId + ". Share the code with friends.";
  roomIndicator.textContent = "Room " + roomId;
}

updateRoomUINotJoined();

function joinRoom(roomId, name) {
  if (ws.readyState !== WebSocket.OPEN) {
    roomStatusHint.textContent = "WebSocket not connected yet. Please wait…";
    return;
  }
  const payload = {
    event: "joinRoom",
    roomId,
    name,
  };
  ws.send(JSON.stringify(payload));
  roomStatusHint.textContent = "Joining room " + roomId + " …";
}

// join/create buttons
createRoomBtn.addEventListener("click", () => {
  const name = (nameInput.value || "").trim() || "Guest";
  const roomId = randomRoomCode();
  roomInput.value = roomId;
  joinRoom(roomId, name);
});

joinRoomBtn.addEventListener("click", () => {
  const name = (nameInput.value || "").trim() || "Guest";
  const roomId = (roomInput.value || "").trim().toUpperCase();
  if (!roomId) {
    roomStatusHint.textContent = "Please enter a room code.";
    return;
  }
  joinRoom(roomId, name);
});

// --- Load video
fileInput.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  video.src = url;
  hasVideoLoaded = true;
  lastKnownTime = 0;
  videoNameEl.textContent = file.name;
});

// --- Load subtitles
subInput.addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  subNameEl.textContent = file.name;

  if (currentTrackUrl) {
    URL.revokeObjectURL(currentTrackUrl);
    currentTrackUrl = null;
  }
  [...video.querySelectorAll("track")].forEach((t) => t.remove());

  let vttBlob;
  if (file.name.toLowerCase().endsWith(".vtt")) {
    vttBlob = file;
  } else {
    const srtText = await file.text();
    const vttText = srtToVtt(srtText);
    vttBlob = new Blob([vttText], { type: "text/vtt" });
  }

  const trackUrl = URL.createObjectURL(vttBlob);
  currentTrackUrl = trackUrl;

  const trackEl = document.createElement("track");
  trackEl.kind = "subtitles";
  trackEl.label = "Subtitles";
  trackEl.srclang = "en";
  trackEl.src = trackUrl;
  trackEl.default = true;
  video.appendChild(trackEl);

  trackEl.addEventListener("load", () => {
    if (trackEl.track) trackEl.track.mode = "showing";
    for (let i = 0; i < video.textTracks.length; i++) {
      video.textTracks[i].mode = "showing";
    }
  });
});

// SRT -> VTT
function srtToVtt(srt) {
  let vtt = "WEBVTT\n\n";
  vtt += srt
    .replace(/\r+/g, "")
    .split("\n")
    .map((line) => {
      if (
        line.match(
          /^\d{2}:\d{2}:\d{2},\d{3}\s-->\s\d{2}:\d{2}:\d{2},\d{3}/
        )
      ) {
        return line.replace(/,/g, ".");
      }
      return line;
    })
    .join("\n");
  return vtt;
}

// --- Custom controls
playPauseBtn.addEventListener("click", () => {
  if (!hasVideoLoaded) return;
  if (video.paused) video.play();
  else video.pause();
});

video.addEventListener("play", () => {
  playPauseBtn.textContent = "⏸";
});

video.addEventListener("pause", () => {
  playPauseBtn.textContent = "▶";
});

video.addEventListener("loadedmetadata", () => {
  durationLabel.textContent = formatTime(video.duration);
  progressBar.value = 0;
});

video.addEventListener("timeupdate", () => {
  if (!hasVideoLoaded || isDraggingProgress) return;
  currentTimeLabel.textContent = formatTime(video.currentTime);
  if (video.duration) {
    const ratio = video.currentTime / video.duration;
    progressBar.value = Math.floor(ratio * 1000);
  }
});

// progress drag preview (no seek yet)
progressBar.addEventListener("input", () => {
  if (!hasVideoLoaded) return;
  isDraggingProgress = true;
  if (video.duration) {
    const ratio = progressBar.value / 1000;
    const newTime = ratio * video.duration;
    currentTimeLabel.textContent = formatTime(newTime);
  }
});

// release slider: seek + send
progressBar.addEventListener("change", () => {
  if (!hasVideoLoaded || !video.duration) return;
  const ratio = progressBar.value / 1000;
  const newTime = ratio * video.duration;

  video.currentTime = newTime;
  isDraggingProgress = false;
  lastKnownTime = newTime;

  send("seek", { t: newTime });
});

volumeSlider.addEventListener("input", () => {
  video.volume = volumeSlider.value / 100;
});
video.volume = 0.8;

fullscreenBtn.addEventListener("click", () => {
  if (!document.fullscreenElement) {
    if (playerShell.requestFullscreen) {
      playerShell.requestFullscreen();
    }
  } else {
    if (document.exitFullscreen) {
      document.exitFullscreen();
    }
  }
});

// --- Fullscreen controls & cursor auto-hide
if (controls) {
  controls.classList.add("show"); // visible by default

  function showControlsTemporarily() {
    if (document.fullscreenElement !== playerShell) return;

    // show controls + cursor
    controls.classList.add("show");
    playerShell.classList.remove("hide-cursor");

    clearTimeout(hideControlsTimeout);
    clearTimeout(hideCursorTimeout);

    // hide controls after 2s
    hideControlsTimeout = setTimeout(() => {
      controls.classList.remove("show");
    }, 2000);

    // hide cursor after 2s
    hideCursorTimeout = setTimeout(() => {
      if (document.fullscreenElement === playerShell) {
        playerShell.classList.add("hide-cursor");
      }
    }, 2000);
  }

  // mouse move = show again
  playerShell.addEventListener("mousemove", showControlsTemporarily);

  document.addEventListener("fullscreenchange", () => {
    if (document.fullscreenElement === playerShell) {
      // entered fullscreen
      showControlsTemporarily();
    } else {
      // leaving fullscreen: always show controls & cursor
      controls.classList.add("show");
      playerShell.classList.remove("hide-cursor");
      clearTimeout(hideControlsTimeout);
      clearTimeout(hideCursorTimeout);
    }
  });
}

// --- Sync helpers
function send(event, data = {}) {
  if (ws.readyState === WebSocket.OPEN && currentRoomId) {
    ws.send(JSON.stringify({ event, roomId: currentRoomId, ...data }));
  }
}

// Local -> remote
video.addEventListener("play", () => {
  if (!hasVideoLoaded || ignoreEvents || !currentRoomId) return;
  send("play", { t: video.currentTime });
});

video.addEventListener("pause", () => {
  if (!hasVideoLoaded || ignoreEvents || !currentRoomId) return;
  send("pause", { t: video.currentTime });
});

// Remote -> local & room events
ws.addEventListener("message", async (event) => {
  let text;
  if (typeof event.data === "string") text = event.data;
  else if (event.data instanceof Blob) text = await event.data.text();
  else text = new TextDecoder().decode(event.data);

  const data = JSON.parse(text);

  // Room events
  if (data.event === "roomJoined") {
    currentRoomId = data.roomId;
    myUserId = data.userId;
    updateRoomUIJoined(data.roomId);
    return;
  }

  if (data.event === "roomUpdate") {
    if (!currentRoomId || data.roomId !== currentRoomId) return;
    participantsList.innerHTML = "";
    (data.users || []).forEach((u) => {
      const li = document.createElement("li");
      const nameSpan = document.createElement("span");
      nameSpan.textContent = u.name || "Guest";
      li.appendChild(nameSpan);
      if (u.id === myUserId) {
        const badge = document.createElement("span");
        badge.className = "badge-self";
        badge.textContent = "you";
        li.appendChild(badge);
      }
      participantsList.appendChild(li);
    });
    return;
  }

  // Playback sync events – only for our room
  if (!currentRoomId || data.roomId !== currentRoomId) return;
  if (!hasVideoLoaded) return;

  ignoreEvents = true;

  if (typeof data.t === "number") {
    video.currentTime = data.t;
    lastKnownTime = data.t;
  }

  if (data.event === "play") {
    video.play().catch(() => {});
  } else if (data.event === "pause") {
    video.pause();
  }

  setTimeout(() => {
    ignoreEvents = false;
  }, 150);
});
