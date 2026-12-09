'use strict';

const fs = require('fs');
const path = require('path');

const resultsDir = path.resolve(process.cwd(), 'results');
const dockerPath = path.join(resultsDir, 'docker.json');
const kiriPath = path.join(resultsDir, 'kiri.json');
const readmePath = path.resolve(process.cwd(), 'README.md');

if (!fs.existsSync(dockerPath) || !fs.existsSync(kiriPath)) {
  console.error('Error: docker.json or kiri.json missing in', resultsDir);
  process.exit(1);
}

const docker = JSON.parse(fs.readFileSync(dockerPath, 'utf8'));
const kiri = JSON.parse(fs.readFileSync(kiriPath, 'utf8'));
const samples = docker.samples;

if (!Number.isInteger(samples) || samples < 1 || samples !== kiri.samples) {
  throw new Error('Docker and Kiri results must have the same positive sample count');
}

const metrics = [
  { key: 'cold_start_ms', label: 'Cold app start (`lando start`)', badge: 'Cold Start' },
  { key: 'warm_restart_ms', label: 'Warm app restart (`lando restart`)', badge: 'Warm Restart' },
  {
    key: 'cli_exec_ms',
    label: `CLI exec (\`lando php\`, batches of ${docker.cli_batch_size})`,
    divisor: docker.cli_batch_size,
    badge: 'CLI Exec',
  },
  { key: 'io_read_ms', label: 'Bind-mount I/O (1,000 PHP files, 10 passes)' },
  { key: 'http_ms', label: 'HTTP (250 sequential GET requests)' },
  { key: 'destroy_ms', label: 'App teardown (`lando destroy`)' },
];

function getSummary(result, key) {
  const summary = result[key];
  if (!summary || !Number.isFinite(summary.median) || !Number.isFinite(summary.p95)) {
    throw new Error(`Missing or invalid ${key} summary`);
  }
  return summary;
}

function formatMs(value) {
  return `${Number(value.toFixed(1)).toLocaleString('en-US')} ms`;
}

function compare(dockerValue, kiriValue) {
  const faster = kiriValue <= dockerValue;
  const pct = Math.abs(((dockerValue - kiriValue) / dockerValue) * 100).toFixed(1);
  return {
    faster,
    pct,
    color: faster ? 'brightgreen' : 'orange',
    text: faster ? `**${pct}% faster** ⚡` : `**${pct}% slower**`,
  };
}

const dateStr = new Date().toISOString().split('T')[0];
const kiriVer = kiri.kiri_version ? `v${kiri.kiri_version}` : 'latest';
const tableRows = [];
const badges = [];

for (const metric of metrics) {
  const dockerSummary = getSummary(docker, metric.key);
  const kiriSummary = getSummary(kiri, metric.key);
  const divisor = metric.divisor || 1;
  const comp = compare(dockerSummary.median, kiriSummary.median);
  const dockerMedian = dockerSummary.median / divisor;
  const kiriMedian = kiriSummary.median / divisor;
  const dockerP95 = dockerSummary.p95 / divisor;
  const kiriP95 = kiriSummary.p95 / divisor;

  tableRows.push(
    `| **${metric.label}** | ${formatMs(dockerMedian)} / ${formatMs(dockerP95)} | ${formatMs(kiriMedian)} / ${formatMs(kiriP95)} | ${comp.text} |`
  );
  if (metric.badge) {
    badges.push(
      `[![${metric.badge}](https://img.shields.io/badge/${encodeURIComponent(metric.badge)}-${comp.pct}%25%20${comp.faster ? 'faster' : 'slower'}-${comp.color}?style=flat-square)](#performance-benchmarks)`
    );
  }
}

const badgesMarkdown = `<!-- BENCHMARK_BADGES:START -->
${badges.join('\n')}
<!-- BENCHMARK_BADGES:END -->`;

const tableMarkdown = `<!-- BENCHMARK_TABLE:START -->
## Performance Benchmarks

> Both engines are benchmarked sequentially on the same GitHub Actions runner with the same Lando app. The PHP image is pulled before timing. Engine order alternates between workflow runs.
> Each workload has ${samples} samples. Values are median / nearest-rank p95; with ${samples} samples, p95 is the maximum sample.

| Metric | Docker Engine (median / p95) | Kiri Engine (median / p95) | Difference (by median) |
| :--- | ---: | ---: | :--- |
${tableRows.join('\n')}

*Last benchmark run: ${dateStr} (Kiri ${kiriVer})*

> [!NOTE]
> These measurements include Lando CLI and orchestration overhead. They are not direct Engine API timings and are not comparable to engine-only benchmark results. GitHub-hosted Linux runners also do not represent Docker Desktop performance on macOS or Windows.

### How to Benchmark on Your Own Machine

Want to measure the real-world difference on your own setup? Run these quick tests:

1. **CLI Exec Overhead:**
   \`\`\`bash
   time for i in {1..20}; do lando php -r "echo 'ok';"; done
   \`\`\`

2. **Warm Restart Time:**
   \`\`\`bash
   time lando restart -y
   \`\`\`

3. **Bind Mount Filesystem I/O:**
   \`\`\`bash
   lando php -r '
     $start = microtime(true);
     $files = glob("vendor/**/*.php");
     $bytes = 0;
     foreach ($files as $f) { $bytes += strlen(file_get_contents($f)); }
     echo "Read " . count($files) . " files in " . round((microtime(true) - $start) * 1000) . " ms\\n";
   '
   \`\`\`

4. **Kiri Built-in Engine Benchmark:**
   \`\`\`bash
   kiri bench
   \`\`\`
<!-- BENCHMARK_TABLE:END -->`;

console.log('--- Benchmark Results ---');
console.log(tableRows.join('\n'));
console.log('-------------------------');

if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n${tableMarkdown}\n`);
}

if (fs.existsSync(readmePath)) {
  let readme = fs.readFileSync(readmePath, 'utf8');

  const badgeRegex = /<!-- BENCHMARK_BADGES:START -->[\s\S]*?<!-- BENCHMARK_BADGES:END -->/;
  if (badgeRegex.test(readme)) {
    readme = readme.replace(badgeRegex, badgesMarkdown);
  } else {
    readme = readme.replace(
      /(\[!\[License: MIT\]\(.*?\)\]\(.*?\)\n)/,
      `$1${badgesMarkdown}\n`
    );
  }

  const tableRegex = /<!-- BENCHMARK_TABLE:START -->[\s\S]*?<!-- BENCHMARK_TABLE:END -->/;
  if (tableRegex.test(readme)) {
    readme = readme.replace(tableRegex, tableMarkdown);
  } else if (readme.includes('## License')) {
    readme = readme.replace('## License', `${tableMarkdown}\n\n---\n\n## License`);
  } else {
    readme += `\n\n---\n\n${tableMarkdown}\n`;
  }

  fs.writeFileSync(readmePath, readme, 'utf8');
  console.log('Successfully updated README.md with benchmark results and badges!');
}
