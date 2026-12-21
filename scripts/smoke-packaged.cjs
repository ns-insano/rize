const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { version } = require('../package.json');

async function main() {
  const base = 'http://127.0.0.1:4789';
  const saveDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rize-smoke-'));
  const payload = Buffer.from('Rize Windows runner smoke test\n');
  const source = http.createServer((_req, res) => res.end(payload));
  await new Promise(resolve => source.listen(0, '127.0.0.1', resolve));
  const app = spawn(path.resolve('release/win-unpacked/Rize.exe'), [], { windowsHide: true });
  let launchError;
  app.on('error', error => { launchError = error; });

  try {
    let pong;
    for (let attempt = 0; attempt < 30 && !pong; attempt++) {
      if (launchError) throw launchError;
      try {
        const response = await fetch(base + '/api/ping', { signal: AbortSignal.timeout(1000) });
        if (response.ok) pong = await response.json();
      } catch {
        await delay(500);
      }
    }
    assert.equal(pong?.name, 'Rize');
    assert.equal(pong.version, version);
    assert.equal((await fetch(base)).status, 200);

    const queue = await fetch(base + '/api/downloads/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: `http://127.0.0.1:${source.address().port}/sample.txt`,
        saveDir,
        fileName: 'sample.txt',
      }),
    });
    assert.equal(queue.status, 200);
    const { id } = await queue.json();
    let result;
    for (let attempt = 0; attempt < 50; attempt++) {
      const items = await fetch(base + '/api/downloads').then(response => response.json());
      result = items.find(item => item.id === id);
      if (result?.status === 'completed' || result?.status === 'error') break;
      await delay(100);
    }
    assert.equal(result?.status, 'completed', result?.error);
    assert.deepEqual(await fs.readFile(result.savePath), payload);
    console.log('Packaged Electron app, local UI, and direct download passed.');
  } finally {
    app.kill();
    source.closeAllConnections();
    source.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
