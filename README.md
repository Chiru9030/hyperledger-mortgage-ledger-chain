# MortgageLedgerChain — Hyperledger Fabric & Escrow Ledger v1.0.0

![Version](https://img.shields.io/badge/version-v1.0.0-059669?style=for-the-badge)
![Hyperledger Fabric](https://img.shields.io/badge/Fabric%20Chaincode-3--Party%20Multi--Sig-06b6d4?style=for-the-badge)
![Node.js](https://img.shields.io/badge/Node.js-22%20%2B%20SQLite%20WAL-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19%20%2B%20Vite-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![Docker](https://img.shields.io/badge/Docker-Non--Root%20Read--Only-2496ED?style=for-the-badge&logo=docker&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-10b981?style=for-the-badge)

Decentralized **Mortgage Loan Origination, Document Hash Anchoring, and 3-Party Multi-Sig Closing Consensus Platform** engineered on **Hyperledger Fabric 2.x Chaincode**, an **Express 5 + Zod + Helmet + Pino** REST gateway, **SQLite WAL Tamper-Evident Block Chaining**, and a **React 19 + Vite Multi-Role Portal**.

---

## Live Interactive Demo

![MortgageLedgerChain Demo](docs/demo.gif)

<details>
<summary>Full-Resolution Multi-Party Closing Consensus Screenshot</summary>

![MortgageLedgerChain Screenshot](docs/screenshot.png)

</details>

---

## System Architecture

```mermaid
flowchart TD
    UI["React 19 Portal (Borrower / Lender / TitleCo)"] -->|"DID Bearer JWT + Zod JSON"| GW["Express 5 Gateway (server/index.js)"]
    GW -->|"Helmet CSP + CORS + Rate Limit"| SEC["DID Auth & RBAC (authMiddleware.js)"]
    GW --> FAB["Optional Fabric Gateway (config/fabric.js)"]
    FAB -->|"submitTransaction"| CC["LoanContract Chaincode (loan-contract.js)"]
    GW --> DB[("SQLite WAL Hash-Chain Ledger\n(ledgerStore.js)")]
    DB -->|"SHA-256 Tamper Verify"| TMP["Document Integrity Verifier"]
```

---

## Key Capabilities

- **3-of-3 Multi-Signature Consensus Enforcement**: Both Hyperledger Fabric `LoanContract` (`chaincode/lib/loan-contract.js`) and the SQLite WAL ledger reject loan closure (`Closed`) unless `Borrower`, `Lender`, and `TitleCo` all commit closing signatures.
- **Cryptographic SHA-256 Document Tamper Detection**: Anchors uploaded mortgage deeds/reports on-chain and flags any byte alteration immediately via `POST /api/loans/:id/verify-tamper` and `Tamper_Test.sh`.
- **Tamper-Evident Linked Block History**: Every loan origination, document hash upload, status change, and signature appends a cryptographic SHA-256 block linked to `prev_hash`.

---

## Setup & Deployment

### Local Development
```bash
cp .env.example server/.env
cd server && npm install && npm test
npm start
# Chaincode unit verification:
cd ../chaincode && npm test
# Frontend dev UI:
cd ../client && npm install && npm run dev
```

### Docker & Docker Compose
```bash
docker compose up --build -d
curl -s http://127.0.0.1:3001/api/healthz
```

### Kubernetes, Render & VM
- **Kubernetes**: `kubectl apply -f k8s/namespace.yaml -f k8s/configmap.yaml -f k8s/deployment.yaml -f k8s/service.yaml`
- **Render**: Defined in [render.yaml](render.yaml)
- **Ubuntu VM**: Systemd installer at [deploy/vm/bootstrap.sh](deploy/vm/bootstrap.sh)

---

## Testing & Verification

```bash
cd server && npm test
cd ../chaincode && npm test
bash Tamper_Test.sh
```
Tests verify 3-party Fabric smart contract signature consensus, RBAC enforcement across `Borrower`/`Lender`/`TitleCo`, SHA-256 tamper detection, and SQLite durability across server restarts.

Licensed under the [MIT License](LICENSE).
