const AI_PROVIDERS = {
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    authType: 'google_header',
    defaultModel: 'gemini-3.8-flash',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    authType: 'bearer',
    defaultModel: 'google/gemini-2.5-flash',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    authType: 'bearer',
    defaultModel: 'gpt-4o-mini',
  },
  groq: {
    id: 'groq',
    label: 'Groq',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    authType: 'bearer',
    defaultModel: 'llama-3.3-70b-versatile',
  },
  custom: {
    id: 'custom',
    label: 'Custom / 9router / Ollama',
    defaultBaseUrl: '',
    authType: 'bearer',
    defaultModel: '',
  },
};

function validateProvider(provider) {
  const clean = typeof provider === 'string' ? provider.trim().toLowerCase() : '';
  return Object.prototype.hasOwnProperty.call(AI_PROVIDERS, clean) ? clean : 'gemini';
}

function validateModelId(model) {
  const value = typeof model === 'string' ? model.trim() : '';
  if (!value) {
    return { valid: false, value: '', error: 'ID model AI wajib diisi.' };
  }
  if (value.length < 2 || value.length > 120) {
    return { valid: false, value: '', error: 'Panjang ID model AI harus 2 hingga 120 karakter.' };
  }
  if (value.includes('..') || /[\s?#%]/.test(value)) {
    return { valid: false, value: '', error: 'ID model AI mengandung karakter yang tidak diizinkan.' };
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{1,119}$/.test(value)) {
    return { valid: false, value: '', error: 'Format ID model AI tidak valid.' };
  }
  return { valid: true, value, error: null };
}

function validateCustomBaseUrl(rawUrl) {
  const value = typeof rawUrl === 'string' ? rawUrl.trim().replace(/\/+$/, '') : '';
  if (!value) {
    return { valid: true, value: '', error: null };
  }
  let parsed;
  try {
    parsed = new URL(value);
  } catch (_) {
    return { valid: false, value: '', error: 'Format Base URL tidak valid (gunakan http:// atau https://).' };
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { valid: false, value: '', error: 'Base URL harus menggunakan protokol http atau https.' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, value: '', error: 'Base URL tidak boleh menyertakan kredensial user/password.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (host === '169.254.169.254' || host === 'metadata.google.internal') {
    return { valid: false, value: '', error: 'Alamat metadata cloud tidak diizinkan.' };
  }
  return { valid: true, value: `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, ''), error: null };
}

function resolveEffectiveBaseUrl(provider, baseUrl) {
  const meta = AI_PROVIDERS[validateProvider(provider)];
  const trimmed = typeof baseUrl === 'string' ? baseUrl.trim().replace(/\/+$/, '') : '';
  return trimmed || meta.defaultBaseUrl;
}

function scoreGeminiModel(modelId) {
  const lower = modelId.toLowerCase();
  let score = 0;
  if (lower.includes('gemini-3.8')) score += 600;
  else if (lower.includes('gemini-3')) score += 500;
  else if (lower.includes('gemini-2.5')) score += 350;
  else if (lower.includes('gemini-2.0')) score += 250;
  else if (lower.includes('gemini-1.5')) score += 150;

  if (lower.includes('flash-lite')) score += 70;
  else if (lower.includes('flash')) score += 90;
  else if (lower.includes('pro')) score += 80;

  if (lower.includes('latest')) score += 15;
  if (/(tts|image|audio|vision|robotics|computer-use|exp|preview)/i.test(lower)) score -= 120;
  return score;
}

function scoreOpenAiModel(modelId) {
  const lower = modelId.toLowerCase();
  let score = 0;
  if (/(gemini|gpt-4o|gpt-4\.1|claude|llama-3|deepseek|qwen)/i.test(lower)) score += 100;
  if (/(flash|mini|versatile)/i.test(lower)) score += 30;
  if (/(embed|whisper|tts|dall-e|moderation|realtime|audio)/i.test(lower)) score -= 200;
  return score;
}

function extractFirstJsonObject(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  const trimmed = rawText.trim();
  try {
    return JSON.parse(trimmed);
  } catch (_) {
    const fenced = trimmed.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '');
    try {
      return JSON.parse(fenced);
    } catch (_) {
      const start = fenced.indexOf('{');
      const end = fenced.lastIndexOf('}');
      if (start !== -1 && end > start) {
        try {
          return JSON.parse(fenced.slice(start, end + 1));
        } catch (_) {
          return null;
        }
      }
      return null;
    }
  }
}

async function discoverProviderModels({ provider, apiKey, baseUrl }) {
  const canonicalProvider = validateProvider(provider);
  const meta = AI_PROVIDERS[canonicalProvider];
  const effectiveBaseUrl = resolveEffectiveBaseUrl(canonicalProvider, baseUrl);
  const start = Date.now();

  if (!apiKey || !String(apiKey).trim()) {
    return {
      connected: false,
      provider: canonicalProvider,
      models: [],
      total: 0,
      recommended_model: null,
      latency_ms: 0,
      status_code: 400,
      message: 'API Key belum diisi atau tersimpan.',
    };
  }

  if (canonicalProvider === 'custom' && !effectiveBaseUrl) {
    return {
      connected: false,
      provider: canonicalProvider,
      models: [],
      total: 0,
      recommended_model: null,
      latency_ms: 0,
      status_code: 400,
      message: 'Isi Base URL untuk provider Custom / 9router terlebih dahulu.',
    };
  }

  try {
    if (canonicalProvider === 'gemini') {
      const resp = await fetch(`${effectiveBaseUrl}/models?pageSize=100`, {
        method: 'GET',
        headers: { 'x-goog-api-key': String(apiKey).trim() },
        signal: AbortSignal.timeout(12000),
      });
      const latencyMs = Date.now() - start;
      if (!resp.ok) {
        const errJson = await resp.json().catch(() => ({}));
        return {
          connected: false,
          provider: canonicalProvider,
          models: [],
          total: 0,
          recommended_model: null,
          latency_ms: latencyMs,
          status_code: resp.status,
          message: errJson?.error?.message || `Gagal memuat daftar model Gemini (HTTP ${resp.status}).`,
        };
      }

      const json = await resp.json();
      const rawModels = Array.isArray(json?.models) ? json.models : [];
      const models = rawModels
        .filter(
          (m) =>
            m?.name &&
            Array.isArray(m.supportedGenerationMethods) &&
            m.supportedGenerationMethods.includes('generateContent')
        )
        .map((m) => {
          const id = String(m.name).replace(/^models\//i, '');
          return {
            id,
            display_name: String(m.displayName || id),
            description: m.description ? String(m.description).slice(0, 140) : '',
            input_token_limit: Number(m.inputTokenLimit || 0) || null,
            output_token_limit: Number(m.outputTokenLimit || 0) || null,
            _score: scoreGeminiModel(id),
          };
        })
        .sort((a, b) => b._score - a._score || a.id.localeCompare(b.id))
        .slice(0, 150)
        .map(({ _score, ...rest }, idx) => ({
          ...rest,
          recommended: idx === 0,
        }));

      const recommendedModel = models[0]?.id || meta.defaultModel;
      return {
        connected: true,
        provider: canonicalProvider,
        models,
        total: models.length,
        recommended_model: recommendedModel,
        latency_ms: latencyMs,
        status_code: resp.status,
        message: models.length
          ? `${models.length} model ${meta.label} terdeteksi & siap dipilih.`
          : 'API Key terhubung, tetapi tidak ada model generateContent yang tersedia.',
      };
    }

    const resp = await fetch(`${effectiveBaseUrl}/models`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${String(apiKey).trim()}` },
      signal: AbortSignal.timeout(12000),
    });
    const latencyMs = Date.now() - start;
    if (!resp.ok) {
      const errJson = await resp.json().catch(() => ({}));
      return {
        connected: false,
        provider: canonicalProvider,
        models: [],
        total: 0,
        recommended_model: null,
        latency_ms: latencyMs,
        status_code: resp.status,
        message: errJson?.error?.message || `Gagal memuat daftar model ${meta.label} (HTTP ${resp.status}).`,
      };
    }

    const json = await resp.json();
    const rawModels = Array.isArray(json?.data) ? json.data : (Array.isArray(json) ? json : []);
    const models = rawModels
      .filter((m) => m?.id)
      .map((m) => {
        const id = String(m.id);
        return {
          id,
          display_name: String(m.name || m.display_name || id),
          description: m.description ? String(m.description).slice(0, 140) : '',
          input_token_limit: Number(m.context_length || m.top_provider?.context_length || 0) || null,
          output_token_limit: Number(m.top_provider?.max_completion_tokens || 0) || null,
          _score: scoreOpenAiModel(id),
        };
      })
      .sort((a, b) => b._score - a._score || a.id.localeCompare(b.id))
      .slice(0, 150)
      .map(({ _score, ...rest }, idx) => ({
        ...rest,
        recommended: idx === 0,
      }));

    const recommendedModel = models[0]?.id || meta.defaultModel || '';
    return {
      connected: true,
      provider: canonicalProvider,
      models,
      total: models.length,
      recommended_model: recommendedModel,
      latency_ms: latencyMs,
      status_code: resp.status,
      message: models.length
        ? `${models.length} model ${meta.label} terdeteksi & siap dipilih.`
        : `Terhubung ke ${meta.label}, tetapi daftar model kosong.`,
    };
  } catch (err) {
    return {
      connected: false,
      provider: canonicalProvider,
      models: [],
      total: 0,
      recommended_model: null,
      latency_ms: Date.now() - start,
      status_code: 0,
      message: `Gagal menjangkau ${meta.label}: ${err.message}`,
    };
  }
}

async function generateProviderJson({ provider, apiKey, model, baseUrl, prompt, timeoutMs = 20000 }) {
  const canonicalProvider = validateProvider(provider);
  const meta = AI_PROVIDERS[canonicalProvider];
  const effectiveBaseUrl = resolveEffectiveBaseUrl(canonicalProvider, baseUrl);
  const effectiveModel = (model && String(model).trim()) || meta.defaultModel;
  const start = Date.now();

  if (!apiKey || !effectiveBaseUrl || !effectiveModel) {
    return {
      ok: false,
      status: 400,
      text: '',
      parsedJson: null,
      errorMessage: 'Konfigurasi provider/model/key AI belum lengkap.',
      latencyMs: 0,
    };
  }

  try {
    if (canonicalProvider === 'gemini') {
      const resp = await fetch(
        `${effectiveBaseUrl}/models/${encodeURIComponent(effectiveModel)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': String(apiKey).trim(),
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json' },
          }),
          signal: AbortSignal.timeout(timeoutMs),
        }
      );
      const latencyMs = Date.now() - start;
      if (!resp.ok) {
        const errJson = await resp.json().catch(() => ({}));
        return {
          ok: false,
          status: resp.status,
          text: '',
          parsedJson: null,
          errorMessage: errJson?.error?.message || `HTTP ${resp.status}`,
          latencyMs,
        };
      }
      const json = await resp.json();
      const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      return {
        ok: true,
        status: resp.status,
        text: rawText,
        parsedJson: extractFirstJsonObject(rawText),
        errorMessage: null,
        latencyMs,
      };
    }

    const resp = await fetch(`${effectiveBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${String(apiKey).trim()}`,
      },
      body: JSON.stringify({
        model: effectiveModel,
        messages: [{ role: 'user', content: prompt }],
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const latencyMs = Date.now() - start;
    if (!resp.ok) {
      const errJson = await resp.json().catch(() => ({}));
      return {
        ok: false,
        status: resp.status,
        text: '',
        parsedJson: null,
        errorMessage: errJson?.error?.message || `HTTP ${resp.status}`,
        latencyMs,
      };
    }
    const json = await resp.json();
    const rawText = json?.choices?.[0]?.message?.content || '';
    return {
      ok: true,
      status: resp.status,
      text: rawText,
      parsedJson: extractFirstJsonObject(rawText),
      errorMessage: null,
      latencyMs,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      text: '',
      parsedJson: null,
      errorMessage: err.message,
      latencyMs: Date.now() - start,
    };
  }
}

async function testProviderConnection({ provider, apiKey, model, baseUrl }) {
  const canonicalProvider = validateProvider(provider);
  const meta = AI_PROVIDERS[canonicalProvider];
  const effectiveBaseUrl = resolveEffectiveBaseUrl(canonicalProvider, baseUrl);
  const effectiveModel = (model && String(model).trim()) || meta.defaultModel;
  const start = Date.now();

  if (!apiKey || !String(apiKey).trim()) {
    return {
      connected: false,
      provider: canonicalProvider,
      model: effectiveModel,
      latency_ms: 0,
      status_code: 400,
      message: 'Belum ada API Key yang dimasukkan atau tersimpan.',
    };
  }

  if (canonicalProvider === 'custom' && !effectiveBaseUrl) {
    return {
      connected: false,
      provider: canonicalProvider,
      model: effectiveModel,
      latency_ms: 0,
      status_code: 400,
      message: 'Isi Base URL Custom / 9router terlebih dahulu.',
    };
  }

  try {
    if (canonicalProvider === 'gemini') {
      const resp = await fetch(
        `${effectiveBaseUrl}/models/${encodeURIComponent(effectiveModel)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': String(apiKey).trim(),
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: 'Balas dengan satu kata: OK' }] }],
          }),
          signal: AbortSignal.timeout(10000),
        }
      );
      const latencyMs = Date.now() - start;
      if (!resp.ok) {
        const errJson = await resp.json().catch(() => ({}));
        return {
          connected: false,
          provider: canonicalProvider,
          model: effectiveModel,
          latency_ms: latencyMs,
          status_code: resp.status,
          message: `Koneksi ${meta.label} ditolak (${resp.status}): ${errJson?.error?.message || `HTTP ${resp.status}`}`,
        };
      }
      return {
        connected: true,
        provider: canonicalProvider,
        model: effectiveModel,
        latency_ms: latencyMs,
        status_code: resp.status,
        message: `Koneksi ${meta.label} (${effectiveModel}) aktif & siap digunakan.`,
      };
    }

    const resp = await fetch(`${effectiveBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${String(apiKey).trim()}`,
      },
      body: JSON.stringify({
        model: effectiveModel,
        messages: [{ role: 'user', content: 'Balas dengan satu kata: OK' }],
        max_tokens: 8,
      }),
      signal: AbortSignal.timeout(10000),
    });
    const latencyMs = Date.now() - start;
    if (!resp.ok) {
      const errJson = await resp.json().catch(() => ({}));
      return {
        connected: false,
        provider: canonicalProvider,
        model: effectiveModel,
        latency_ms: latencyMs,
        status_code: resp.status,
        message: `Koneksi ${meta.label} ditolak (${resp.status}): ${errJson?.error?.message || `HTTP ${resp.status}`}`,
      };
    }
    return {
      connected: true,
      provider: canonicalProvider,
      model: effectiveModel,
      latency_ms: latencyMs,
      status_code: resp.status,
      message: `Koneksi ${meta.label} (${effectiveModel}) aktif & siap digunakan.`,
    };
  } catch (err) {
    return {
      connected: false,
      provider: canonicalProvider,
      model: effectiveModel,
      latency_ms: Date.now() - start,
      status_code: 0,
      message: `Gagal menjangkau server ${meta.label}: ${err.message}`,
    };
  }
}

module.exports = {
  AI_PROVIDERS,
  validateProvider,
  validateModelId,
  validateCustomBaseUrl,
  discoverProviderModels,
  generateProviderJson,
  testProviderConnection,
};
