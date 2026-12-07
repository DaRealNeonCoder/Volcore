// OpenAI-compatible marketplace inference: model offer sanitization, request
// validation, provider matching, and token-based escrow/settlement math.
//
// Pricing is expressed in USD per 1,000,000 tokens. Because the billing ledger
// stores amounts in USD micro-units (1e-6 USD), 1 token at $R / 1M tokens costs
// exactly R micro-units:
//   cost_micros = prompt_tokens * inputPerMillion + completion_tokens * outputPerMillion

export const DEFAULT_INFERENCE_RATES = {
  inputPerMillion: 0.15,
  outputPerMillion: 0.60,
};

export const MIN_RATE_PER_MILLION = 0.01;
export const MAX_RATE_PER_MILLION = 50.0;
export const DEFAULT_CONTEXT_LENGTH = 4096;
export const MAX_CONTEXT_LENGTH = 262_144;
export const DEFAULT_MAX_OUTPUT_TOKENS = 2048;
export const MAX_CONCURRENT_PER_PROVIDER = 8;
export const MAX_MESSAGES = 256;
export const MAX_PAYLOAD_CHARS = 512 * 1024;

const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;
const PROVIDER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const VALID_ROLES = new Set(['system', 'developer', 'user', 'assistant', 'tool']);
const TIER_RANK = { verified: 1, community: 0 };

export class InferenceValidationError extends Error {
  constructor(message, { status = 400, type = 'invalid_request_error', code = null } = {}) {
    super(message);
    this.name = 'InferenceValidationError';
    this.status = status;
    this.type = type;
    this.code = code;
  }
}

export function openAiError(res, status, message, type = 'invalid_request_error', code = null) {
  return res.status(status).json({
    error: {
      message,
      type,
      param: null,
      code,
    },
  });
}

function clampRate(val, fallback) {
  if (!Number.isFinite(val)) return fallback;
  const clamped = Math.max(MIN_RATE_PER_MILLION, Math.min(MAX_RATE_PER_MILLION, val));
  return Math.round(clamped * 10000) / 10000;
}

function str(v, max = 160) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

/**
 * Validates and normalizes the inference offer a provider advertises over WS.
 * Returns null if the provider is clearing its offer or if the offer is invalid.
 */
export function sanitizeInferenceOffer(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const modelId = str(raw.modelId ?? raw.model, 128);
  if (!MODEL_ID_RE.test(modelId)) return null;

  const displayName = str(raw.displayName, 160) || modelId;
  const quant = str(raw.quant, 32) || null;
  const contextLength = Number.isInteger(raw.contextLength) && raw.contextLength >= 512
    ? Math.min(raw.contextLength, MAX_CONTEXT_LENGTH)
    : DEFAULT_CONTEXT_LENGTH;
  const maxOutputTokens = Number.isInteger(raw.maxOutputTokens) && raw.maxOutputTokens >= 64
    ? Math.min(raw.maxOutputTokens, contextLength)
    : Math.min(DEFAULT_MAX_OUTPUT_TOKENS, contextLength);
  const maxConcurrent = Number.isInteger(raw.maxConcurrent) && raw.maxConcurrent >= 1
    ? Math.min(raw.maxConcurrent, MAX_CONCURRENT_PER_PROVIDER)
    : 1;

  const inputPerMillion = clampRate(
    Number(raw.inputPerMillion ?? raw.pricing?.inputPerMillion),
    DEFAULT_INFERENCE_RATES.inputPerMillion,
  );
  const outputPerMillion = clampRate(
    Number(raw.outputPerMillion ?? raw.pricing?.outputPerMillion),
    DEFAULT_INFERENCE_RATES.outputPerMillion,
  );

  return {
    modelId,
    displayName,
    quant,
    contextLength,
    maxOutputTokens,
    maxConcurrent,
    pricing: {
      inputPerMillion,
      outputPerMillion,
    },
  };
}

/**
 * Splits a model specifier like "qwen3-14b@prov_abc" into { modelId, providerId }.
 */
export function parseModelTarget(rawModel, headerProviderId = '') {
  const modelStr = typeof rawModel === 'string' ? rawModel.trim() : '';
  const headerProv = typeof headerProviderId === 'string' ? headerProviderId.trim() : '';
  if (!modelStr) {
    throw new InferenceValidationError('model is required');
  }
  const at = modelStr.lastIndexOf('@');
  if (at > 0) {
    const modelId = modelStr.slice(0, at);
    const suffix = modelStr.slice(at + 1);
    if (PROVIDER_ID_RE.test(suffix) && MODEL_ID_RE.test(modelId)) {
      return { modelId, providerId: headerProv || suffix };
    }
  }
  if (!MODEL_ID_RE.test(modelStr)) {
    throw new InferenceValidationError('model contains unsupported characters');
  }
  if (headerProv && !PROVIDER_ID_RE.test(headerProv)) {
    throw new InferenceValidationError('invalid provider id');
  }
  return { modelId: modelStr, providerId: headerProv || null };
}

function measureContentChars(content) {
  if (typeof content === 'string') return content.length;
  if (Array.isArray(content)) {
    let total = 0;
    for (const part of content) {
      if (part && typeof part === 'object') {
        if (typeof part.text === 'string') total += part.text.length;
        else total += JSON.stringify(part).length;
      }
    }
    return total;
  }
  return 0;
}

/**
 * Validates an OpenAI /v1/chat/completions request body and builds a sanitized
 * payload suitable for forwarding to a provider's local llama-server.
 */
export function parseChatCompletionRequest(body, { headerProviderId = '' } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new InferenceValidationError('request body must be a JSON object');
  }

  const target = parseModelTarget(body.model, headerProviderId);

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    throw new InferenceValidationError('messages must be a non-empty array');
  }
  if (body.messages.length > MAX_MESSAGES) {
    throw new InferenceValidationError(`messages cannot exceed ${MAX_MESSAGES} entries`);
  }

  let totalChars = 0;
  const messages = [];
  for (let i = 0; i < body.messages.length; i += 1) {
    const m = body.messages[i];
    if (!m || typeof m !== 'object' || Array.isArray(m)) {
      throw new InferenceValidationError(`messages[${i}] must be an object`);
    }
    if (typeof m.role !== 'string' || !VALID_ROLES.has(m.role)) {
      throw new InferenceValidationError(`messages[${i}].role is not supported`);
    }
    const clean = { role: m.role };
    if (m.content !== undefined) {
      if (m.content !== null && typeof m.content !== 'string' && !Array.isArray(m.content)) {
        throw new InferenceValidationError(`messages[${i}].content must be a string, array, or null`);
      }
      clean.content = m.content;
      totalChars += measureContentChars(m.content);
    }
    if (typeof m.name === 'string') {
      clean.name = m.name.slice(0, 128);
      totalChars += clean.name.length;
    }
    if (typeof m.tool_call_id === 'string') {
      clean.tool_call_id = m.tool_call_id.slice(0, 128);
    }
    if (Array.isArray(m.tool_calls)) {
      clean.tool_calls = m.tool_calls;
      totalChars += JSON.stringify(m.tool_calls).length;
    }
    messages.push(clean);
  }

  if (body.tools !== undefined) {
    if (!Array.isArray(body.tools)) throw new InferenceValidationError('tools must be an array');
    totalChars += JSON.stringify(body.tools).length;
  }

  if (totalChars > MAX_PAYLOAD_CHARS) {
    throw new InferenceValidationError('request messages and tools are too large');
  }

  const stream = body.stream === true;

  const rawMax = body.max_completion_tokens ?? body.max_tokens;
  let requestedMaxTokens = null;
  if (rawMax !== undefined && rawMax !== null) {
    if (!Number.isInteger(rawMax) || rawMax < 1 || rawMax > MAX_CONTEXT_LENGTH) {
      throw new InferenceValidationError(`max_tokens must be an integer between 1 and ${MAX_CONTEXT_LENGTH}`);
    }
    requestedMaxTokens = rawMax;
  }

  const payload = {
    model: target.modelId,
    messages,
    stream,
  };

  if (stream) {
    payload.stream_options = { include_usage: true };
  }
  if (requestedMaxTokens !== null) {
    payload.max_tokens = requestedMaxTokens;
  }
  if (body.temperature !== undefined) {
    if (typeof body.temperature !== 'number' || !Number.isFinite(body.temperature) || body.temperature < 0 || body.temperature > 2) {
      throw new InferenceValidationError('temperature must be a number between 0 and 2');
    }
    payload.temperature = body.temperature;
  }
  if (body.top_p !== undefined) {
    if (typeof body.top_p !== 'number' || !Number.isFinite(body.top_p) || body.top_p <= 0 || body.top_p > 1) {
      throw new InferenceValidationError('top_p must be a number in (0, 1]');
    }
    payload.top_p = body.top_p;
  }
  if (body.presence_penalty !== undefined) {
    if (typeof body.presence_penalty !== 'number' || !Number.isFinite(body.presence_penalty) || body.presence_penalty < -2 || body.presence_penalty > 2) {
      throw new InferenceValidationError('presence_penalty must be between -2 and 2');
    }
    payload.presence_penalty = body.presence_penalty;
  }
  if (body.frequency_penalty !== undefined) {
    if (typeof body.frequency_penalty !== 'number' || !Number.isFinite(body.frequency_penalty) || body.frequency_penalty < -2 || body.frequency_penalty > 2) {
      throw new InferenceValidationError('frequency_penalty must be between -2 and 2');
    }
    payload.frequency_penalty = body.frequency_penalty;
  }
  if (body.seed !== undefined) {
    if (!Number.isInteger(body.seed)) throw new InferenceValidationError('seed must be an integer');
    payload.seed = body.seed;
  }
  if (body.stop !== undefined) {
    if (typeof body.stop === 'string') {
      payload.stop = body.stop.slice(0, 256);
    } else if (Array.isArray(body.stop) && body.stop.length <= 8 && body.stop.every((s) => typeof s === 'string')) {
      payload.stop = body.stop.map((s) => s.slice(0, 256));
    } else {
      throw new InferenceValidationError('stop must be a string or array of up to 8 strings');
    }
  }
  if (body.response_format !== undefined) {
    if (!body.response_format || typeof body.response_format !== 'object' || Array.isArray(body.response_format)) {
      throw new InferenceValidationError('response_format must be an object');
    }
    payload.response_format = body.response_format;
  }
  if (body.tools !== undefined) {
    payload.tools = body.tools;
  }
  if (body.tool_choice !== undefined) {
    payload.tool_choice = body.tool_choice;
  }

  // Conservative upper-bound prompt token estimate (1 token is ~3-4 chars in English;
  // / 2 + per-message framing overhead safely covers dense/non-ASCII text).
  const estimatedPromptTokens = Math.ceil(totalChars / 2) + messages.length * 8 + 64;

  return {
    modelId: target.modelId,
    providerId: target.providerId,
    stream,
    requestedMaxTokens,
    estimatedPromptTokens,
    payload,
  };
}

/**
 * Computes the escrow reservation (in USD micros) and effective max_tokens for a
 * request routed to a specific provider's inference offer.
 */
export function calculateReservation(reqSpec, offer) {
  const maxPromptTokens = Math.min(reqSpec.estimatedPromptTokens, offer.contextLength);
  const effectiveMaxTokens = Math.min(
    reqSpec.requestedMaxTokens ?? offer.maxOutputTokens,
    offer.maxOutputTokens,
    offer.contextLength,
  );
  const rawMicros = Math.ceil(
    maxPromptTokens * offer.pricing.inputPerMillion
    + effectiveMaxTokens * offer.pricing.outputPerMillion,
  );
  const reservedMicros = Math.max(1, rawMicros);
  return {
    maxPromptTokens,
    effectiveMaxTokens,
    reservedMicros,
  };
}

/**
 * Computes the final settled cost (in USD micros) from reported usage while
 * bounding both prompt and completion tokens against verifiable limits so a
 * dishonest provider cannot inflate usage to drain a renter's reservation.
 */
export function calculateSettlement({
  reportedPromptTokens,
  reportedCompletionTokens,
  outputChars,
  maxPromptTokens,
  effectiveMaxTokens,
  pricing,
  reservedMicros,
}) {
  const safeOutputChars = Math.max(0, Number.isFinite(outputChars) ? outputChars : 0);
  // Plausible upper bound on completion tokens given the actual characters delivered.
  const plausibleMaxCompletion = safeOutputChars === 0
    ? 0
    : Math.min(effectiveMaxTokens, Math.max(1, Math.ceil(safeOutputChars / 1.5) + 32));

  let promptTokens;
  if (Number.isInteger(reportedPromptTokens) && reportedPromptTokens >= 0) {
    promptTokens = Math.min(reportedPromptTokens, maxPromptTokens);
  } else {
    promptTokens = Math.min(Math.max(1, Math.ceil(maxPromptTokens / 2)), maxPromptTokens);
  }

  let completionTokens;
  if (Number.isInteger(reportedCompletionTokens) && reportedCompletionTokens >= 0) {
    completionTokens = Math.min(reportedCompletionTokens, plausibleMaxCompletion);
  } else {
    completionTokens = safeOutputChars === 0
      ? 0
      : Math.min(effectiveMaxTokens, Math.max(1, Math.ceil(safeOutputChars / 4)));
  }

  const rawMicros = Math.round(
    promptTokens * pricing.inputPerMillion
    + completionTokens * pricing.outputPerMillion,
  );
  const billedMicros = Math.min(
    reservedMicros,
    Math.max(promptTokens + completionTokens > 0 ? 1 : 0, rawMicros),
  );

  return {
    promptTokens,
    completionTokens,
    billedMicros,
  };
}

/**
 * Selects the best eligible online provider offering `modelId` (or checks a
 * specific `providerId` when requested).
 */
export function pickInferenceProvider(candidates, { modelId, providerId = null }) {
  const needle = modelId.toLowerCase();
  const eligible = candidates.filter((c) => {
    if (c.quarantined || !c.inference) return false;
    if (providerId && c.id !== providerId) return false;
    if (c.inference.modelId.toLowerCase() !== needle) return false;
    if (c.activeInferenceCount >= c.inference.maxConcurrent) return false;
    return true;
  });

  if (eligible.length === 0) return null;

  eligible.sort((a, b) => {
    const tierDiff = (TIER_RANK[b.tier] ?? 0) - (TIER_RANK[a.tier] ?? 0);
    if (tierDiff !== 0) return tierDiff;
    const priceA = a.inference.pricing.inputPerMillion + a.inference.pricing.outputPerMillion;
    const priceB = b.inference.pricing.inputPerMillion + b.inference.pricing.outputPerMillion;
    if (priceA !== priceB) return priceA - priceB;
    if (b.trustScore !== a.trustScore) return b.trustScore - a.trustScore;
    if (a.activeInferenceCount !== b.activeInferenceCount) return a.activeInferenceCount - b.activeInferenceCount;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return eligible[0];
}

/**
 * Aggregates all currently online providers' offered models into an OpenAI
 * /v1/models list payload.
 */
export function aggregatePublicModels(providers) {
  const byKey = new Map();
  for (const p of providers) {
    if (!p.inference || p.status === 'offline') continue;
    const inf = p.inference;
    const key = inf.modelId.toLowerCase();
    const existing = byKey.get(key);
    const providerEntry = {
      providerId: p.id,
      tier: p.tier,
      available: inf.available,
      contextLength: inf.contextLength,
      maxOutputTokens: inf.maxOutputTokens,
      quant: inf.quant,
      pricing: inf.pricing,
    };
    if (!existing) {
      byKey.set(key, {
        id: inf.modelId,
        object: 'model',
        created: Math.floor((p.lastSeen ?? Date.now()) / 1000),
        owned_by: 'volcore',
        volcore: {
          displayName: inf.displayName,
          quant: inf.quant,
          contextLength: inf.contextLength,
          maxOutputTokens: inf.maxOutputTokens,
          pricing: inf.pricing,
          providersOnline: 1,
          providersAvailable: inf.available ? 1 : 0,
          providers: [providerEntry],
        },
      });
    } else {
      existing.volcore.providersOnline += 1;
      if (inf.available) existing.volcore.providersAvailable += 1;
      existing.volcore.contextLength = Math.max(existing.volcore.contextLength, inf.contextLength);
      existing.volcore.maxOutputTokens = Math.max(existing.volcore.maxOutputTokens, inf.maxOutputTokens);
      // Advertise the lowest available price among online providers for this model.
      if (inf.pricing.inputPerMillion + inf.pricing.outputPerMillion
        < existing.volcore.pricing.inputPerMillion + existing.volcore.pricing.outputPerMillion) {
        existing.volcore.pricing = inf.pricing;
      }
      existing.volcore.providers.push(providerEntry);
    }
  }
  const data = [...byKey.values()].sort((a, b) => a.id.localeCompare(b.id));
  return { object: 'list', data };
}
