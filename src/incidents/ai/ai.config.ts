import { registerAs } from '@nestjs/config';

export const aiConfig = registerAs('incidentAi', () => {
  const timeout = Number(process.env.AI_TIMEOUT_MS);
  const retries = Number(process.env.AI_MAX_RETRIES?.trim() || '1');
  const key = process.env.GROQ_API_KEY?.trim();
  const model = process.env.GROQ_MODEL?.trim();
  return {
    enabled: process.env.AI_ENABLED === 'true' && !!key && !!model,
    key,
    model: model || '',
    maxRetries:
      Number.isInteger(retries) && retries >= 0 ? Math.min(retries, 3) : 1,
    timeoutMs:
      Number.isInteger(timeout) && timeout > 0 && timeout <= 60000
        ? timeout
        : 15000,
  };
});
