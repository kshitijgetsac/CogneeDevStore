// @devstore node api-get-balance type=api label=/api/bank/getBalance owner=Wallet
// @devstore edge api-get-balance -> fn-load-account relation=calls confidence=0.95
// @devstore edge api-get-balance -> fn-read-balance relation=calls confidence=0.93

import { loadAccount, readBalance } from "../services/accounts.js";

export async function getBalance(request) {
  const account = await loadAccount(request.accountId);
  const balance = await readBalance(account.id);

  return {
    accountId: account.id,
    available: balance.available,
    currency: balance.currency
  };
}
