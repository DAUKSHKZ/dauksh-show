
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" }
});

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 150;
const rooms = new Map();

app.use(express.static("public"));

function makeCode() {
  let code;
  do {
    code = String(Math.floor(1000 + Math.random() * 9000));
  } while (rooms.has(code));
  return code;
}

function cleanName(name) {
  return String(name || "Гонщик")
    .trim()
    .slice(0, 18) || "Гонщик";
}

function publicRoom(room) {
  return {
    code: room.code,
    state: room.state,
    players: [...room.players.values()]
  };
}

function sendRoom(room) {
  io.to(room.code).emit("roomUpdate", publicRoom(room));
}

io.on("connection", (socket) => {

  socket.on("createRoom", (callback) => {
    const code = makeCode();

    const room = {
      code,
      state: "waiting",
      players: new Map()
    };

    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;
    socket.data.host = true;

    callback?.({
      ok: true,
      code,
      room: publicRoom(room)
    });
  });

  socket.on("joinRoom", ({ code, name }, callback) => {
    code = String(code || "").trim();
    const room = rooms.get(code);

    if (!room) {
      return callback?.({
        ok: false,
        error: "Комната не найдена"
      });
    }

    if (room.state !== "waiting") {
      return callback?.({
        ok: false,
        error: "Гонка уже началась"
      });
    }

    if (room.players.size >= MAX_PLAYERS) {
      return callback?.({
        ok: false,
        error: "Максимум 150 участников"
      });
    }

    const player = {
      id: socket.id,
      name: cleanName(name),
      progress: 0,
      level: 0,
      finished: false,
      place: null
    };

    room.players.set(socket.id, player);
    socket.join(code);
    socket.data.roomCode = code;

    callback?.({
      ok: true,
      player,
      room: publicRoom(room)
    });

    sendRoom(room);
  });

  socket.on("startRace", (callback) => {
    const room = rooms.get(socket.data.roomCode);

    if (!room || !socket.data.host) {
      return callback?.({ ok: false });
    }

    room.state = "racing";
    sendRoom(room);

    io.to(room.code).emit("raceStarted");
    callback?.({ ok: true });
  });

  socket.on("voiceLevel", (level) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.state !== "racing") return;

    const player = room.players.get(socket.id);
    if (!player || player.finished) return;

    const value = Math.max(0, Math.min(100, Number(level) || 0));

    player.level = value;
    player.progress = Math.min(
      100,
      player.progress + value * 0.0008
    );

    if (player.progress >= 100) {
      player.finished = true;
      player.place =
        [...room.players.values()].filter(p => p.finished).length;
    }

    sendRoom(room);
  });

  socket.on("disconnect", () => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);

    if (!room) return;

    if (socket.data.host) {
      io.to(code).emit("roomClosed");
      rooms.delete(code);
      return;
    }

    room.players.delete(socket.id);
    sendRoom(room);

    if (room.players.size === 0) {
      rooms.delete(code);
    }
  });

});

app.get("/health", (req, res) => {
  res.json({ status: "ok", maxPlayers: MAX_PLAYERS });
});

server.listen(PORT, () => {
  console.log("DAUKSH SHOW запущен на порту " + PORT);
});
