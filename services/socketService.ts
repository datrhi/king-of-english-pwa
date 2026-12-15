type Listener = (data: any) => void;

/**
 * Minimal socket.io-like client over a native WebSocket.
 * The backend runs on Cloudflare Workers: one Durable Object per room, reached at
 * `${NEXT_PUBLIC_API_URL}/rooms/:pin/ws`. Frames are JSON `{ event, data }`.
 *
 * Listeners live on this object, not on the connection, so handlers registered
 * before `joinRoom` opens the connection still receive events.
 */
class RoomSocket {
  private ws: WebSocket | null = null;
  private pin: string | null = null;
  private queue: string[] = [];
  private listeners = new Map<string, Set<Listener>>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  get connected() {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  connect(pin: string) {
    if (this.ws && this.pin === pin && this.ws.readyState <= WebSocket.OPEN) return;
    this.disconnect();
    this.pin = pin;

    const ws = new WebSocket(buildRoomSocketUrl(pin));
    this.ws = ws;
    ws.onopen = () => {
      for (const frame of this.queue) ws.send(frame);
      this.queue = [];
      this.pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send("ping");
      }, 25000);
    };
    ws.onmessage = (msg) => {
      if (typeof msg.data !== "string" || msg.data === "pong") return;
      try {
        const { event, data } = JSON.parse(msg.data);
        this.dispatch(event, data);
      } catch {
        // ignore malformed frames
      }
    };
    ws.onerror = () => {
      if (this.ws === ws && ws.readyState !== WebSocket.OPEN) {
        this.dispatch("error", { message: "Could not connect to room server" });
      }
    };
    ws.onclose = () => {
      if (this.ws === ws) this.cleanup();
    };
  }

  emit(event: string, data?: unknown) {
    const frame = JSON.stringify({ event, data });
    if (!this.ws) return;
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(frame);
    else if (this.ws.readyState === WebSocket.CONNECTING) this.queue.push(frame);
  }

  on(event: string, cb: Listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(cb);
    return this;
  }

  once(event: string, cb: Listener) {
    const wrapper: Listener = (data) => {
      this.listeners.get(event)?.delete(wrapper);
      cb(data);
    };
    return this.on(event, wrapper);
  }

  /** Remove one listener, or every listener for the event. */
  off(event: string, cb?: Listener) {
    if (cb) this.listeners.get(event)?.delete(cb);
    else this.listeners.delete(event);
    return this;
  }

  disconnect() {
    const ws = this.ws;
    this.cleanup();
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close(1000, "client disconnect");
  }

  private cleanup() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    this.ws = null;
    this.pin = null;
    this.queue = [];
  }

  private dispatch(event: string, data: unknown) {
    Array.from(this.listeners.get(event) ?? []).forEach((cb) => cb(data));
  }
}

export type Socket = RoomSocket;

const buildRoomSocketUrl = (pin: string) => {
  const apiUrl = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8787/api").replace(
    /\/$/,
    ""
  );
  return `${apiUrl.replace(/^http/, "ws")}/rooms/${encodeURIComponent(pin)}/ws`;
};

const socket = new RoomSocket();

/**
 * Open (or reuse) the realtime connection for a room
 */
export const initializeRoomSocket = (pinCode: string): Socket => {
  socket.connect(pinCode);
  return socket;
};

/**
 * Get the room socket (listeners can be attached before connecting)
 */
export const getRoomSocket = (): Socket | null => {
  return socket;
};

export interface RoomUser {
  id: string;
  name: string;
  avatar?: string;
  isHost: boolean;
  isMe: boolean;
}

export interface Exercise {
  id: string;
  name: string;
  image?: string;
}

export interface RoomData {
  pinCode: string;
  name: string;
  exerciseId: string;
  exercise?: Exercise;
  image?: string;
  createdAt: string;
  updatedAt: string;
}

export interface JoinedRoomResponse {
  pinCode: string;
  room: RoomData;
  user: RoomUser;
  users: RoomUser[];
  isHost: boolean;
  message: string;
}

/**
 * Join a room with user details
 */
export const joinRoom = (
  pinCode: string,
  name: string,
  avatar?: string
): Promise<{
  success: boolean;
  data?: JoinedRoomResponse;
  error?: string;
}> => {
  return new Promise((resolve) => {
    const roomSocket = initializeRoomSocket(pinCode);

    const onJoined = (data: JoinedRoomResponse) => {
      roomSocket.off("joinedRoom", onJoined).off("error", onError);
      console.log("Successfully joined room:", data);
      resolve({ success: true, data });
    };
    const onError = (error: { message: string }) => {
      roomSocket.off("joinedRoom", onJoined).off("error", onError);
      console.error("Error joining room:", error);
      resolve({ success: false, error: error.message });
    };
    roomSocket.on("joinedRoom", onJoined);
    roomSocket.on("error", onError);

    // Emit join room event
    roomSocket.emit("joinRoom", { pinCode, name, avatar });
  });
};

/**
 * Leave a room
 */
export const leaveRoom = (pinCode: string): void => {
  const roomSocket = getRoomSocket();
  if (roomSocket) {
    roomSocket.emit("leaveRoom", { pinCode });
  }
};

/**
 * Listen for when a user joins the room
 */
export const onUserJoined = (
  callback: (data: { pinCode: string; user: RoomUser }) => void
) => {
  const roomSocket = getRoomSocket();
  if (roomSocket) {
    roomSocket.on("userJoined", callback);
  }
};

/**
 * Listen for when a user leaves the room
 */
export const onUserLeft = (
  callback: (data: { pinCode: string; user: RoomUser }) => void
) => {
  const roomSocket = getRoomSocket();
  if (roomSocket) {
    roomSocket.on("userLeft", callback);
  }
};

/**
 * Remove user joined listener
 */
export const offUserJoined = () => {
  const roomSocket = getRoomSocket();
  if (roomSocket) {
    roomSocket.off("userJoined");
  }
};

/**
 * Remove user left listener
 */
export const offUserLeft = () => {
  const roomSocket = getRoomSocket();
  if (roomSocket) {
    roomSocket.off("userLeft");
  }
};

/**
 * Listen for when the room is closed (host left)
 */
export const onRoomClosed = (
  callback: (data: { pinCode: string; reason: string; message: string }) => void
) => {
  const roomSocket = getRoomSocket();
  if (roomSocket) {
    roomSocket.on("roomClosed", callback);
  }
};

/**
 * Remove room closed listener
 */
export const offRoomClosed = () => {
  const roomSocket = getRoomSocket();
  if (roomSocket) {
    roomSocket.off("roomClosed");
  }
};

/**
 * Disconnect from socket
 */
export const disconnectRoomSocket = () => {
  socket.disconnect();
};

/**
 * Emit a room event (typically used by host)
 */
export const emitRoomEvent = (
  pinCode: string,
  action: string,
  data?: unknown
): void => {
  const roomSocket = getRoomSocket();
  if (roomSocket) {
    roomSocket.emit("roomEvent", {
      pinCode,
      action,
      data,
    });
  }
};

/**
 * Listen for room events
 */
export const onRoomEvent = (
  callback: (data: {
    pinCode: string;
    userId?: string;
    username?: string;
    action: string;
    data: unknown;
    socketId: string;
  }) => void
) => {
  const roomSocket = getRoomSocket();
  if (roomSocket) {
    roomSocket.on("roomEvent", callback);
  }
};

/**
 * Remove room event listener
 */
export const offRoomEvent = () => {
  const roomSocket = getRoomSocket();
  if (roomSocket) {
    roomSocket.off("roomEvent");
  }
};

export const onRoomUsers = (
  callback: (data: {
    pinCode: string;
    users: RoomUser[];
    count: number;
    socketId: string;
  }) => void
) => {
  const roomSocket = getRoomSocket();
  if (roomSocket) {
    roomSocket.on("roomUsers", callback);
  }
};

export const offRoomUsers = () => {
  const roomSocket = getRoomSocket();
  if (roomSocket) {
    roomSocket.off("roomUsers");
  }
};

export const emitGetRoomUsers = (pinCode: string) => {
  const roomSocket = getRoomSocket();
  if (roomSocket) {
    roomSocket.emit("getRoomUsers", { pinCode });
  }
};

/**
 * Update user information (name and/or avatar) in a room
 */
export const updateUser = (
  pinCode: string,
  name: string,
  avatar?: string
): void => {
  const roomSocket = getRoomSocket();
  if (roomSocket) {
    roomSocket.emit("updateUser", { pinCode, name, avatar });
  }
};

/**
 * Listen for when a user's information is updated
 */
export const onUserUpdated = (
  callback: (data: { pinCode: string; user: RoomUser }) => void
) => {
  const roomSocket = getRoomSocket();
  if (roomSocket) {
    roomSocket.on("userUpdated", callback);
  }
};

/**
 * Remove user updated listener
 */
export const offUserUpdated = () => {
  const roomSocket = getRoomSocket();
  if (roomSocket) {
    roomSocket.off("userUpdated");
  }
};
