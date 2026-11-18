// Stripe Connect onboarding for providers. A host needs a connected (Express)
// account before a payout transfer can reach it. This module creates that
// account, returns a hosted onboarding link, and reads whether payouts are
// enabled. It only runs when VOLCORE_PAYOUT_MODE=stripe_connect.
//
// The account is created with an idempotency key derived from the provider id,
// so a retry after a lost response cannot create a second account.

export class OnboardingError extends Error {
  constructor(message) {
    super(message);
    this.name = 'OnboardingError';
  }
}

async function callStripe(fetchImpl, { secretKey, apiBase, method, path, params, idempotencyKey, timeoutMs = 15_000 }) {
  const headers = { authorization: `Bearer ${secretKey}` };
  let body;
  if (params) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    body = params.toString();
  }
  if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;

  let res;
  try {
    res = await fetchImpl(`${apiBase}${path}`, { method, headers, body, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new OnboardingError('payment provider did not respond');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = typeof data?.error?.message === 'string' ? `: ${data.error.message.slice(0, 200)}` : '';
    throw new OnboardingError(`payment provider refused the request (HTTP ${res.status})${detail}`);
  }
  return data;
}

/** Whether a connected account can receive transfers yet. */
export async function accountReadiness({ secretKey, fetchImpl = globalThis.fetch, apiBase = 'https://api.stripe.com', accountId }) {
  const data = await callStripe(fetchImpl, {
    secretKey, apiBase, method: 'GET', path: `/v1/accounts/${encodeURIComponent(accountId)}`,
  });
  return { payoutsEnabled: data.payouts_enabled === true, detailsSubmitted: data.details_submitted === true };
}

/**
 * Creates the provider's connected account if it has none, then returns a
 * hosted onboarding link. Returns the account id so the caller can store it.
 */
export async function startOnboarding({
  secretKey, fetchImpl = globalThis.fetch, apiBase = 'https://api.stripe.com',
  providerId, accountId = null, returnUrl, refreshUrl, country = 'US',
}) {
  let id = accountId;
  if (!id) {
    const params = new URLSearchParams({
      type: 'express',
      country,
      'capabilities[transfers][requested]': 'true',
    });
    params.set('metadata[provider_id]', providerId);
    const created = await callStripe(fetchImpl, {
      secretKey, apiBase, method: 'POST', path: '/v1/accounts', params,
      idempotencyKey: `acct-${providerId}`,
    });
    if (typeof created.id !== 'string') throw new OnboardingError('payment provider returned no account');
    id = created.id;
  }

  const linkParams = new URLSearchParams({
    account: id,
    type: 'account_onboarding',
    return_url: returnUrl,
    refresh_url: refreshUrl,
  });
  const link = await callStripe(fetchImpl, {
    secretKey, apiBase, method: 'POST', path: '/v1/account_links', params: linkParams,
  });
  if (typeof link.url !== 'string') throw new OnboardingError('payment provider returned no onboarding link');
  return { accountId: id, url: link.url, expiresAt: typeof link.expires_at === 'number' ? link.expires_at * 1000 : null };
}
