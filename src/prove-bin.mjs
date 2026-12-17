#!/usr/bin/env node
// `prove <id>` is `proofbook prove <id>`.
process.argv.splice(2, 0, 'prove');
await import('./cli.mjs');
