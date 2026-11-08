// Starts the API server and the web dev server together. Ctrl-C stops both.
import { spawn } from 'node:child_process';
const run = (args) => spawn('npm', args, { stdio: 'inherit', env: process.env });
const procs = [run(['run', 'dev', '-w', 'server']), run(['run', 'dev', '-w', 'web'])];
const stop = () => { for (const p of procs) p.kill('SIGTERM'); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
