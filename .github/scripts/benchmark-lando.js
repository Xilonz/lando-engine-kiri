'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { performance } = require('perf_hooks');

const [engine, appDir, outPath] = process.argv.slice(2);
const samples = 10;
const cliBatchSize = 10;
const httpBench = path.join(__dirname, 'bench-http.js');

if (!['docker', 'kiri'].includes(engine) || !appDir || !outPath) {
  console.error('Usage: node benchmark-lando.js docker|kiri APP_DIR OUTPUT.json');
  process.exit(2);
}

function run(command, args, options = {}) {
  try {
    return execFileSync(command, args, {
      cwd: options.cwd || appDir,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch (error) {
    const output = [error.stdout, error.stderr].filter(Boolean).join('\n').trim();
    throw new Error(`${command} ${args.join(' ')} failed${error.status === null ? '' : ` (exit ${error.status})`}${output ? `:\n${output.slice(-4000)}` : ''}`);
  }
}

function lando(...args) {
  return run('lando', args);
}

function timedLando(...args) {
  const start = performance.now();
  lando(...args);
  return performance.now() - start;
}

function summarize(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
  const p95 = sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)];
  return {
    median: Number(median.toFixed(2)),
    p95: Number(p95.toFixed(2)),
    samples: sorted.map(value => Number(value.toFixed(2))),
  };
}

function withApp(runTests) {
  lando('start', '-y');
  try {
    return runTests();
  } finally {
    lando('destroy', '-y');
  }
}

function readLastNumber(output, label) {
  const lines = output.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const value = Number(lines[lines.length - 1]);
  if (!Number.isFinite(value)) {
    throw new Error(`Could not parse ${label} measurement from: ${output}`);
  }
  return value;
}

function appUrl() {
  const info = JSON.parse(lando('info', '--format', 'json'));
  const entries = Array.isArray(info) ? info : [info];
  const urls = entries.flatMap(entry => Array.isArray(entry.urls) ? entry.urls : []);
  const url = urls.find(candidate => candidate.startsWith('http://localhost:'));
  if (!url) {
    throw new Error(`No localhost URL found in lando info output: ${JSON.stringify(info)}`);
  }
  return url;
}

run('docker', ['pull', 'php:8.2-cli-alpine']);

lando('start', '-y');
lando('destroy', '-y');

const coldStart = [];
for (let i = 0; i < samples; i++) {
  coldStart.push(timedLando('start', '-y'));
  lando('destroy', '-y');
}

const warmRestart = withApp(() => {
  const timings = [];
  for (let i = 0; i < samples; i++) {
    timings.push(timedLando('restart', '-y'));
  }
  return timings;
});

const cliExec = withApp(() => {
  const timings = [];
  for (let i = 0; i < samples; i++) {
    const start = performance.now();
    for (let j = 0; j < cliBatchSize; j++) {
      lando('php', '-r', "echo 'ok';");
    }
    timings.push(performance.now() - start);
  }
  return timings;
});

const ioRead = withApp(() => {
  const php = [
    '$totalTime = 0;',
    'for ($p = 0; $p < 10; $p++) {',
    '  $t = microtime(true);',
    '  $files = glob("fixtures/*.php");',
    '  $sum = 0;',
    '  foreach ($files as $f) { $sum += strlen(file_get_contents($f)); }',
    '  $totalTime += microtime(true) - $t;',
    '}',
    'echo round(($totalTime / 10) * 1000, 2);',
  ].join(' ');
  const timings = [];
  for (let i = 0; i < samples; i++) {
    timings.push(readLastNumber(lando('php', '-r', php), 'bind-mount I/O'));
  }
  return timings;
});

const http = withApp(() => {
  const url = appUrl();
  const timings = [];
  for (let i = 0; i < samples; i++) {
    timings.push(readLastNumber(run('node', [httpBench, url, '250', '10']), 'HTTP'));
  }
  return timings;
});

const teardown = [];
for (let i = 0; i < samples; i++) {
  lando('start', '-y');
  teardown.push(timedLando('destroy', '-y'));
}

const results = {
  engine,
  kiri_version: engine === 'kiri' ? (process.env.KIRI_VERSION || 'latest') : undefined,
  samples,
  cli_batch_size: cliBatchSize,
  cold_start_ms: summarize(coldStart),
  warm_restart_ms: summarize(warmRestart),
  cli_exec_ms: summarize(cliExec),
  io_read_ms: summarize(ioRead),
  http_ms: summarize(http),
  destroy_ms: summarize(teardown),
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(results, null, 2)}\n`);
console.log(JSON.stringify(results, null, 2));
