import { io, type Socket } from "socket.io-client";

const SOCKET_BASE_URL = (import.meta.env.VITE_SOCKET_URL as string | undefined) ?? "";

let socketInstance: Socket | null = null;
let connectedUserKey: string | null = null;

export const connectNotificationSocket = (userKey: string): Socket => {
  if (socketInstance && connectedUserKey === userKey) {
    if (!socketInstance.connected) {
      socketInstance.connect();
    }
    return socketInstance;
  }

  if (socketInstance) {
    socketInstance.removeAllListeners();
    socketInstance.disconnect();
    socketInstance = null;
  }

  connectedUserKey = userKey;
  socketInstance = io(SOCKET_BASE_URL || undefined, {
    withCredentials: true,
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10_000,
  });

  return socketInstance;
};

export const disconnectNotificationSocket = (): void => {
  if (socketInstance) {
    socketInstance.removeAllListeners();
    socketInstance.disconnect();
    socketInstance = null;
  }
  connectedUserKey = null;
};

export const getNotificationSocket = (): Socket | null => socketInstance;
