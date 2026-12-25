import net from 'node:net';
import os from 'node:os';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function getLanIpv4Addresses() {
  const ifaces = os.networkInterfaces();
  const ips = [];
  for (const [name, list] of Object.entries(ifaces)) {
    if (!list || /loopback|vEthernet|WSL|VirtualBox|VMware/i.test(name)) continue;
    for (const entry of list) {
      if (entry.family === 'IPv4' && !entry.internal && !entry.address.startsWith('169.254.')) {
        ips.push({ name, address: entry.address });
      }
    }
  }
  return ips;
}

async function printPhoneQrBanner(port = 5173) {
  const ips = getLanIpv4Addresses();
  const primary = ips.find((x) => /wi-?fi/i.test(x.name)) || ips[0];
  if (!primary) return;
  const phoneUrl = `http://${primary.address}:${port}`;
  try {
    const QRCode = require(path.join(rootDir, 'client', 'node_modules', 'qrcode'));
    const terminalQr = await QRCode.toString(phoneUrl, { type: 'terminal', small: true });
    console.log(`\n[PHONE ACCESS] Scan QR on same Wi-Fi (${primary.name}) -> ${phoneUrl}\n${terminalQr}`);
  } catch {
    console.log(`\n[PHONE ACCESS] Open on same Wi-Fi (${primary.name}): ${phoneUrl}\n`);
  }
}

function isPortOpen(host, port) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(800);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => {
      socket.destroy();
      resolve(false);
    });
    socket.connect(port, host);
  });
}

async function waitForServer(port = 5000, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isPortOpen('127.0.0.1', port)) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

async function main() {
  const ready = await waitForServer(5000, 20000);
  if (!ready) {
    console.warn('[CLIENT] Backend port 5000 did not respond within 20s; starting Vite anyway.');
  }

  const viteBin = path.join(rootDir, 'client', 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(process.execPath, [viteBin], {
    cwd: path.join(rootDir, 'client'),
    stdio: ['inherit', 'pipe', 'pipe'],
  });

  let qrPrinted = false;
  let detectedPort = 5173;
  const maybePrintQr = (chunk) => {
    const text = chunk.toString();
    process.stdout.write(text);
    // Strip ANSI escape codes when matching Vite's Local URL port
    const clean = text.replace(/\x1B\[[0-9;]*m/g, '');
    const m = clean.match(/Local:\s+https?:\/\/[^:\s]+:(\d+)\//i);
    if (m) {
      detectedPort = Number(m[1]) || 5173;
      if (!qrPrinted) {
        qrPrinted = true;
        setTimeout(() => {
          void printPhoneQrBanner(detectedPort);
        }, 300);
      }
    }
  };

  child.stdout?.on('data', maybePrintQr);
  child.stderr?.on('data', (chunk) => process.stderr.write(chunk));

  setTimeout(() => {
    if (!qrPrinted) {
      qrPrinted = true;
      void printPhoneQrBanner(detectedPort);
    }
  }, 4000);

  process.on('SIGINT', () => child.kill('SIGINT'));
  process.on('SIGTERM', () => child.kill('SIGTERM'));
  child.on('exit', (code) => process.exit(code ?? 0));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
