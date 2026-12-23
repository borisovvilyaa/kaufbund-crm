export default () => {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  return {
    nodeEnv,
    port: parseInt(process.env.PORT ?? '3000', 10),
    host: process.env.HOST ?? '127.0.0.1',
    apiPrefix: process.env.API_PREFIX ?? 'api',
    ollama: {
      baseUrl: process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434',
      model: process.env.OLLAMA_MODEL ?? 'qwen3.5:9b',
      timeoutMs: parseInt(process.env.OLLAMA_TIMEOUT_MS ?? '60000', 10),
    },
    ai: { provider: process.env.AI_PROVIDER ?? 'ollama' },
    aiPlatformV2: {
      // Opt-in until the additive V2 schema has been applied in a target
      // environment. Prevents workers polling tables that are not installed.
      enabled: process.env.AI_PLATFORM_V2_ENABLED === 'true',
      productionAllowed:
        process.env.AI_PLATFORM_V2_PRODUCTION_ALLOWED === 'true',
      retentionApproved: process.env.AI_V2_RETENTION_APPROVED === 'true',
      providerControlsVerified: process.env.AI_V2_PROVIDER_CONTROLS_VERIFIED === 'true',
      retentionWorkerEnabled: process.env.AI_V2_RETENTION_WORKER_ENABLED === 'true',
      gateBEnabled: process.env.AI_PLATFORM_V2_GATE_B_ENABLED === 'true',
      privateBetaEnabled: process.env.AI_V2_PRIVATE_BETA_ENABLED === 'true',
      privateBetaUserIds: (process.env.AI_V2_PRIVATE_BETA_USER_IDS ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
      provider: process.env.AI_V2_PROVIDER ?? 'openai',
      parallelReads: parseInt(process.env.AI_V2_PARALLEL_READS ?? '3', 10) || 1,
      providerTimeoutMs: parseInt(process.env.AI_V2_PROVIDER_TIMEOUT_MS ?? '45000', 10),
      agentTimeoutMs: parseInt(process.env.AI_V2_AGENT_TIMEOUT_MS ?? '120000', 10),
      maxToolCalls: parseInt(process.env.AI_V2_MAX_TOOL_CALLS ?? '5', 10),
      maxOutputTokens: parseInt(process.env.AI_V2_MAX_OUTPUT_TOKENS ?? '900', 10),
      maxInputTokens: parseInt(process.env.AI_V2_MAX_INPUT_TOKENS ?? '12000', 10),
      maxTaskRetries: parseInt(process.env.AI_V2_MAX_TASK_RETRIES ?? '2', 10),
      maxInputChars: parseInt(process.env.AI_V2_MAX_INPUT_CHARS ?? '24000', 10),
      maxEstimatedCostUsd: process.env.AI_V2_MAX_ESTIMATED_COST_USD ? Number(process.env.AI_V2_MAX_ESTIMATED_COST_USD) : null,
      inputCostPerMillionTokens: process.env.AI_V2_INPUT_COST_PER_MILLION ? Number(process.env.AI_V2_INPUT_COST_PER_MILLION) : null,
      outputCostPerMillionTokens: process.env.AI_V2_OUTPUT_COST_PER_MILLION ? Number(process.env.AI_V2_OUTPUT_COST_PER_MILLION) : null,
      // Real business egress requires the approved retention policy and an
      // explicit outbound-data switch. Provider account controls are verified
      // separately before production activation.
      externalProviderPayloadsAllowed:
        process.env.AI_V2_OPENAI_BUSINESS_DATA_ENABLED === 'true' &&
        process.env.AI_V2_RETENTION_APPROVED === 'true' &&
        process.env.AI_V2_PROVIDER_CONTROLS_VERIFIED === 'true',
      isolatedSyntheticBetaEgress:
        nodeEnv === 'test' &&
        process.env.AI_V2_ISOLATED_BETA === '1' &&
        process.env.DATABASE_URL ===
          'postgresql://ai_v2_private_beta:ai_v2_private_beta_only@127.0.0.1:55433/ai_v2_private_beta?schema=public',
    },
    openai: {
      apiKey: process.env.OPENAI_API_KEY ?? '',
      v2Model: process.env.AI_V2_OPENAI_MODEL ?? process.env.OPENAI_MODEL ?? '',
    },
    databaseUrl: process.env.DATABASE_URL,
    jwt: {
      secret: process.env.JWT_SECRET ?? 'dev-secret-change-me',
      expiresIn: process.env.JWT_EXPIRES_IN ?? '8h',
    },
    corsOrigins: (
      process.env.CORS_ORIGINS ??
      (nodeEnv === 'production'
        ? 'https://admin.example.invalid'
        : 'http://localhost:3000,http://localhost:3001,http://localhost:3002,http://localhost:5173')
    )
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    defaultCurrency: (process.env.DEFAULT_CURRENCY ?? 'USD').toUpperCase(),
    maxPercentDiscount: parseFloat(process.env.MAX_PERCENT_DISCOUNT ?? '100'),
    maxFixedDiscount: parseFloat(process.env.MAX_FIXED_DISCOUNT ?? '10000'),
    bodyLimit: process.env.BODY_LIMIT ?? '1mb',
    throttle: {
      ttl: parseInt(process.env.THROTTLE_TTL_MS ?? '60000', 10),
      limit: parseInt(process.env.THROTTLE_LIMIT ?? '120', 10),
    },
    company: {
      name: process.env.COMPANY_NAME ?? 'CRM',
      address:
        process.env.COMPANY_ADDRESS ??
        'Premium Hookahs & Accessories — Wholesale / Retail',
      phone: process.env.COMPANY_PHONE ?? '',
    },
    s3: {
      endpoint: process.env.S3_ENDPOINT?.trim() || undefined,
      region: process.env.S3_REGION ?? 'us-east-1',
      accessKeyId: process.env.S3_ACCESS_KEY_ID ?? '',
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? '',
      bucket: process.env.S3_BUCKET ?? 'kaufbund-local-media',
      forcePathStyle:
        process.env.S3_FORCE_PATH_STYLE === 'true' ||
        process.env.S3_FORCE_PATH_STYLE === '1',
    },
    cdnBaseUrl: (process.env.CDN_BASE_URL ?? '').replace(/\/$/, ''),
  };
};
