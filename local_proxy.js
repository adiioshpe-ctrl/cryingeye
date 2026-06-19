const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const PORT = 3000;

const MIME_TYPES = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.wasm': 'application/wasm',
  '.binarypb': 'application/octet-stream',
  '.data': 'application/octet-stream'
};

const server = http.createServer((req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;

  // Enable CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');

  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  // 1. Handle Proxy updates to the Arduino
  if (pathname === '/update') {
    const arduinoIp = parsedUrl.query.ip || '192.168.4.1';
    const vol = parsedUrl.query.vol || '0';
    const acc = parsedUrl.query.acc || '0';
    const theme = parsedUrl.query.theme || '0';

    const arduinoUrl = `http://${arduinoIp}/update?vol=${vol}&acc=${acc}&theme=${theme}`;
    
    console.log(`Proxying request to Arduino: ${arduinoUrl}`);

    // Make request to Arduino backend
    http.get(arduinoUrl, (proxyRes) => {
      let data = '';
      proxyRes.on('data', (chunk) => data += chunk);
      proxyRes.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(data);
      });
    }).on('error', (err) => {
      console.error(`Arduino Connection Error: ${err.message}`);
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'error', message: 'Could not connect to Arduino' }));
    });
    return;
  }

  // 2. Serve static dashboard files
  let safePath = pathname === '/' ? '/index.html' : pathname;
  // Prevent directory traversal
  safePath = path.normalize(safePath).replace(/^(\.\.[\/\\])+/, '');
  const filePath = path.join(__dirname, safePath);

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('File not found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    res.writeHead(200, { 'Content-Type': contentType });
    
    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
  });
});

server.listen(PORT, () => {
  console.log(`================================================================`);
  console.log(`🚀 Phygital Pinwheel Local HTTPS Proxy Server is running!`);
  console.log(`   Local Address: http://localhost:${PORT}`);
  console.log(`================================================================`);
  console.log(`To access sensors on iOS, run this command in another terminal:`);
  console.log(`👉 npx localtunnel --port ${PORT}`);
  console.log(`================================================================`);
});
