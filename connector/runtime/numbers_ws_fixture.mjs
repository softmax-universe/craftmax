// Test-only actual WebSocket receiver after the production numeric inversion.
import { once } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws';
import { unpackEvent } from './event-numbers.mjs';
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
for (const message of messages) {
  if (message.type !== 'event' || message.body?.kind !== 'mc.state') throw Error('expected selected state event');
  socket.send(JSON.stringify({...message, body: {...message.body, payload: unpackEvent(message.body.payload)}}));
}
await done;
await new Promise(resolve => server.close(resolve));
console.log(JSON.stringify(received));
