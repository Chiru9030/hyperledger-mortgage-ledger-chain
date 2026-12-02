const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../index');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mortgage-test-'));
}

async function boot(dataDir) {
  const { app } = createApp({ dataDir, rateLimitPerMin: 500 });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  return { server, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

test('healthz, security headers, and seeded loans work cleanly', async () => {
  const dataDir = makeTempDir();
  const { server, baseUrl } = await boot(dataDir);
  try {
    const health = await fetch(`${baseUrl}/api/healthz`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('x-frame-options'), 'DENY');
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');

    const ready = await (await fetch(`${baseUrl}/api/readyz`)).json();
    assert.equal(ready.status, 'ready');
    assert.ok(ready.loans >= 2);
  } finally {
    server.close();
  }
});

test('multi-party RBAC, 3-sig closing consensus, tamper verification, and SQLite durability work cleanly', async () => {
  const dataDir = makeTempDir();
  let { server, baseUrl } = await boot(dataDir);

  async function roleToken(role) {
    return (
      await (
        await fetch(`${baseUrl}/api/auth/demo`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role }),
        })
      ).json()
    ).token;
  }

  try {
    const borrower = await roleToken('Borrower');
    const lender = await roleToken('Lender');
    const titleCo = await roleToken('TitleCo');

    // Lender cannot submit loan as Borrower (403 Forbidden)
    const forbidLoan = await fetch(`${baseUrl}/api/loans`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${lender}` },
      body: JSON.stringify({ loanId: 'LOAN-300', amount: 400000, propertyAddress: '10 Main St, Austin TX' }),
    });
    assert.equal(forbidLoan.status, 403);

    // Create loan as Borrower
    const createRes = await fetch(`${baseUrl}/api/loans`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${borrower}` },
      body: JSON.stringify({ loanId: 'LOAN-300', amount: 650000, propertyAddress: '500 Ocean Ave, Seattle WA' }),
    });
    assert.equal(createRes.status, 201);

    // Anchor document SHA-256 hash & check tamper detection
    const docRes = await fetch(`${baseUrl}/api/loans/document`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${titleCo}` },
      body: JSON.stringify({ loanId: 'LOAN-300', docType: 'DEED', contentText: 'Genuine Property Deed 500 Ocean Ave' }),
    });
    assert.equal(docRes.status, 200);

    const tamperCheck = await (
      await fetch(`${baseUrl}/api/loans/LOAN-300/verify-tamper`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${lender}` },
        body: JSON.stringify({ docType: 'DEED', contentText: 'MODIFIED FRAUDULENT DEED' }),
      })
    ).json();
    assert.equal(tamperCheck.tamperDetected, true);

    // Advance status to Closing
    await fetch(`${baseUrl}/api/loans/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${lender}` },
      body: JSON.stringify({ loanId: 'LOAN-300', newStatus: 'Closing' }),
    });

    // Cannot close before all 3 signatures collected
    const prematureClose = await fetch(`${baseUrl}/api/loans/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${titleCo}` },
      body: JSON.stringify({ loanId: 'LOAN-300', newStatus: 'Closed' }),
    });
    assert.equal(prematureClose.status, 400);

    // All 3 participants sign closing
    for (const tok of [borrower, lender, titleCo]) {
      const s = await fetch(`${baseUrl}/api/loans/sign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
        body: JSON.stringify({ loanId: 'LOAN-300' }),
      });
      assert.equal(s.status, 200);
    }

    // Now closing succeeds
    const finalClose = await fetch(`${baseUrl}/api/loans/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${titleCo}` },
      body: JSON.stringify({ loanId: 'LOAN-300', newStatus: 'Closed' }),
    });
    assert.equal(finalClose.status, 200);
    assert.equal((await finalClose.json()).loan.status, 'Closed');
  } finally {
    server.close();
  }

  // Reboot gateway over same SQLite WAL directory and confirm Closed state persisted
  const rebooted = await boot(dataDir);
  server = rebooted.server;
  baseUrl = rebooted.baseUrl;
  try {
    const check = await (await fetch(`${baseUrl}/api/loans/LOAN-300`)).json();
    assert.equal(check.loan.status, 'Closed');
    assert.equal(check.loan.signatures.length, 3);
  } finally {
    server.close();
  }
});
