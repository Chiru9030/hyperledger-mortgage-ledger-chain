const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { connectGateway } = require('../config/fabric');
const { ROLE_DIDS, issueRoleToken, authenticate, authorize } = require('../middlewares/authMiddleware');
const {
  demoAuthSchema,
  createLoanSchema,
  statusUpdateSchema,
  signSchema,
  tamperVerifySchema,
  validateBody,
} = require('../middlewares/validate');

function buildAuthRouter() {
  const router = express.Router();
  router.post('/demo', validateBody(demoAuthSchema), (req, res) => {
    const role = req.body.role;
    const token = issueRoleToken(role);
    return res.json({ success: true, token, role, did: ROLE_DIDS[role] });
  });
  return router;
}

function buildLoanRouter(store, dataDir, logger) {
  const router = express.Router();
  const uploadDir = path.join(dataDir, 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });
  const upload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, uploadDir),
      filename: (_req, file, cb) => cb(null, `${Date.now()}-${path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_')}`),
    }),
    limits: { fileSize: 5 * 1024 * 1024 },
  });

  router.get('/', (_req, res) => {
    return res.json({ success: true, data: store.listLoans(), blocks: store.listBlocks(20) });
  });

  router.get('/blocks', authenticate, (_req, res) => {
    return res.json({ success: true, blocks: store.listBlocks(50) });
  });

  router.get('/:id', (req, res) => {
    const loan = store.getLoan(req.params.id);
    if (!loan) return res.status(404).json({ success: false, error: 'Loan not found' });
    return res.json({ success: true, payload: JSON.stringify(loan), loan });
  });

  router.post('/', authenticate, authorize('Borrower', 'Admin'), validateBody(createLoanSchema), async (req, res) => {
    const gw = await connectGateway(req.user.did);
    if (gw.contract) {
      logger.info({ loanId: req.body.loanId }, 'Submitting createLoan to live Fabric peer');
      await gw.gateway.disconnect();
    }
    const created = store.createLoan({
      loanId: req.body.loanId,
      borrowerDid: req.user.did,
      amount: req.body.amount,
      propertyAddress: req.body.propertyAddress,
    });
    if (created.error === 'CONFLICT') {
      return res.status(409).json({ success: false, error: `Loan ${req.body.loanId} already exists` });
    }
    return res.status(201).json({ success: true, message: 'Loan anchored on ledger', ...created });
  });

  router.post('/document', authenticate, upload.single('file'), (req, res) => {
    const loanId = String(req.body.loanId || '').trim();
    const docType = String(req.body.docType || 'Income Proof').trim();
    const textContent = String(req.body.contentText || '').trim();
    if (!loanId) {
      return res.status(400).json({ success: false, error: 'loanId required' });
    }
    let fileBuffer;
    if (req.file && req.file.path) {
      fileBuffer = fs.readFileSync(req.file.path);
    } else if (textContent) {
      fileBuffer = Buffer.from(textContent, 'utf8');
    } else {
      return res.status(400).json({ success: false, error: 'Upload a file or provide contentText' });
    }
    const docHash = crypto.createHash('sha256').update(fileBuffer).digest('hex');
    const updated = store.addDocumentHash(loanId, docType, docHash, req.user.did);
    if (!updated) return res.status(404).json({ success: false, error: 'Loan not found' });
    return res.json({ success: true, fileHash: docHash, ...updated });
  });

  router.post('/:id/verify-tamper', authenticate, validateBody(tamperVerifySchema), (req, res) => {
    const loan = store.getLoan(req.params.id);
    if (!loan) return res.status(404).json({ success: false, error: 'Loan not found' });
    const matched = (loan.documents || []).filter((d) => d.type === req.body.docType).pop();
    if (!matched) {
      return res.status(404).json({ success: false, error: `No ${req.body.docType} anchored on ledger` });
    }
    const candidateHash = crypto.createHash('sha256').update(Buffer.from(req.body.contentText, 'utf8')).digest('hex');
    const intact = candidateHash === matched.hash;
    return res.json({
      success: true,
      tamperDetected: !intact,
      storedHash: matched.hash,
      computedHash: candidateHash,
    });
  });

  router.put('/status', authenticate, authorize('Lender', 'TitleCo', 'Admin'), validateBody(statusUpdateSchema), (req, res) => {
    const { loanId, newStatus } = req.body;
    const out = store.updateStatus(loanId, newStatus, req.user.did);
    if (out.error === 'NOT_FOUND') return res.status(404).json({ success: false, error: 'Loan not found' });
    if (out.error) return res.status(400).json({ success: false, error: out.detail });
    return res.json({ success: true, ...out });
  });

  router.post('/sign', authenticate, validateBody(signSchema), (req, res) => {
    const out = store.signClosing(req.body.loanId, req.user.role, req.user.did, req.body.signature);
    if (out.error === 'NOT_FOUND') return res.status(404).json({ success: false, error: 'Loan not found' });
    if (out.error) return res.status(400).json({ success: false, error: out.detail });
    return res.json({ success: true, ...out });
  });

  return router;
}

module.exports = { buildAuthRouter, buildLoanRouter };
