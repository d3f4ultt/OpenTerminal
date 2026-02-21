const http = require('http');
const { WebSocketServer } = require('ws');
const pty = require('node-pty');
const path = require('path');
const fs = require('fs');

const PORT = 3000;
const HTML_PATH = path.join(__dirname, 'index.html');

// ── HTTP server ─────────────────────────────────────────────────────────────
const httpServer = http.createServer((req, res) => {
  if (req.url === '/' || req.url === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    fs.createReadStream(HTML_PATH).pipe(res);
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
});

// ── WebSocket server ────────────────────────────────────────────────────────
const wss = new WebSocketServer({ server: httpServer });

wss.on('connection', (ws) => {
  console.log('[+] Client connected');

  // Spawn a real PTY — interactive programs (claude, vim, etc.) will work
  const shell = pty.spawn('powershell.exe', ['-NoLogo'], {
    name: 'xterm-256color',
    cols: 220,
    rows: 50,
    cwd: process.env.USERPROFILE || 'C:\\',
    env: process.env,
  });

  // PTY output → ws (raw terminal data including ANSI codes)
  shell.onData((data) => {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ type: 'output', data }));
    }
  });

  shell.onExit(({ exitCode }) => {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ type: 'exit', data: `\r\n[Process exited with code ${exitCode}]` }));
    }
    ws.close();
  });

  // ws → PTY stdin
  ws.on('message', (msg) => {
    try {
      const { type, data } = JSON.parse(msg);
      if (type === 'input') {
        shell.write(data);
      }
      // Terminal resize support
      if (type === 'resize') {
        shell.resize(data.cols, data.rows);
      }
    } catch (e) {
      console.error('Bad message:', e);
    }
  });

  ws.on('close', () => {
    console.log('[-] Client disconnected');
    shell.kill();
  });
});

httpServer.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  Web Terminal running → http://localhost:${PORT}\n`);
});
