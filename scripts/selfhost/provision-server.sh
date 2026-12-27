#!/usr/bin/env bash
# Provision a fresh Oracle Cloud (Always Free) Ubuntu 24.04 ARM box for Dokan.
#
# Run ON THE SERVER as root:
#   scp -i ~/.ssh/oracle_dokan_ed25519 scripts/selfhost/provision-server.sh ubuntu@<ip>:/tmp/
#   ssh -i ~/.ssh/oracle_dokan_ed25519 ubuntu@<ip> 'sudo bash /tmp/provision-server.sh'
#
# Idempotent: re-running is safe. Everything prints its own result; read the output, not the
# exit code (some steps are best-effort by design).
set -uo pipefail

EMAIL="${COOLIFY_EMAIL:-ammaralmahfood17@gmail.com}"
PASSWORD="${COOLIFY_PASSWORD:?set COOLIFY_PASSWORD (Coolify root account)}"
LOG=/var/log/dokan-provision.log
exec > >(tee -a "$LOG") 2>&1

echo "== provision start $(date -u +%FT%TZ) on $(hostname) $(uname -m)"

# ---------------------------------------------------------------- base packages
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y --no-install-recommends ca-certificates curl git jq unzip iptables-persistent
echo "apt done"

# ---------------------------------------------------------------- 4 GB swap
# `npm ci` + a Next build spike well above what fits in RAM alongside Docker.
if ! swapon --show | grep -q swapfile; then
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo "swap 4G enabled"
else
  echo "swap already enabled"
fi

# ---------------------------------------------------------------- firewall
# Oracle's images ship their own iptables policy (only 22 is open) AND the VCN Security List
# blocks 80/443 until you add ingress rules in the console. Both must be open.
for port in 80 443; do
  iptables -C INPUT -p tcp --dport "$port" -j ACCEPT 2>/dev/null || {
    iptables -I INPUT 5 -p tcp --dport "$port" -j ACCEPT
    echo "iptables: allowed tcp/$port"
  }
done
netfilter-persistent save >/dev/null 2>&1 && echo "iptables persisted"
iptables -S INPUT | head -12

# ---------------------------------------------------------------- Coolify
if [ -f /data/coolify/source/.env ]; then
  echo "Coolify already installed"
else
  env ROOT_USERNAME=ammar ROOT_USER_EMAIL="$EMAIL" ROOT_USER_PASSWORD="$PASSWORD" \
    bash -c 'curl -fsSL https://cdn.coollabs.io/coolify/install.sh | bash'
  echo "Coolify install exit=$?"
fi

echo "== versions"
docker --version 2>/dev/null; docker compose version 2>/dev/null | head -1
free -h | head -2
echo "== provision done $(date -u +%FT%TZ)"
echo "panel: http://$(curl -s -m 5 ifconfig.me):8000"
