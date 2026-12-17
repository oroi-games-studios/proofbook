// The C# helper, in a real extension held to the conformance test. Needs the .NET SDK; without it this is skipped.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { conformance } from '../src/core/conformance.mjs';
import { connect } from '../src/core/connect.mjs';

const project = fileURLToPath(new URL('./csharp', import.meta.url));
const dotnet = spawnSync('dotnet', ['--version'], { encoding: 'utf8' });

test('an extension in C#, over a socket, conforms', { skip: dotnet.status === 0 ? false : 'no .NET SDK here' }, async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'proofbook-csharp-'));
  const built = spawnSync('dotnet', ['build', project, '-o', path.join(out, 'bin'), `-p:BaseIntermediateOutputPath=${out}/obj/`, '--nologo', '-v', 'q'], { encoding: 'utf8' });
  assert.equal(built.status, 0, built.stdout + built.stderr);
  const x = await connect({ command: ['dotnet', path.join(out, 'bin', 'Counter.dll')], transport: 'socket' }, { root: out, product: 'counter' });
  try {
    const known = [
      { subject: 'level:three', outcome: 'win', driver: 'solver', result: 'pass' },
      { subject: 'level:three', outcome: 'impossible', driver: 'solver', result: 'fail', because: 'there is a way' },
    ];
    const results = await conformance({ config: { root: out }, extensions: [x], known });
    assert.deepEqual(results.filter((r) => !r.pass && !r.skipped), []);
  } finally {
    await x.close();
    fs.rmSync(out, { recursive: true, force: true });
  }
});
