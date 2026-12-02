const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadLoanContractWithMockFabricApi() {
  const filePath = path.resolve(__dirname, '..', 'lib', 'loan-contract.js');
  const code = fs.readFileSync(filePath, 'utf8');
  const mod = { exports: {} };
  const fakeRequire = (id) => {
    if (id === 'fabric-contract-api') {
      return { Contract: class {} };
    }
    return require(id);
  };
  const wrapper = new Function('exports', 'require', 'module', '__filename', '__dirname', code);
  wrapper(mod.exports, fakeRequire, mod, filePath, path.dirname(filePath));
  return mod.exports;
}

function makeMockCtx() {
  const state = new Map();
  return {
    stub: {
      async getState(key) {
        return state.get(key) || Buffer.alloc(0);
      },
      async putState(key, buf) {
        state.set(key, buf);
      },
    },
  };
}

test('LoanContract enforces multi-party 3-signature closing consensus', async () => {
  const LoanContract = loadLoanContractWithMockFabricApi();
  const contract = new LoanContract();
  const ctx = makeMockCtx();

  await contract.createLoan(
    ctx,
    'LOAN-900',
    'did:example:borrower1',
    JSON.stringify({ amount: 520000, propertyAddress: '100 Harbor Way' })
  );
  await contract.uploadDocumentHash(ctx, 'LOAN-900', 'TITLE_REPORT', 'abc123hash', 'did:example:titleco1');
  await contract.updateLoanStatus(ctx, 'LOAN-900', 'Closing', 'did:example:lender1');

  // Cannot close before all 3 roles sign
  await assert.rejects(
    () => contract.updateLoanStatus(ctx, 'LOAN-900', 'Closed', 'did:example:titleco1'),
    /Missing signatures/
  );

  await contract.signClosing(ctx, 'LOAN-900', 'Borrower', 'did:example:borrower1', 'sig-b');
  await contract.signClosing(ctx, 'LOAN-900', 'Lender', 'did:example:lender1', 'sig-l');
  await contract.signClosing(ctx, 'LOAN-900', 'TitleCo', 'did:example:titleco1', 'sig-t');

  const closedRaw = await contract.updateLoanStatus(ctx, 'LOAN-900', 'Closed', 'did:example:titleco1');
  const closed = JSON.parse(closedRaw);
  assert.equal(closed.status, 'Closed');
  assert.equal(closed.signatures.length, 3);
});
