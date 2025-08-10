// server.js - AeroPanel main loader
const fs = require('fs');
const path = require('path');
const express = require('express');
const bodyParser = require('body-parser');
const cookieParser = require('cookie-parser');

// ensure folders
if (!fs.existsSync(path.join(__dirname, 'data'))) fs.mkdirSync(path.join(__dirname, 'data'));
if (!fs.existsSync(path.join(__dirname, 'public'))) fs.mkdirSync(path.join(__dirname, 'public'));

const app = express();
const http = require('http').createServer(app);
const WebSocket = require('ws');

app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(cookieParser());
app.use('/public', express.static(path.join(__dirname, 'public')));

// mount routes
const usersRoute = require('./routes/users');
const loginRoute = require('./routes/login');
const dashRoute = require('./routes/dash');
const instancesRoute = require('./routes/instances');
const settingsRoute = require('./routes/settings');
const nodeRoute = require('./routes/node');
const eggsRoute = require('./routes/eggs');
const otherSettingsRoute = require('./routes/other_settings');

app.use('/api/users', usersRoute);
app.use('/', loginRoute);
app.use('/dashboard', dashRoute);
app.use('/api/instances', instancesRoute);
app.use('/api/settings', settingsRoute);
app.use('/api/node', nodeRoute);
app.use('/api/eggs', eggsRoute);
app.use('/api/other', otherSettingsRoute);

// Create WebSocket server for wings and admin
const wss = new WebSocket.Server({ server: http, path: '/ws' });
const WINGS = new Map(); // wingId -> { ws, info, lastSeen }
const ADMIN_CLIENTS = new Set();

wss.on('connection', (socket, req) => {
  // initial handshake message expected to identify type
  socket.once('message', (msg) => {
    try {
      const m = JSON.parse(msg.toString());
      if (m.type === 'register_wing') {
        const wingId = m.payload && (m.payload.wingId || m.payload.id) || ('wing-' + Date.now());
        WINGS.set(wingId, { ws: socket, info: m.payload || {}, lastSeen: Date.now() });
        console.log('Wing connected', wingId);
        socket.wingId = wingId;

        // send ack
        socket.send(JSON.stringify({ type: 'registered', payload: { wingId } }));

        socket.on('message', (raw) => {
          try {
            const mm = JSON.parse(raw.toString());
            // forward wing messages to admin clients
            ADMIN_CLIENTS.forEach(c => { if (c.readyState === WebSocket.OPEN) c.send(JSON.stringify({ from: 'wing', wingId, msg: mm })); });
          } catch (e) { }
        });

        socket.on('close', () => { WINGS.delete(wingId); console.log('Wing disconnected', wingId); });
      } else if (m.type === 'register_admin') {
        ADMIN_CLIENTS.add(socket);
        console.log('Admin WS connected');

        socket.on('message', (raw) => {
          try { const mm = JSON.parse(raw.toString()); /* handle admin ws messages if needed */ } catch (e) { }
        });

        socket.on('close', () => ADMIN_CLIENTS.delete(socket));
      } else {
        // unrecognized initial message - close
        socket.close();
      }
    } catch (e) { socket.close(); }
  });
});

// expose a simple method to send command to wing
app.post('/internal/send-to-wing/:wingId', (req, res) => {
  const wingId = req.params.wingId;
  const w = WINGS.get(wingId);
  if (!w) return res.status(404).json({ error: 'wing_not_connected' });
  try { w.ws.send(JSON.stringify(req.body)); res.json({ ok: true }); }
  catch (e) { res.status(500).json({ error: 'send_failed' }); }
});

// Start server
const PORT = process.env.PORT || 8080;
http.listen(PORT, () => console.log(`AeroPanel running at http://localhost:${PORT}`));

module.exports = { app, WINGS, ADMIN_CLIENTS };
