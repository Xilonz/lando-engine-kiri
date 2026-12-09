# Lando Engine Kiri

[![Lando API 3](https://img.shields.io/badge/lando-v3.x-blue.svg)](https://lando.dev)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
<!-- BENCHMARK_BADGES:START -->
[![Cold Start](https://img.shields.io/badge/Cold%20Start-5.6%25%20slower-orange?style=flat-square)](#performance-benchmarks)
[![Warm Restart](https://img.shields.io/badge/Warm%20Restart-12.4%25%20slower-orange?style=flat-square)](#performance-benchmarks)
[![CLI Overhead](https://img.shields.io/badge/CLI%20Exec-10.4%25%20faster-brightgreen?style=flat-square)](#performance-benchmarks)
<!-- BENCHMARK_BADGES:END -->

> **Make Lando run blazingly fast on the Kiri Engine.**

Seamless container engine integration for running [Lando](https://lando.dev) on top of [Kiri](https://runkiri.com) — the ultra-lightweight, Rust-based container runtime alternative to Docker Desktop.

---

## Installation

### Via Lando CLI (Recommended)

Install directly from npm via Lando's plugin manager:

```bash
lando plugin-add @xilonz/lando-engine-kiri
```

### Manual / Git Installation

Clone the repository directly into your Lando plugins directory:

```bash
mkdir -p ~/.lando/plugins
git clone https://github.com/Xilonz/lando-engine-kiri.git ~/.lando/plugins/lando-engine-kiri
```

Or if you have the repo cloned locally in a projects directory, create a symlink:

```bash
ln -s ~/projects/lando-engine-kiri ~/.lando/plugins/lando-engine-kiri
```

Clear the Lando cache to activate:

```bash
lando --clear
```

### Verification

Verify that Lando recognizes the engine plugin:

```bash
lando kiri-doctor
```

---

## Prerequisites

1. **Lando v3.x** installed.
2. **Kiri** installed and running:
   ```bash
   curl -fsSL https://runkiri.com/install.sh | bash
   ```
3. **Configure Kiri Reverse Proxy Ports**:  
   By default, Kiri may bind its internal proxy to ports `80` and `443`. Because Lando's Traefik proxy also binds `80` and `443`, set Kiri's proxy to alternative ports (e.g. `8080` HTTP / `8443` HTTPS) or disable it in Kiri's settings so Lando has full ownership of ports `80` and `443`.

---

## Why Kiri + Lando?

[Kiri](https://runkiri.com) is built in Rust to provide a lightning-fast, resource-efficient container engine with a native Docker-compatible API:

1. **Blazingly Fast**: Boots in milliseconds without the sluggish startup and overhead of Docker Desktop.
2. **Minimal Footprint**: Low CPU and RAM usage, giving your machine its resources back for IDEs and compiling.
3. **No Commercial Licensing Friction**: Avoids enterprise licensing restrictions and subscription overhead associated with Docker Desktop.
4. **Native WSL2 / Linux Experience**: Runs directly and cleanly inside Linux/WSL2 without heavy background helper daemons.

This plugin ensures Lando recognizes Kiri as a first-class container engine, skips Docker Desktop installer checks, guards against common networking pitfalls, and provides dedicated diagnostics.

---

## Key Features

- **Docker Desktop Bypass**: Automatically disables Lando's default installer prompts (`setup: buildEngine: false`) and connects directly to the Kiri Docker socket (`/var/run/docker.sock`).
- **Engine Registration & Lifecycle**: Registers Kiri as the active backend and routes error states to `kiri daemon` / `kiri status` rather than prompting you to launch Docker Desktop.
- **Port Conflict Detector**: Verifies during pre-start that Kiri's internal reverse proxy isn't conflicting with Lando Traefik on port 80/443.
- **Firewall & Port-Scan Guard**: Sets safe request timeouts (5s) for Lando's internal URL scanner, preventing 4+ minute freezes when endpoint firewalls (Windows Filtering Platform / Bitdefender) silently drop SYN packets on closed ports.
- **Built-in Diagnostic Doctor**: Provides `lando kiri-doctor` to immediately audit your Kiri socket, proxy ports, CLI, and WSL2 configuration.

---

## Health Check & Diagnostics

Run the built-in doctor command to verify your Kiri + Lando environment:

```bash
lando kiri-doctor
```

Example output:
```text
=== Lando Kiri Engine Doctor ===

[OK] Kiri CLI found: /usr/local/bin/kiri
[OK] Docker socket exists at /var/run/docker.sock
[OK] Container Engine responding: linux 27.5.1
[OK] Port 80 is available for Lando proxy
[OK] WSL2 firewall=false configured in .wslconfig

=== Doctor check complete ===
```

---

<!-- BENCHMARK_TABLE:START -->
## Performance Benchmarks

> Automated benchmark executed on GitHub Actions runner (`ubuntu-latest`, 2 vCPU, 7GB RAM).  
> Stack: Lightweight Alpine L337 container (`php:8.2-cli-alpine`, ~28 MB, built-in server).  
> All benchmarks run a minimum of 10 iterations to eliminate noise and scheduler variance.
>
> The values below are from the previous separate-runner benchmark. The next workflow run will replace them with same-runner Lando measurements reported as median / p95.

| Metric | Docker Engine | Kiri Engine | Difference |
| :--- | :--- | :--- | :--- |
| **Cold Start (10x avg `lando start` from scratch)** | 3.5s | 3.7s | **5.6% slower** |
| **Warm Restart (10x avg `lando restart`)** | 2.3s | 2.6s | **12.4% slower** |
| **CLI Exec Overhead (100x `lando php`)** | 45.2s (452ms/call) | 40.5s (405ms/call) | **10.4% faster** ⚡ |
| **Bind Mount I/O (10x avg reading 1000 files)** | 12ms | 13ms | **8.3% slower** |
| **HTTP Latency (250 GET requests)** | 0.23s (0.9ms/req) | 0.20s (0.8ms/req) | **16.3% faster** ⚡ |
| **Teardown (10x avg `lando destroy`)** | 1.5s | 1.2s | **19.1% faster** ⚡ |

*Last benchmark run: 2026-12-09 (Kiri v0.3.2)*

> [!NOTE]
> **Linux CI vs. Desktop Environments (macOS & Windows):**  
> These automated benchmarks run on GitHub Actions (`ubuntu-latest`) where Docker Engine runs natively directly on the Linux kernel without any virtualization VM layer.  
> 
> The dramatic performance gains highlighted on [runkiri.com/benchmarks/](https://runkiri.com/benchmarks/) (such as 3–10× faster build/exec times and massive CPU/RAM savings) are observed when comparing Kiri against **Docker Desktop on macOS and Windows**. In desktop environments, Docker Desktop runs inside a heavy virtual machine with significant VirtioFS/gRPC-FUSE filesystem translation and socket virtualization overhead. Because GitHub-hosted runners cannot run interactive Docker Desktop GUI applications headlessly in CI, we cannot automate those desktop benchmarks here.

### How to Benchmark on Your Own Machine

Want to measure the real-world difference on your own setup (especially on macOS or Windows)? Run these quick tests:

1. **CLI Exec Overhead (20 iterations):**
   ```bash
   # Compare how fast Lando processes and runs CLI commands:
   time for i in {1..20}; do lando php -r "echo 'ok';"; done
   ```

2. **Warm Restart Time:**
   ```bash
   time lando restart -y
   ```

3. **Bind Mount Filesystem I/O (File reading speed):**
   ```bash
   # Measure how fast PHP reads files mounted from your host filesystem:
   lando php -r '
     $start = microtime(true);
     $files = glob("vendor/**/*.php"); // or any project directory with many files
     $bytes = 0;
     foreach ($files as $f) { $bytes += strlen(file_get_contents($f)); }
     echo "Read " . count($files) . " files in " . round((microtime(true) - $start) * 1000) . " ms\n";
   '
   ```

4. **Kiri Built-in Engine Benchmark:**
   ```bash
   kiri bench
   ```
<!-- BENCHMARK_TABLE:END -->

## License

[MIT](LICENSE) © Arjan Steenbergen
