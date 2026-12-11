
export class RimRivalsRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      return Response.json({
        name: "Rim Rivals Room",
        status: "online",
        players: this.ctx.getWebSockets().length,
        maxPlayers: 2
      });
    }

    const existingPlayers = this.ctx.getWebSockets();

    if (existingPlayers.length >= 2) {
      return new Response("Room is full", {
        status: 409
      });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    const playerId = crypto.randomUUID();

    server.serializeAttachment({ playerId });

    this.ctx.acceptWebSocket(server);

    server.send(JSON.stringify({
      type: "connected",
      playerId,
      players: existingPlayers.length + 1,
      maxPlayers: 2
    }));

    for (const socket of existingPlayers) {
      socket.send(JSON.stringify({
        type: "player_joined",
        playerId,
        players: existingPlayers.length + 1
      }));
    }

    return new Response(null, {
      status: 101,
      webSocket: client
    });
  }

  webSocketMessage(socket, message) {
    if (typeof message !== "string" || message.length > 16384) {
      return;
    }

    let data;

    try {
      data = JSON.parse(message);
    } catch {
      return;
    }

    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return;
    }

    const playerId =
      socket.deserializeAttachment()?.playerId;

    if (!playerId) return;

    const outgoing = JSON.stringify({
      type: "player_message",
      playerId,
      data
    });

    for (const other of this.ctx.getWebSockets()) {
      if (other !== socket) {
        try {
          other.send(outgoing);
        } catch {
          // Ignore disconnected players.
        }
      }
    }
  }

  webSocketClose(socket) {
    this.removePlayer(socket);
  }

  webSocketError(socket) {
    this.removePlayer(socket);
  }

  removePlayer(socket) {
    const playerId =
      socket.deserializeAttachment()?.playerId;

    for (const other of this.ctx.getWebSockets()) {
      if (other !== socket) {
        try {
          other.send(JSON.stringify({
            type: "player_left",
            playerId,
            players: Math.max(
              0,
              this.ctx.getWebSockets().length - 1
            )
          }));
        } catch {
          // Ignore disconnected players.
        }
      }
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/") {
      return Response.json({
        name: "Rim Rivals Multiplayer",
        status: "online",
        version: 2
      });
    }

    if (url.pathname === "/room") {
      const roomCode = url.searchParams.get("code");

      if (
        !roomCode ||
        !/^[A-Z0-9]{4,8}$/i.test(roomCode)
      ) {
        return Response.json({
          error: "Invalid room code"
        }, {
          status: 400
        });
      }

      const id = env.ROOMS.idFromName(
        roomCode.toUpperCase()
      );

      const room = env.ROOMS.get(id);

      return room.fetch(request);
    }

    return new Response("Not found", {
      status: 404
    });
  }
};
