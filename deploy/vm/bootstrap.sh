#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/opt/mortgage-ledger-chain"
sudo mkdir -p "$APP_DIR/data/uploads"
sudo cp -r server client chaincode .env.example "$APP_DIR/"
cd "$APP_DIR/server"
npm ci --omit=dev
cd "$APP_DIR/client"
npm install && npm run build

if [ ! -f "$APP_DIR/server/.env" ]; then
  cp "$APP_DIR/.env.example" "$APP_DIR/server/.env"
  echo "JWT_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")" >> "$APP_DIR/server/.env"
fi

sudo tee /etc/systemd/system/mortgage-ledger.service >/dev/null <<'EOF'
[Unit]
Description=MortgageLedgerChain Hyperledger Fabric & Hash-Chain Gateway
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/mortgage-ledger-chain/server
EnvironmentFile=/opt/mortgage-ledger-chain/server/.env
ExecStart=/usr/bin/node index.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now mortgage-ledger.service
