const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

function createLedgerStore(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'mortgage_ledger.db');
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS loans (
      loan_id TEXT PRIMARY KEY,
      borrower_did TEXT NOT NULL,
      amount REAL NOT NULL,
      property_address TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Submitted',
      documents_json TEXT NOT NULL DEFAULT '[]',
      signatures_json TEXT NOT NULL DEFAULT '[]',
      history_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ledger_blocks (
      block_index INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_id TEXT NOT NULL,
      action TEXT NOT NULL,
      actor_did TEXT NOT NULL,
      prev_hash TEXT NOT NULL,
      block_hash TEXT UNIQUE NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  function appendBlock(loanId, action, actorDid, statePayload) {
    const ts = new Date().toISOString();
    const prev = db.prepare('SELECT block_hash FROM ledger_blocks ORDER BY block_index DESC LIMIT 1').get();
    const prevHash = prev ? prev.block_hash : '0'.repeat(64);
    const blockHash = crypto
      .createHash('sha256')
      .update(`${prevHash}:${loanId}:${action}:${actorDid}:${JSON.stringify(statePayload)}:${ts}`)
      .digest('hex');
    db.prepare(
      'INSERT INTO ledger_blocks (loan_id, action, actor_did, prev_hash, block_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(loanId, action, actorDid, prevHash, blockHash, ts);
    return blockHash;
  }

  const loanCount = db.prepare('SELECT COUNT(*) AS cnt FROM loans').get().cnt;
  if (loanCount === 0) {
    const t1 = '2026-10-12T09:00:00Z';
    const docHash1 = crypto.createHash('sha256').update('Clean Title Certificate 1204 Beacon St').digest('hex');
    const loan1 = {
      loanId: 'LOAN-1001',
      borrowerDid: 'did:fabric:org1:borrower01',
      amount: 485000,
      propertyAddress: '742 Evergreen Terrace, Springfield, OR',
      status: 'Submitted',
      documents: [],
      signatures: [],
      history: [{ action: 'CREATED', status: 'Submitted', timestamp: t1, actor: 'did:fabric:org1:borrower01' }],
      created_at: t1,
    };
    const loan2 = {
      loanId: 'LOAN-1002',
      borrowerDid: 'did:fabric:org1:borrower02',
      amount: 720000,
      propertyAddress: '1204 Beacon St, Boston, MA',
      status: 'Closing',
      documents: [
        { type: 'TITLE_REPORT', hash: docHash1, timestamp: '2026-10-14T11:30:00Z', uploadedBy: 'did:fabric:org3:titleco01' },
      ],
      signatures: [
        { role: 'Borrower', did: 'did:fabric:org1:borrower02', signature: `sig-${docHash1.slice(0, 12)}`, timestamp: '2026-10-15T14:00:00Z' },
      ],
      history: [
        { action: 'CREATED', status: 'Submitted', timestamp: '2026-10-13T10:00:00Z', actor: 'did:fabric:org1:borrower02' },
        { action: 'DOCUMENT_UPLOADED', details: 'Uploaded TITLE_REPORT', timestamp: '2026-10-14T11:30:00Z', actor: 'did:fabric:org3:titleco01' },
        { action: 'STATUS_CHANGE', from: 'Approved', to: 'Closing', timestamp: '2026-10-15T13:00:00Z', actor: 'did:fabric:org2:lender01' },
      ],
      created_at: '2026-10-13T10:00:00Z',
    };
    const ins = db.prepare(`
      INSERT INTO loans (loan_id, borrower_did, amount, property_address, status, documents_json, signatures_json, history_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const l of [loan1, loan2]) {
      ins.run(
        l.loanId,
        l.borrowerDid,
        l.amount,
        l.propertyAddress,
        l.status,
        JSON.stringify(l.documents),
        JSON.stringify(l.signatures),
        JSON.stringify(l.history),
        l.created_at
      );
      appendBlock(l.loanId, 'GENESIS_LOAN', l.borrowerDid, l);
    }
  }

  function hydrate(row) {
    if (!row) return null;
    return {
      loanId: row.loan_id,
      borrowerDid: row.borrower_did,
      amount: Number(row.amount),
      propertyAddress: row.property_address,
      status: row.status,
      documents: JSON.parse(row.documents_json || '[]'),
      signatures: JSON.parse(row.signatures_json || '[]'),
      history: JSON.parse(row.history_json || '[]'),
      createdTimestamp: row.created_at,
    };
  }

  return {
    dbPath,
    listLoans() {
      return db.prepare('SELECT * FROM loans ORDER BY created_at DESC').all().map(hydrate);
    },
    getLoan(loanId) {
      return hydrate(db.prepare('SELECT * FROM loans WHERE loan_id = ?').get(loanId));
    },
    createLoan({ loanId, borrowerDid, amount, propertyAddress }) {
      if (this.getLoan(loanId)) {
        return { error: 'CONFLICT' };
      }
      const ts = new Date().toISOString();
      const history = [{ action: 'CREATED', status: 'Submitted', timestamp: ts, actor: borrowerDid }];
      db.prepare(`
        INSERT INTO loans (loan_id, borrower_did, amount, property_address, status, documents_json, signatures_json, history_json, created_at)
        VALUES (?, ?, ?, ?, 'Submitted', '[]', '[]', ?, ?)
      `).run(loanId, borrowerDid, Number(amount), propertyAddress, JSON.stringify(history), ts);
      const loan = this.getLoan(loanId);
      const blockHash = appendBlock(loanId, 'CREATE_LOAN', borrowerDid, loan);
      return { loan, blockHash };
    },
    addDocumentHash(loanId, docType, docHash, uploaderDid) {
      const loan = this.getLoan(loanId);
      if (!loan) return null;
      const ts = new Date().toISOString();
      loan.documents.push({ type: docType, hash: docHash, timestamp: ts, uploadedBy: uploaderDid });
      loan.history.push({ action: 'DOCUMENT_UPLOADED', details: `Uploaded ${docType}`, timestamp: ts, actor: uploaderDid });
      db.prepare('UPDATE loans SET documents_json = ?, history_json = ? WHERE loan_id = ?').run(
        JSON.stringify(loan.documents),
        JSON.stringify(loan.history),
        loanId
      );
      const blockHash = appendBlock(loanId, 'UPLOAD_DOC_HASH', uploaderDid, { docType, docHash });
      return { loan: this.getLoan(loanId), blockHash };
    },
    updateStatus(loanId, newStatus, actorDid) {
      const loan = this.getLoan(loanId);
      if (!loan) return { error: 'NOT_FOUND' };
      if (newStatus === 'Closed') {
        if (loan.status !== 'Closing') {
          return { error: 'BAD_STATE', detail: `Cannot close loan from ${loan.status}; move to Closing first.` };
        }
        const required = ['Borrower', 'Lender', 'TitleCo'];
        const signed = new Set(loan.signatures.map((s) => s.role));
        const missing = required.filter((r) => !signed.has(r));
        if (missing.length > 0) {
          return { error: 'MISSING_SIGS', detail: `Missing closing signatures from: ${missing.join(', ')}` };
        }
      }
      const ts = new Date().toISOString();
      loan.history.push({ action: 'STATUS_CHANGE', from: loan.status, to: newStatus, timestamp: ts, actor: actorDid });
      db.prepare('UPDATE loans SET status = ?, history_json = ? WHERE loan_id = ?').run(
        newStatus,
        JSON.stringify(loan.history),
        loanId
      );
      const blockHash = appendBlock(loanId, 'STATUS_CHANGE', actorDid, { from: loan.status, to: newStatus });
      return { loan: this.getLoan(loanId), blockHash };
    },
    signClosing(loanId, role, actorDid, customSig) {
      const loan = this.getLoan(loanId);
      if (!loan) return { error: 'NOT_FOUND' };
      if (loan.status !== 'Closing') {
        return { error: 'BAD_STATE', detail: "Loan must be in 'Closing' state before signing." };
      }
      if (loan.signatures.some((s) => s.role === role)) {
        return { error: 'ALREADY_SIGNED', detail: `${role} signature already committed.` };
      }
      const ts = new Date().toISOString();
      const sig =
        customSig ||
        `sig-${role.toLowerCase()}-${crypto.createHash('sha256').update(`${loanId}:${actorDid}:${ts}`).digest('hex').slice(0, 14)}`;
      loan.signatures.push({ role, did: actorDid, signature: sig, timestamp: ts });
      loan.history.push({ action: 'SIGNED', role, timestamp: ts, actor: actorDid });
      db.prepare('UPDATE loans SET signatures_json = ?, history_json = ? WHERE loan_id = ?').run(
        JSON.stringify(loan.signatures),
        JSON.stringify(loan.history),
        loanId
      );
      const blockHash = appendBlock(loanId, 'SIGN_CLOSING', actorDid, { role, sig });
      return { loan: this.getLoan(loanId), blockHash };
    },
    listBlocks(limit = 30) {
      return db.prepare('SELECT * FROM ledger_blocks ORDER BY block_index DESC LIMIT ?').all(limit);
    },
    getStats() {
      const loans = db.prepare('SELECT COUNT(*) AS cnt FROM loans').get().cnt;
      const blocks = db.prepare('SELECT COUNT(*) AS cnt FROM ledger_blocks').get().cnt;
      return { loans, blocks };
    },
  };
}

module.exports = { createLedgerStore };
