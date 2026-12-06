// Test-only actual WebSocket receiver after the production numeric inversion.
import { once } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws';
import { unpackSelectedEvent } from './event-numbers.mjs';
let input = '';
for await (const chunk of process.stdin) input += chunk;
const messages = JSON.parse(input);
const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
await once(server, 'listening');
const received = [];
const done = new Promise(resolve => server.on('connection', socket => {
  socket.on('message', bytes => {
    received.push(JSON.parse(bytes));
    if (received.length === messages.length) { socket.close(); resolve(); }
  });
}));
const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}`);
await once(socket, 'open');
for (const request of messages) socket.send(JSON.stringify(unpackSelectedEvent(request, ['mc.state'])));
await done;
await new Promise(resolve => server.close(resolve));
console.log(JSON.stringify(received));
