// Socket.IO v4 over WebSocket only. This Consumer speaks a single namespace,
// text events and numbered acknowledgements. Never negotiate another transport.
const namespace = '/v1/consumer,';
const errors = new Map([
  ['COMMAND_SOURCE_DISABLED', 'disabled'],
  ['COMMAND_SOURCE_NOT_FOUND', 'disconnected'],
  ['COMMAND_NOT_SUPPORTED', 'unsupported'],
  ['TIMEOUT', 'timeout'],
]);

function unpack(name, reply) {
  if (reply?.ok === true)
    return reply.value == null ? { state: 'unavailable' } : { state: 'ok', value: reply.value };
  const { code, metadata } = reply?.error ?? {};
  if (code === 'COMMAND_FAILED') {
    const reason = metadata?.reason;
    if (
      (name === 'flightplan.get' && reason === 'FLIGHTPLAN_NOT_AVAILABLE') ||
      (name === 'atis.get' && reason === 'ATIS_NOT_AVAILABLE')
    )
      return { state: 'unavailable' };
  }
  return { state: errors.get(code) ?? (code ? 'command_failed' : 'invalid') };
}

export function channel(socket, consume, signal, deadlines) {
  let phase = 'open';
  let stopped;
  let nextId = 1;
  const awaiting = new Map();
  const ready = Promise.withResolvers();
  const handshake = setTimeout(() => stop('timeout'), deadlines.command);
  // A recorder session has no overall deadline. Detect a half-open connection
  // even when the simulator is idle by watching Engine.IO frames (including pings).
  const overall = setTimeout(() => stop('timeout'), deadlines.idle ?? deadlines.total);
  const cancel = () => stop('cancelled');

  function stop(reason) {
    if (stopped) return;
    stopped = reason;
    clearTimeout(overall);
    clearTimeout(handshake);
    signal?.removeEventListener('abort', cancel);
    ready.resolve(reason);
    for (const call of awaiting.values()) call.finish({ state: reason });
    consume('end');
    try {
      if (phase === 'ready' && socket.readyState === 1) socket.send('41' + namespace);
    } finally {
      socket.terminate();
    }
  }

  function read(frame, binary) {
    if (stopped) return;
    if (binary || frame.length > 2 ** 21) return stop(binary ? 'invalid' : 'too_large');
    if (deadlines.idle) overall.refresh();
    const line = frame.toString();
    if (line === '1' || line === '41' + namespace || line.startsWith('44' + namespace)) {
      return stop('disconnected');
    }
    // Engine.IO ping and pong are transport frames, even before the namespace joins.
    if (line === '2') return socket.send('3');
    if (phase === 'open' && line.startsWith('0{')) {
      JSON.parse(line.slice(1));
      phase = 'join';
      return socket.send('40' + namespace);
    }
    if (phase === 'join' && line.startsWith('40' + namespace)) {
      const body = line.slice(2 + namespace.length);
      if (body) JSON.parse(body);
      phase = 'ready';
      clearTimeout(handshake);
      return ready.resolve('ok');
    }
    if (phase !== 'ready' || !line.startsWith(namespace, 2)) return stop('invalid');
    // Strip the Engine.IO message type, Socket.IO type and namespace.
    // Events (42) carry JSON directly. Acknowledgements (43) prefix it with a call ID.
    const packet = line.slice(2 + namespace.length);
    if (line.startsWith('42')) {
      const event = JSON.parse(packet);
      if (!Array.isArray(event) || typeof event[0] !== 'string') return stop('invalid');
      return consume(event[0], event[1]);
    }
    const ack = /^(\d+)\[/.exec(packet);
    if (!line.startsWith('43') || !ack) return stop('invalid');
    const call = awaiting.get(ack[1]);
    // Late replies belong to an expired command, never to its successor.
    if (call) call.finish(unpack(call.name, JSON.parse(packet.slice(ack[1].length))[0]));
  }

  socket.on('message', (data, binary) => {
    try {
      read(data, binary);
    } catch {
      stop('invalid');
    }
  });
  const lost = () => stop(phase === 'ready' ? 'disconnected' : 'unreachable');
  socket.on('close', lost);
  socket.on('error', error => {
    if (error.code === 'WS_ERR_UNSUPPORTED_MESSAGE_LENGTH') stop('too_large');
    else lost();
  });
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();

  function request(name, ...args) {
    if (stopped) return Promise.resolve({ state: stopped });
    const id = String(nextId++);
    return new Promise(resolve => {
      const timer = setTimeout(() => finish({ state: 'timeout' }), deadlines.command);
      function finish(result) {
        clearTimeout(timer);
        awaiting.delete(id);
        resolve(result);
      }
      awaiting.set(id, { name, finish });
      try {
        socket.send('42' + namespace + id + JSON.stringify([name, ...args]));
      } catch {
        stop('disconnected');
      }
    });
  }
  return {
    ready: ready.promise,
    request,
    get ended() {
      return stopped;
    },
    close: () => stop('closed'),
  };
}
