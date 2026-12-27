/* ===== Liberty Finance — static dev server (LOCAL PREVIEW ONLY) =====
 *
 * GitHub Pages serves the very same files in production; this tiny server is
 * only here so you can preview the site locally:  node server.js
 *
 * No API, no file access — everything runs client-side in the browser.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

// 8765 unless a port is given: `node server.js 8766` or the PORT environment variable
// (a second preview next to one already running). The LibertyFinance API accepts calls
// only from the addresses in its Cors:AllowedOrigins setting.
const PORT = Number(process.env.PORT || process.argv[2]) || 8765;
const PUBLIC_FOLDER = __dirname;

const MIME = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

const server = http.createServer((request, response) => {
  const parsedUrl = new URL(request.url, 'http://localhost');
  let filePath = parsedUrl.pathname === '/' ? '/index.html' : decodeURIComponent(parsedUrl.pathname);
  filePath = path.normalize(filePath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_FOLDER, filePath);

  // Prevent directory traversal
  if (!fullPath.startsWith(PUBLIC_FOLDER)) {
    response.writeHead(403);
    response.end('Forbidden');
    return;
  }

  // A folder (such as /luc/) serves its index.html, as GitHub Pages does. Without the
  // closing slash it redirects first, so the page's relative links resolve inside the folder.
  fs.stat(fullPath, (statError, stats) => {
    if (!statError && stats.isDirectory()) {
      if (!parsedUrl.pathname.endsWith('/')) {
        response.writeHead(301, { Location: parsedUrl.pathname + '/' + parsedUrl.search });
        response.end();
        return;
      }
      sendFile(response, path.join(fullPath, 'index.html'));
      return;
    }
    sendFile(response, fullPath);
  });
});

function sendFile(response, fullPath) {
  const extension = path.extname(fullPath);

  fs.readFile(fullPath, (error, content) => {
    if (error) {
      sendNotFound(response);
      return;
    }
    response.writeHead(200, { 'Content-Type': MIME[extension] || 'application/octet-stream' });
    response.end(content);
  });
}

// An address without a file gets 404.html, as on GitHub Pages: it knows where pages moved to.
function sendNotFound(response) {
  fs.readFile(path.join(PUBLIC_FOLDER, '404.html'), (error, content) => {
    response.writeHead(404, { 'Content-Type': MIME['.html'] });
    response.end(error ? 'Not found' : content);
  });
}

server.listen(PORT, () => {
  console.log('');
  console.log('  ========================================');
  console.log('   LIBERTY FINANCE — Wealth Management');
  console.log('  ========================================');
  console.log('   Local preview: http://localhost:' + PORT);
  console.log('   Production:    GitHub Pages (static files)');
  console.log('  ========================================');
  console.log('');
});
