import { MonitorCheck, Severity } from '../../generated/prisma/client';

export const AI_PROVIDER = Symbol('AI_PROVIDER');
export const ANALYSIS_QUEUE = 'incident-analysis';

export type AnalysisInput = {
  monitorName: string;
  hostname: string;
  failureCount: number;
  checks: Pick<
    MonitorCheck,
    'checkedAt' | 'statusCode' | 'responseTimeMs' | 'success' | 'errorType'
  >[];
};

export interface AiProvider {
  readonly enabled: boolean;
  readonly name: string;
  readonly model: string;
  analyze(input: AnalysisInput): Promise<unknown>;
}

function isText(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length <= 1500 && value.trim().length > 0
  );
}

function isList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= 10 &&
    value.every(isText)
  );
}

export function validateAnalysis(value: unknown) {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 4)
    throw new Error('Invalid analysis');
  const { summary, severity, possibleCauses, investigationSteps } =
    value as Record<string, unknown>;
  if (
    !isText(summary) ||
    !Object.values(Severity).includes(severity as Severity) ||
    !isList(possibleCauses) ||
    !isList(investigationSteps)
  )
    throw new Error('Invalid analysis');
  return {
    summary,
    severity: severity as Severity,
    possibleCauses,
    investigationSteps,
  };
}
