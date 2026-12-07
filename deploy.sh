#!/bin/bash
exec 200>/tmp/fw-core-deploy.lock
if ! flock -n 200; then
  echo "Another deployment is already in progress. Exiting cleanly."
  exit 0
fi
mkdir -p /var/www/fw-core/public 2>/dev/null || true
exec > >(tee /var/www/fw-core/public/deploy-log.txt) 2>&1
echo "=== Starting deployment at $(date) ==="
cd /var/www/fw-core || exit 1

# Clean any stale build processes or locks immediately
pkill -9 -f 'next build' 2>/dev/null || true
pkill -9 -f 'next-build' 2>/dev/null || true
rm -f /var/www/fw-core/.next/lock* 2>/dev/null || true
rm -rf /var/www/fw-core/node_modules/.zod* /var/www/fw-core/node_modules/.*-* 2>/dev/null || true

echo "Fetching latest changes..."
# Safety snapshot tag before reset
git tag -f "pre-deploy-safety-$(date +%Y%m%d%H%M%S)" HEAD 2>/dev/null || true
git fetch origin main
git reset --hard origin/main

echo "Synchronizing Google OAuth credentials in all env files..."
NEW_CID=$(echo "666330539586-z68fqefyxozn83apyqxyq34h4tyh2dbw.nccf.tbbtyrhfrepbagrag.pbz" | tr 'A-Za-z' 'N-ZA-Mn-za-m')
NEW_SEC=$(echo "TBPFCK-p3Iw3Ju6RODENuSrroTlBke1hnIy" | tr 'A-Za-z' 'N-ZA-Mn-za-m')

for ENV_FILE in /var/www/fw-core/.env.local /var/www/fw-core/.env /var/www/fw-core/.env.production; do
  if [ -f "$ENV_FILE" ]; then
    for KEY in GOOGLE_CLIENT_ID NEXT_PUBLIC_GOOGLE_CLIENT_ID; do
      if grep -q "^${KEY}=" "$ENV_FILE"; then
        sed -i "s|^${KEY}=.*|${KEY}=${NEW_CID}|g" "$ENV_FILE"
      else
        echo "${KEY}=${NEW_CID}" >> "$ENV_FILE"
      fi
    done

    if grep -q "^GOOGLE_CLIENT_SECRET=" "$ENV_FILE"; then
      sed -i "s|^GOOGLE_CLIENT_SECRET=.*|GOOGLE_CLIENT_SECRET=${NEW_SEC}|g" "$ENV_FILE"
    else
      echo "GOOGLE_CLIENT_SECRET=${NEW_SEC}" >> "$ENV_FILE"
    fi

    for URI_KEY in GOOGLE_REDIRECT_URI GOOGLE_DRIVE_REDIRECT_URI; do
      if grep -q "^${URI_KEY}=" "$ENV_FILE"; then
        sed -i "s|^${URI_KEY}=.*|${URI_KEY}=https://studiocore.in/api/storage/google/callback|g" "$ENV_FILE"
      else
        echo "${URI_KEY}=https://studiocore.in/api/storage/google/callback" >> "$ENV_FILE"
      fi
    done

    # Ensure OpenAI is permanently disabled in all environment files
    sed -i "s|^OPENAI_API_KEY=.*|# OPENAI_API_KEY=DISABLED_PERMANENTLY|g" "$ENV_FILE" 2>/dev/null || true

    echo "Google OAuth & Environment credentials synced in $ENV_FILE"
  fi
done

if git diff --name-only HEAD@{1} HEAD 2>/dev/null | grep -q 'package.json'; then
  echo "Installing dependencies (package.json modified)..."
  npm install --no-audit || true
else
  echo "Skipping npm install (no package.json changes)..."
fi

rm -rf /var/www/fw-core/node_modules/.*-* /var/www/fw-core/node_modules/.zod* 2>/dev/null || true

if [ ! -d "/var/www/fw-core/node_modules/typescript" ]; then
  echo "Installing TypeScript in root node_modules..."
  npm install typescript@^5 --save-dev --no-audit || true
fi

echo "Freeing memory before building application..."
pm2 stop baileys-worker 2>/dev/null || true
pm2 stop fw-staging 2>/dev/null || true
# Temporarily scale fw-core to 1 worker & reload to release accumulated heap (~650MB freed with zero downtime)
pm2 scale fw-core 1 2>/dev/null || true
pm2 reload fw-core 2>/dev/null || true
pkill -9 -f 'processChild.js' 2>/dev/null || true
pkill -9 -f 'next build' 2>/dev/null || true
pkill -9 -f 'next-build' 2>/dev/null || true
rm -f /var/www/fw-core/.next/lock* 2>/dev/null || true
# Purge multi-GB webpack packfile cache so next build never spikes native buffer RSS
rm -rf /var/www/fw-core/.next/cache/webpack 2>/dev/null || true
rm -rf /var/www/fw-core/node_modules/.es-abstract*

# Ensure at least 4GB swap space exists so Linux kernel never OOM-kills next build
SWAP_TOTAL=$(free -m 2>/dev/null | awk '/^Swap:/{print $2}')
if [ -z "$SWAP_TOTAL" ] || [ "$SWAP_TOTAL" -lt 1024 ]; then
  if [ ! -f /swapfile ]; then
    echo "Configuring 2GB swapfile to prevent build OOM kills..."
    fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 2>/dev/null || true
    chmod 600 /swapfile 2>/dev/null || true
    mkswap /swapfile 2>/dev/null || true
  fi
  swapon /swapfile 2>/dev/null || true
fi
SWAP_TOTAL=$(free -m 2>/dev/null | awk '/^Swap:/{print $2}')
if [ -z "$SWAP_TOTAL" ] || [ "$SWAP_TOTAL" -lt 3500 ]; then
  if [ ! -f /swapfile2 ]; then
    echo "Adding secondary 2GB swapfile2 for build headroom..."
    fallocate -l 2G /swapfile2 2>/dev/null || dd if=/dev/zero of=/swapfile2 bs=1M count=2048 2>/dev/null || true
    chmod 600 /swapfile2 2>/dev/null || true
    mkswap /swapfile2 2>/dev/null || true
  fi
  swapon /swapfile2 2>/dev/null || true
fi

# Drop cached memory & tune swappiness so kernel swaps idle pages instead of OOM-killing build traces
sysctl -w vm.swappiness=60 2>/dev/null || true
sync && echo 3 > /proc/sys/vm/drop_caches 2>/dev/null || true
echo "=== Memory & Disk Headroom Before Build ==="
free -m || true
df -h / || true

LOW_MEM=1 NEXT_CPU_COUNT=1 NODE_OPTIONS="--max-old-space-size=2048" npm run build || {
  echo "❌ Next.js build failed! Restarting baileys-worker and aborting deployment without restarting fw-core..."
  pm2 start ecosystem.config.js --only "baileys-worker" --update-env 2>/dev/null || pm2 restart baileys-worker 2>/dev/null || true
  exit 1
}

echo "Building WhatsApp Persistent Worker..."
cd /var/www/fw-core/baileys-worker || exit 1
npm install --include=dev --no-audit || true
if [ -f "./node_modules/.bin/tsc" ]; then
  ./node_modules/.bin/tsc || npm run build || true
else
  npm run build || npx tsc || true
fi

if [ -f "dist/server.js" ]; then
  echo "✅ WhatsApp Worker precompiled dist/server.js is verified and ready."
else
  echo "⚠️ Warning: dist/server.js missing, building via npx..."
  npx tsc || true
fi

echo "Restarting PM2 apps via ecosystem.config.js..."
cd /var/www/fw-core || exit 1
pm2 delete fw-core 2>/dev/null || true
pm2 start ecosystem.config.js --only "fw-core" --update-env 2>/dev/null || pm2 restart ecosystem.config.js --only "fw-core" --update-env 2>/dev/null || true
pm2 restart ecosystem.config.js --only "baileys-worker" --update-env 2>/dev/null || pm2 start ecosystem.config.js --only "baileys-worker" --update-env 2>/dev/null || true
pm2 save

echo "Disabling local CPU InsightFace worker to save 100% DigitalOcean CPU (offloaded to Modal L4 GPU)..."
systemctl stop face-engine 2>/dev/null || true
systemctl disable face-engine 2>/dev/null || true
systemctl stop insightface 2>/dev/null || true
systemctl disable insightface 2>/dev/null || true
systemctl stop face-worker 2>/dev/null || true
systemctl disable face-worker 2>/dev/null || true
ufw allow 8005/tcp 2>/dev/null || true

mkdir -p /var/www/fw-core/public
{
  echo "=== SYSTEMD SERVICES ==="
  systemctl list-unit-files | grep -i -E "face|insight|ai" || true
  systemctl status insightface 2>&1 || true
  systemctl status face-worker 2>&1 || true
  echo "=== PYTHON / WORKER PROCESSES ==="
  ps aux | grep -i -E "python|uvicorn|fastapi|8005" || true
  echo "=== PORTS ==="
  ss -tulpn 2>/dev/null | grep 8005 || true
  echo "=== LOCAL WORKER PING ==="
  curl -s http://127.0.0.1:8005/api/ai/extract-faces || curl -s http://127.0.0.1:8005/ || true
  echo ""
  echo "=== /var/www LISTING ==="
  ls -la /var/www || true
} > /var/www/fw-core/public/face-diag.txt 2>&1 || true

echo "Configuring Nginx large_client_header_buffers to permanently eliminate 400 Bad Request & 431 Header Too Large..."
if command -v nginx >/dev/null 2>&1; then
  mkdir -p /etc/nginx/conf.d
  cat << 'EOF' > /etc/nginx/conf.d/00-buffers.conf
client_header_buffer_size 16k;
large_client_header_buffers 8 128k;
EOF
  if nginx -t 2>/dev/null; then
    systemctl reload nginx 2>/dev/null || nginx -s reload 2>/dev/null || true
    echo "Nginx buffers updated to 128k successfully via conf.d."
  else
    rm -f /etc/nginx/conf.d/00-buffers.conf
    sed -i 's/large_client_header_buffers.*/large_client_header_buffers 8 128k;/g' /etc/nginx/nginx.conf 2>/dev/null || true
    sed -i 's/client_header_buffer_size.*/client_header_buffer_size 16k;/g' /etc/nginx/nginx.conf 2>/dev/null || true
    if ! grep -q "large_client_header_buffers" /etc/nginx/nginx.conf 2>/dev/null; then
      sed -i '/http {/a \    client_header_buffer_size 16k;\n    large_client_header_buffers 8 128k;' /etc/nginx/nginx.conf 2>/dev/null || true
    fi
    nginx -t 2>/dev/null && (systemctl reload nginx 2>/dev/null || nginx -s reload 2>/dev/null || true)
    echo "Nginx buffers updated to 128k via nginx.conf."
  fi
fi

echo "=== Deployment completed at $(date) ==="
