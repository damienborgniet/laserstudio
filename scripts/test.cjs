// Vitest tourne dans le runtime Node d'Electron : node:sqlite (utilisé par la base) n'existe pas dans Node 20.
const { spawnSync } = require('node:child_process')
const electron = require('electron')
const r = spawnSync(electron, [require('node:path').join(__dirname, '..', 'node_modules', 'vitest', 'vitest.mjs'), 'run', ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
process.exit(r.status ?? 1)
