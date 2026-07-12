// ============================================================
// SYNTHETIC DATA GENERATOR — SHARED TYPES
// ============================================================
import type { DispositionStatus } from './goldenRules';

export type DomainKind =
  | 'demographics'
  | 'eligibility'
  | 'disposition'
  | 'exposure'
  | 'visit'
  | 'other';

export interface EcrfVariable {
  name: string;
  label?: string;
  type?: string;       // raw spec type text (Char / Num / text / date ...)
  length?: string;
  codelist?: string;   // pipe / comma separated values, or "Y/N"
  required?: string;
  notes?: string;
}

export interface EcrfDomain {
  name: string;          // short dataset name for SAS (e.g. EX, VS, DM)
  crfPage: string;       // full CRF page title
  kind: DomainKind;      // classified domain kind (drives golden-rule behavior)
  variables: EcrfVariable[];
}

export interface EcrfSpec {
  version: 'eCRFSpec.v0.1';
  sourceFile: string;
  studyName: string;
  domains: EcrfDomain[];
}

export interface ImportMessage {
  severity: 'error' | 'warning' | 'info';
  message: string;
}

export interface EcrfImportResult {
  spec: EcrfSpec;
  domains: EcrfDomain[];
  messages: ImportMessage[];
}

// ── Domain classification ──────────────────────────────────
// Deterministic, keyword-based. Drives which golden rules apply
// (e.g. screen failures are excluded from exposure/visit domains).
const KIND_PATTERNS: { kind: DomainKind; patterns: RegExp[] }[] = [
  { kind: 'exposure', patterns: [/\bex\b/i, /dos/i, /\bdrug\b/i, /exposure/i, /medication/i, /treatment\s*admin/i, /\bia\b/i] },
  { kind: 'eligibility', patterns: [/\bie\b/i, /eligib/i, /inclusion/i, /exclusion/i, /screen(?!.*fail)/i] },
  { kind: 'disposition', patterns: [/\bds\b/i, /disposition/i, /completion/i, /discontinu/i, /end\s*of\s*(study|treatment)/i, /withdraw/i] },
  { kind: 'demographics', patterns: [/\bdm\b/i, /demograph/i, /\bsid\b/i, /subject\s*info/i, /enroll/i, /randomi/i, /consent/i] },
  { kind: 'visit', patterns: [/\bvs\b/i, /vital/i, /\blb\b/i, /\blab/i, /\bae\b/i, /adverse/i, /\beg\b/i, /ecg/i, /efficacy/i, /assess/i, /\bpe\b/i, /physical\s*exam/i, /\bcm\b/i, /concomitant/i, /\bqs\b/i, /question/i] },
];

export function classifyDomain(datasetName: string, crfPage: string): DomainKind {
  const hay = `${datasetName} ${crfPage}`;
  for (const { kind, patterns } of KIND_PATTERNS) {
    if (patterns.some(p => p.test(hay))) return kind;
  }
  return 'other';
}

export type { DispositionStatus };
