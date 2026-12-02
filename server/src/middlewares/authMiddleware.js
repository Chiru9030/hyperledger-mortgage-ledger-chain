const jwt = require('jsonwebtoken');
const { getJwtSecret } = require('../config/runtime');

const ROLE_DIDS = {
  Borrower: 'did:fabric:org1:borrower01',
  Lender: 'did:fabric:org2:lender01',
  TitleCo: 'did:fabric:org3:titleco01',
  Admin: 'did:fabric:orderer:admin01',
};

function issueRoleToken(role) {
  const safeRole = ROLE_DIDS[role] ? role : 'Borrower';
  return jwt.sign({ role: safeRole, did: ROLE_DIDS[safeRole] }, getJwtSecret(), { expiresIn: '24h' });
}

function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ success: false, error: 'Bearer authentication token required' });
  }
  try {
    req.user = jwt.verify(token, getJwtSecret());
    return next();
  } catch (_err) {
    return res.status(401).json({ success: false, error: 'Invalid or expired authentication token' });
  }
}

function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        error: `Role '${req.user?.role || 'anonymous'}' forbidden; required: ${roles.join(', ')}`,
      });
    }
    return next();
  };
}

module.exports = { ROLE_DIDS, issueRoleToken, authenticate, authorize };
