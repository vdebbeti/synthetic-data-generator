export type SpecStandard = 'SDTM' | 'ADaM';
export type SpecLanguage = 'SAS' | 'R' | 'Python' | 'SQL';
export type SpecProvider = 'OpenAI' | 'Claude' | 'Gemini';

export interface SpecRow {
  source: string;
  target: string;
  variable: string;
  label: string;
  type: string;
  length: string;
  logic: string;
}

export interface RoutingConfig {
  provider: SpecProvider;
  model: string;
  apiKey?: string;
  keyMode?: 'platform' | 'user';
}

export interface GenerationControls {
  parseTemperature: number;
  compileTemperature: number;
  repairTemperature: number;
  autoRepairRetries: number;
  maxOutputTokens: number;
}

export interface UserExtensions {
  skillsMarkdown: string;
  customValidationRules: string;
}

export interface SpecToCodeV2Request {
  specRows: SpecRow[];
  language: SpecLanguage;
  specType: SpecStandard;
  standardVersion: string;
  routing: RoutingConfig;
  controls: GenerationControls;
  userExtensions?: UserExtensions;
}

export type ValidationSeverity = 'error' | 'warning' | 'info';

export interface ValidationCheck {
  id: string;
  label: string;
  passed: boolean;
  severity: ValidationSeverity;
  detail: string;
}

export interface GoldenCaseResult {
  id: string;
  label: string;
  passed: boolean;
  applied: boolean;
  detail: string;
}

export interface ValidationReport {
  passed: boolean;
  score: number;
  summary: string;
  checks: ValidationCheck[];
  goldenCases: GoldenCaseResult[];
  missingVariables: string[];
  missingTargets: string[];
  warnings: string[];
}

export interface RepairAttempt {
  attempt: number;
  scoreBefore: number;
  scoreAfter: number;
  passedAfter: boolean;
  issuesAddressed: string[];
  usage?: TokenUsage;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd?: number | null;
}

export interface DomainGenerationMeta {
  targetDataset: string;
  variableCount: number;
  usage?: TokenUsage;
}

export interface SpecToCodeV2Meta {
  totalVariables: number;
  targetDatasets: string[];
  language: SpecLanguage;
  specType: SpecStandard;
  standardVersion: string;
  provider: SpecProvider;
  model: string;
  keyMode: 'platform' | 'user';
  controls: GenerationControls;
  userExtensions?: {
    skillsMarkdownProvided: boolean;
    customValidationRuleCount: number;
  };
  pipelineVersion: 'v2';
  repairAttempts: RepairAttempt[];
  repairsUsed: number;
  usage?: TokenUsage;
  domainGenerations?: DomainGenerationMeta[];
  maxOutputTokens: number;
  generatedAt: string;
}
