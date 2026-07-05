// @devstore node fn-load-account type=function label=loadAccount owner=Accounts
// @devstore node fn-read-balance type=function label=readBalance owner=Wallet
// @devstore node svc-wallet-ledger type=service label=WalletLedgerService owner=Ledger
// @devstore node table-wallet-accounts type=table label=wallet_accounts owner=Data
// @devstore edge fn-read-balance -> svc-wallet-ledger relation=delegates confidence=0.90
// @devstore edge svc-wallet-ledger -> table-wallet-accounts relation=reads/writes confidence=0.89

export async function loadAccount(accountId) {
  return {
    id: accountId,
    status: "active",
    currency: "USD"
  };
}

export async function readBalance(accountId) {
  return {
    accountId,
    available: 250,
    pending: 0,
    currency: "USD"
  };
}
