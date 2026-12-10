const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');

const repoRoot = path.resolve(__dirname, '..');
const aiDir = path.join(repoRoot, 'apps', 'ai-service');
const port = Number(process.env.AI_SERVICE_PORT || 8000);

function isPortOpen(p, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    sock.setTimeout(800);
    sock.once('connect', () => { sock.destroy(); resolve(true); });
    sock.once('timeout', () => { sock.destroy(); resolve(false); });
    sock.once('error', () => { sock.destroy(); resolve(false); });
    sock.connect(p, host);
  });
}

function resolvePythonBin() {
  const candidates = process.platform === 'win32'
    ? [
        path.join(aiDir, '.venv', 'Scripts', 'python.exe'),
        path.join(repoRoot, '.venv', 'Scripts', 'python.exe'),
      ]
    : [
        path.join(aiDir, '.venv', 'bin', 'python'),
        path.join(repoRoot, '.venv', 'bin', 'python'),
      ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return process.platform === 'win32' ? 'python' : 'python3';
}

(async () => {
  if (await isPortOpen(port)) {
    console.log(`⚡ [Civiora] AI Service is already active on port ${port}.`);
    process.exit(0);
  }

  const pyBin = resolvePythonBin();
  console.log(`🧠 [Civiora] Starting AI Service on port ${port} using ${pyBin}`);
  const proc = spawn(pyBin, ['-m', 'uvicorn', 'app.main:app', '--host', '0.0.0.0', '--port', String(port)], {
    cwd: aiDir,
    stdio: 'inherit',
  });

  const shutdown = () => {
    if (proc && !proc.killed) proc.kill();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('exit', shutdown);

  proc.on('exit', (code) => {
    if (code && code !== 0) {
      console.warn(`⚠️ [Civiora] AI Service exited with code ${code}. Fallback review mode remains available.`);
    }
    process.exit(0);
  });
})();
