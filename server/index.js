require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const pino = require('pino');

const runtime = require('./src/config/runtime');
const { createLedgerStore } = require('./src/services/ledgerStore');
const { buildAuthRouter, buildLoanRouter } = require('./src/controllers/loanController');

function createApp(customOpts = {}) {
  const logger = pino({
    level: process.env.LOG_LEVEL || 'info',
    base: { service: 'hyperledger-mortgage-ledger-chain' },
  });
  const dataDir = customOpts.dataDir || runtime.dataDir;
  const store = createLedgerStore(dataDir);
  const app = express();

  app.use(
    helmet({
      frameguard: { action: 'deny' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
    })
  );

  const allowedOrigins = runtime.getCorsOrigins();
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Origin denied by CORS policy'));
      },
      methods: ['GET', 'POST', 'PUT', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  app.use(
    rateLimit({
      windowMs: 60 * 1000,
      max: customOpts.rateLimitPerMin || runtime.rateLimitPerMin,
      standardHeaders: true,
      legacyHeaders: false,
      message: { success: false, error: 'Rate limit exceeded. Retry shortly.' },
    })
  );

  app.use(express.json({ limit: '128kb' }));
  app.use(express.urlencoded({ extended: true }));

  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      logger.info({ method: req.method, path: req.path, status: res.statusCode, durationMs: Date.now() - start });
    });
    next();
  });

  app.get('/health', (_req, res) =>
    res.json({ status: 'ok', service: 'hyperledger-mortgage-ledger-chain', version: '1.0.0' })
  );
  app.get('/healthz', (_req, res) =>
    res.json({ status: 'ok', service: 'hyperledger-mortgage-ledger-chain', version: '1.0.0' })
  );
  app.get('/api/health', (_req, res) =>
    res.json({ status: 'ok', service: 'hyperledger-mortgage-ledger-chain', version: '1.0.0' })
  );
  app.get('/api/healthz', (_req, res) =>
    res.json({ status: 'ok', service: 'hyperledger-mortgage-ledger-chain', version: '1.0.0' })
  );
  app.get('/api/readyz', (_req, res) => {
    res.json({ status: 'ready', database: 'sqlite-wal', network: 'Fabric 2.x + SHA-256 Chain', ...store.getStats() });
  });
  app.get('/api/metrics', (_req, res) => {
    res.json({ service: 'hyperledger-mortgage-ledger-chain', version: '1.0.0', ...store.getStats() });
  });

  app.use('/api/auth', buildAuthRouter());
  app.use('/api/loans', buildLoanRouter(store, dataDir, logger));

  const sameLevelDist = path.resolve(__dirname, 'client', 'dist');
  const monorepoDist = path.resolve(__dirname, '..', 'client', 'dist');
  const staticRoot = fs.existsSync(sameLevelDist) ? sameLevelDist : fs.existsSync(monorepoDist) ? monorepoDist : null;

  if (staticRoot) {
    app.use(express.static(staticRoot));
    app.use((req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      return res.sendFile(path.join(staticRoot, 'index.html'));
    });
  }

  return { app, store, logger };
}

if (require.main === module) {
  const { app, logger } = createApp();
  const server = app.listen(runtime.port, '0.0.0.0', () => {
    logger.info({ port: runtime.port }, 'MortgageLedgerChain v1.0.0 gateway listening');
  });
  const shutdown = (sig) => {
    logger.info({ sig }, 'Shutting down MortgageLedgerChain');
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

module.exports = { createApp };
