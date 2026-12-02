import React, { useEffect, useState, useCallback } from 'react';
import ReactDOM from 'react-dom/client';
import axios from 'axios';
import './styles.css';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

function App() {
  const [role, setRole] = useState('Borrower');
  const [token, setToken] = useState('');
  const [did, setDid] = useState('');
  const [loans, setLoans] = useState([]);
  const [blocks, setBlocks] = useState([]);
  const [selectedLoanId, setSelectedLoanId] = useState('LOAN-1002');
  const [activeTab, setActiveTab] = useState('loans');
  const [toast, setToast] = useState('');

  // Create Loan Form
  const [loanIdInput, setLoanIdInput] = useState('LOAN-2040');
  const [amountInput, setAmountInput] = useState('560000');
  const [addrInput, setAddrInput] = useState('42 Harbor Tech Way, Austin TX');

  // Document Anchor & Tamper Check
  const [docType, setDocType] = useState('TITLE_REPORT');
  const [docText, setDocText] = useState('Clean Lien-Free Title Report #2040');
  const [tamperStatus, setTamperStatus] = useState(null);

  const flash = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3200);
  };

  const loadLedger = useCallback((jwt) => {
    const headers = jwt ? { Authorization: `Bearer ${jwt}` } : {};
    axios
      .get(`${API_BASE}/api/loans`, { headers })
      .then((res) => {
        setLoans(res.data.data || []);
        setBlocks(res.data.blocks || []);
      })
      .catch(() => setLoans([]));
  }, []);

  const switchRole = useCallback(
    async (targetRole) => {
      try {
        const res = await axios.post(`${API_BASE}/api/auth/demo`, { role: targetRole });
        setRole(res.data.role);
        setToken(res.data.token);
        setDid(res.data.did);
        loadLedger(res.data.token);
        flash(`Authenticated DID as ${res.data.role}`);
      } catch (err) {
        flash(err.response?.data?.error || 'DID authentication failed');
      }
    },
    [loadLedger]
  );

  useEffect(() => {
    switchRole('Borrower');
  }, [switchRole]);

  const handleCreateLoan = async (e) => {
    e.preventDefault();
    if (!token) return;
    try {
      await axios.post(
        `${API_BASE}/api/loans`,
        { loanId: loanIdInput, amount: Number(amountInput), propertyAddress: addrInput },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setSelectedLoanId(loanIdInput);
      flash(`Anchored ${loanIdInput} onto Fabric / SHA-256 ledger`);
      loadLedger(token);
      setActiveTab('loans');
    } catch (err) {
      flash(err.response?.data?.error || 'Loan creation rejected');
    }
  };

  const handleUploadDoc = async () => {
    if (!token) return;
    try {
      const res = await axios.post(
        `${API_BASE}/api/loans/document`,
        { loanId: selectedLoanId, docType, contentText: docText },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setTamperStatus(null);
      flash(`Anchored ${docType} hash ${res.data.fileHash.slice(0, 12)}...`);
      loadLedger(token);
    } catch (err) {
      flash(err.response?.data?.error || 'Upload failed');
    }
  };

  const handleVerifyTamper = async () => {
    if (!token) return;
    try {
      const res = await axios.post(
        `${API_BASE}/api/loans/${selectedLoanId}/verify-tamper`,
        { docType, contentText: docText },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setTamperStatus(res.data);
      flash(res.data.tamperDetected ? 'TAMPER DETECTED: SHA-256 mismatch!' : 'Document hash verified clean.');
    } catch (err) {
      flash(err.response?.data?.error || 'Verification failed');
    }
  };

  const handleStatusChange = async (loanId, newStatus) => {
    try {
      await axios.put(
        `${API_BASE}/api/loans/status`,
        { loanId, newStatus },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      flash(`Transitioned ${loanId} -> ${newStatus}`);
      loadLedger(token);
    } catch (err) {
      flash(err.response?.data?.error || 'Transition denied by chaincode RBAC');
    }
  };

  const handleSignClosing = async (loanId) => {
    try {
      await axios.post(
        `${API_BASE}/api/loans/sign`,
        { loanId },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      flash(`Committed ${role} closing signature on ${loanId}`);
      loadLedger(token);
    } catch (err) {
      flash(err.response?.data?.error || 'Closing signature rejected');
    }
  };

  const activeLoan = loans.find((l) => l.loanId === selectedLoanId) || loans[0];

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">ML</div>
          <div>
            <div className="brand-row">
              <h1>MortgageLedgerChain</h1>
              <span className="pill pill-emerald">FABRIC 2.x + HASH CHAIN v1.0</span>
            </div>
            <p className="subtitle">3-Party Multi-Sig Consensus &bull; SHA-256 Document Integrity &bull; RBAC DID ({did || '...'})</p>
          </div>
        </div>

        <div className="role-bar">
          {['Borrower', 'Lender', 'TitleCo'].map((r) => (
            <button
              key={r}
              id={`role-${r}`}
              type="button"
              className={`btn ${role === r ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => switchRole(r)}
            >
              {r}
            </button>
          ))}
        </div>
      </header>

      <section className="kpi-grid">
        <article className="panel kpi-card">
          <span className="kpi-label">Originated Mortgages</span>
          <strong>{loans.length}</strong>
          <span className="muted">SQLite WAL + Fabric Ready</span>
        </article>
        <article className="panel kpi-card">
          <span className="kpi-label">Anchored Blocks</span>
          <strong className="text-emerald">{blocks.length}</strong>
          <span className="muted">Chained prevHash &rarr; blockHash</span>
        </article>
        <article className="panel kpi-card">
          <span className="kpi-label">Closed &amp; Funded</span>
          <strong>{loans.filter((l) => l.status === 'Closed').length}</strong>
          <span className="muted">3-of-3 Multi-Sig Verified</span>
        </article>
        <article className="panel kpi-card">
          <span className="kpi-label">Active Identity</span>
          <strong className="text-cyan">{role}</strong>
          <span className="muted">{did}</span>
        </article>
      </section>

      <main className="panel">
        <div className="tabs-bar">
          <div className="tab-group">
            <button id="tabLoans" type="button" className={`tab-btn ${activeTab === 'loans' ? 'active' : ''}`} onClick={() => setActiveTab('loans')}>
              Consensus Pipeline ({loans.length})
            </button>
            <button id="tabTamper" type="button" className={`tab-btn ${activeTab === 'tamper' ? 'active' : ''}`} onClick={() => setActiveTab('tamper')}>
              Document Anchoring &amp; Tamper Check
            </button>
            <button id="tabNewLoan" type="button" className={`tab-btn ${activeTab === 'new' ? 'active' : ''}`} onClick={() => setActiveTab('new')}>
              + Originate Mortgage
            </button>
            <button id="tabBlocks" type="button" className={`tab-btn ${activeTab === 'blocks' ? 'active' : ''}`} onClick={() => setActiveTab('blocks')}>
              Block Chain ({blocks.length})
            </button>
          </div>
        </div>

        {activeTab === 'loans' && (
          <div className="cards-grid">
            {loans.map((loan) => {
              const signedRoles = new Set((loan.signatures || []).map((s) => s.role));
              return (
                <article key={loan.loanId} className="loan-card">
                  <div className="loan-head">
                    <div>
                      <span className="mono">{loan.loanId}</span>
                      <h3>${loan.amount.toLocaleString()}</h3>
                      <p className="muted">{loan.propertyAddress}</p>
                    </div>
                    <span className="pill pill-emerald">{loan.status}</span>
                  </div>

                  <div className="sig-row">
                    {['Borrower', 'Lender', 'TitleCo'].map((party) => (
                      <span key={party} className={`sig-badge ${signedRoles.has(party) ? 'signed' : ''}`}>
                        {signedRoles.has(party) ? '✓ ' : ''}{party}
                      </span>
                    ))}
                  </div>

                  <div className="muted">
                    Docs Anchored: <strong>{(loan.documents || []).length}</strong> &bull; Ledger Events: <strong>{(loan.history || []).length}</strong>
                  </div>

                  <div className="loan-actions">
                    {(role === 'Lender' || role === 'Admin') && loan.status === 'Submitted' && (
                      <button type="button" className="btn btn-primary" onClick={() => handleStatusChange(loan.loanId, 'Approved')}>
                        Approve Loan
                      </button>
                    )}
                    {(role === 'Lender' || role === 'Admin') && loan.status === 'Approved' && (
                      <button type="button" className="btn btn-primary" onClick={() => handleStatusChange(loan.loanId, 'Closing')}>
                        Move to Closing
                      </button>
                    )}
                    {loan.status === 'Closing' && !signedRoles.has(role) && (
                      <button type="button" className="btn btn-secondary sign-closing-btn" onClick={() => handleSignClosing(loan.loanId)}>
                        Sign as {role}
                      </button>
                    )}
                    {(role === 'TitleCo' || role === 'Admin') && loan.status === 'Closing' && signedRoles.size >= 3 && (
                      <button type="button" className="btn btn-primary" onClick={() => handleStatusChange(loan.loanId, 'Closed')}>
                        Finalize &amp; Close
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {activeTab === 'tamper' && (
          <div className="tamper-panel">
            <h3>SHA-256 Document Anchoring &amp; Fraud Tamper Detector</h3>
            <div className="form-row">
              <select value={selectedLoanId} onChange={(e) => setSelectedLoanId(e.target.value)}>
                {loans.map((l) => (
                  <option key={l.loanId} value={l.loanId}>
                    {l.loanId} ({l.propertyAddress})
                  </option>
                ))}
              </select>
              <input value={docType} onChange={(e) => setDocType(e.target.value)} placeholder="Document Type (e.g. DEED)" />
            </div>
            <textarea rows={3} value={docText} onChange={(e) => setDocText(e.target.value)} />
            <div className="form-row">
              <button id="anchorDocBtn" type="button" className="btn btn-primary" onClick={handleUploadDoc}>
                Anchor Document Hash on Ledger
              </button>
              <button id="verifyTamperBtn" type="button" className="btn btn-secondary" onClick={handleVerifyTamper}>
                Verify Against Anchored Hash
              </button>
            </div>
            {tamperStatus && (
              <div className={`tamper-result ${tamperStatus.tamperDetected ? 'tamper-bad' : 'tamper-ok'}`}>
                <strong>{tamperStatus.tamperDetected ? 'TAMPER ALERT: Document Hash Mismatch' : 'VERIFIED INTACT'}</strong>
                <div className="mono">Anchored: {tamperStatus.storedHash}</div>
                <div className="mono">Candidate: {tamperStatus.computedHash}</div>
              </div>
            )}
            {activeLoan && (
              <p className="muted">Active Loan Selected: {activeLoan.loanId} ({activeLoan.status})</p>
            )}
          </div>
        )}

        {activeTab === 'new' && (
          <form onSubmit={handleCreateLoan} className="tamper-panel">
            <h3>Submit New Mortgage Application (Requires Borrower DID)</h3>
            <input value={loanIdInput} onChange={(e) => setLoanIdInput(e.target.value)} placeholder="Loan ID (e.g. LOAN-2040)" required />
            <input type="number" value={amountInput} onChange={(e) => setAmountInput(e.target.value)} placeholder="Principal USD" required />
            <input value={addrInput} onChange={(e) => setAddrInput(e.target.value)} placeholder="Property Address" required />
            <button type="submit" className="btn btn-primary">Originate Loan on Ledger</button>
          </form>
        )}

        {activeTab === 'blocks' && (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Block #</th>
                  <th>Loan ID</th>
                  <th>Action</th>
                  <th>Actor DID</th>
                  <th>Block Hash</th>
                </tr>
              </thead>
              <tbody>
                {blocks.map((b) => (
                  <tr key={b.block_index}>
                    <td>#{b.block_index}</td>
                    <td className="mono">{b.loan_id}</td>
                    <td>{b.action}</td>
                    <td className="muted">{b.actor_did}</td>
                    <td className="mono">{String(b.block_hash).slice(0, 22)}...</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>

      {toast && <div className="toast-banner">{toast}</div>}
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
