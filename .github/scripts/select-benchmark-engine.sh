#!/usr/bin/env bash
set -euo pipefail

engine=${1:?usage: select-benchmark-engine.sh docker|kiri}

case "$engine" in
  docker)
    sudo systemctl stop kiri || true
    sudo systemctl stop docker docker.socket || true
    sudo rm -f /var/run/docker.sock /run/docker.sock
    sudo systemctl start containerd docker.socket docker
    for _ in {1..30}; do
      if [ -S /var/run/docker.sock ]; then
        sudo chmod 666 /var/run/docker.sock
        if docker info >/dev/null 2>&1; then
          exit 0
        fi
      fi
      sleep 1
    done
    echo "Docker Engine did not become ready" >&2
    exit 1
    ;;
  kiri)
    sudo systemctl stop docker docker.socket containerd || true
    sudo sysctl -w net.ipv4.ip_forward=1
    sudo iptables -P FORWARD ACCEPT
    sudo systemctl stop kiri || true
    sudo rm -f /run/kiri/docker.sock
    sudo systemctl start kiri
    for _ in {1..30}; do
      if [ -S /run/kiri/docker.sock ]; then
        sudo rm -f /var/run/docker.sock /run/docker.sock
        sudo ln -s /run/kiri/docker.sock /var/run/docker.sock
        sudo chmod 666 /run/kiri/docker.sock
        if docker info >/dev/null 2>&1; then
          exit 0
        fi
      fi
      sleep 1
    done
    echo "Kiri Engine did not become ready" >&2
    exit 1
    ;;
  *)
    echo "Unknown engine: $engine" >&2
    exit 2
    ;;
esac
