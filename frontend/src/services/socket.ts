import { io, Socket } from 'socket.io-client';

// Connect with pure WebSocket transport so Nginx least_conn distributes
// concurrent browser tabs across app-node-1, app-node-2, app-node-3
// and reconnects seamlessly to surviving nodes if one container stops.
export const socket: Socket = io('/', {
  path: '/socket.io',
  transports: ['websocket'],
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 500,
  reconnectionDelayMax: 2000,
});
