const fs = require('fs');
const runtime = require('./runtime');

async function connectGateway(userId) {
  if (!runtime.fabricCcpPath || !fs.existsSync(runtime.fabricCcpPath)) {
    return { gateway: null, contract: null };
  }
  try {
    const { Gateway, Wallets } = require('fabric-network');
    const ccp = JSON.parse(fs.readFileSync(runtime.fabricCcpPath, 'utf8'));
    const wallet = await Wallets.newFileSystemWallet(runtime.dataDir);
    const identity = await wallet.get(userId);
    if (!identity) {
      return { gateway: null, contract: null };
    }
    const gateway = new Gateway();
    await gateway.connect(ccp, { wallet, identity: userId, discovery: { enabled: true, asLocalhost: true } });
    const network = await gateway.getNetwork(runtime.fabricChannel);
    const contract = network.getContract(runtime.fabricChaincode);
    return { gateway, contract };
  } catch (err) {
    return { gateway: null, contract: null, error: err.message };
  }
}

module.exports = { connectGateway };
