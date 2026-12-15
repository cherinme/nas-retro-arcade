import { io, type Socket } from 'socket.io-client';
import { localStore } from './api';

let socket: Socket | null = null;

export function connectNetplaySocket(): Socket {
  if (socket) {
    socket.auth = {
      unlockToken: localStore.getUnlockToken(),
      playerToken: localStore.getPlayerToken(),
    };
    if (!socket.connected) socket.connect();
    return socket;
  }

  socket = io({
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 600,
    withCredentials: true,
    transports: ['websocket', 'polling'],
    auth: {
      unlockToken: localStore.getUnlockToken(),
      playerToken: localStore.getPlayerToken(),
    },
  });
  return socket;
}

export function getNetplaySocket(): Socket | null {
  return socket;
}

export function emitAck<T = { ok: boolean; error?: string }>(
  sock: Socket,
  event: string,
  payload?: unknown
): Promise<T> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve({ ok: false, error: '网络超时' } as T), 8000);
    const done = (res: T) => {
      window.clearTimeout(timer);
      resolve(res);
    };
    if (payload === undefined) sock.emit(event, done);
    else sock.emit(event, payload, done);
  });
}
