import { RULES } from './goldenRules';
import type { SdtmDesignerState, SdtmDomainDesign, SdtmVariable } from './sdtmReference';

export type SyntheticReviewSeverity = 'error' | 'warning' | 'info';

export interface SyntheticReviewCheck {
  id: string;
  label: string;
  passed: boolean;
  severity: SyntheticReviewSeverity;
  detail: string;
}

export interface SyntheticGoldenCaseResult {
  id: string;
  label: string;
  applied: boolean;
  passed: boolean;
  detail: string;
}

export interface SyntheticGeneratedCodeReview {
  confidenceScore: number;
  confidenceLabel: 'High' | 'Medium' | 'Low';
  checks: SyntheticReviewCheck[];
  goldenCases: SyntheticGoldenCaseResult[];
  summary: string;
}

interface ReviewArtifact {
  id: string;
  label: string;
  language: string;
  purpose: string;
  code: string;
  warnings?: string[];
  reviewNotes?: string[];
}

interface ReviewParams {
  artifacts: ReviewArtifact[];
  designer: SdtmDesignerState;
  compilerRequest?: unknown;
}

function normalize(value: unknown) {
  return String(value || '').toUpperCase();
}

function compact(value: unknown) {
  return normalize(value).replace(/[^A-Z0-9]/g, '');
}

function unique(values: string[]) {
  return Array.from(new Set(values.map(value => value.trim()).filter(Boolean)));
}

function wordPresent(code: string, token: string) {
  if (!token) return false;
  return new RegExp(`(^|[^A-Z0-9_])${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Z0-9_]|$)`, 'i').test(code);
}

function addCheck(
  checks: SyntheticReviewCheck[],
  id: string,
  label: string,
  passed: boolean,
  severity: SyntheticReviewSeverity,
  detail: string,
) {
  checks.push({ id, label, passed, severity, detail });
}

function expectedDomains(designer: SdtmDesignerState) {
  return designer.domains.map(domain => domain.domain.toUpperCase());
}

function expectedVariables(designer: SdtmDesignerState) {
  return designer.domains.flatMap(domain => domain.variables.map(variable => ({
    ...variable,
    domain: domain.domain.toUpperCase(),
    name: variable.name.toUpperCase(),
  })));
}

function expectedRequiredVariables(designer: SdtmDesignerState) {
  return expectedVariables(designer).filter(variable => variable.core === 'Req');
}

function expectedLabels(variables: Array<SdtmVariable & { domain: string }>) {
  return variables.filter(variable => variable.label.trim().length > 0);
}

function allCode(artifacts: ReviewArtifact[]) {
  return artifacts.map(artifact => artifact.code || '').join('\n\n');
}

function languageBleed(artifact: ReviewArtifact) {
  const code = artifact.code || '';
  const language = normalize(artifact.language);
  const findings: string[] = [];
  if (language === 'SAS') {
    if (/\blibrary\s*\(|\bmutate\s*\(|\bselect\s*\(|<-|%>%|dplyr::/i.test(code)) findings.push('R/tidyverse syntax');
    if (/\bimport\s+pandas\b|\bpd\.|\.to_csv\s*\(|def\s+\w+\s*\(/i.test(code)) findings.push('Python syntax');
    if (/\bSELECT\s+.+\bFROM\b/i.test(code) && !/\bPROC\s+SQL\b/i.test(code)) findings.push('standalone SQL without PROC SQL');
  }
  if (language === 'R') {
    if (/\bDATA\s+\w+\s*;|\bPROC\s+\w+|\bRUN\s*;|\bLIBNAME\b/i.test(code)) findings.push('SAS syntax');
    if (/\bimport\s+pandas\b|\bpd\.|\.to_csv\s*\(|def\s+\w+\s*\(/i.test(code)) findings.push('Python syntax');
  }
  return findings;
}

function hasConditional(code: string, language: string) {
  const lang = normalize(language);
  if (lang === 'SAS') return /\bIF\b|\bTHEN\b|\bELSE\b|\bSELECT\b|\bWHEN\b/i.test(code);
  if (lang === 'R') return /case_when|if_else|ifelse|\bif\s*\(/i.test(code);
  return /\bif\b|\bcase\b|\bwhen\b|\bwhere\b/i.test(code);
}

function runGoldenCases(artifacts: ReviewArtifact[], designer: SdtmDesignerState): SyntheticGoldenCaseResult[] {
  const code = allCode(artifacts);
  const upper = normalize(code);
  const variables = expectedVariables(designer);
  const domainNames = expectedDomains(designer);
  const hasDomain = (domain: string) => domainNames.includes(domain) || wordPresent(upper, domain);
  const hasAny = (tokens: string[]) => tokens.some(token => wordPresent(upper, token) || upper.includes(token));
  const anyConditional = artifacts.some(artifact => hasConditional(artifact.code, artifact.language));
  const results: SyntheticGoldenCaseResult[] = [];
  const add = (id: string, label: string, applied: boolean, passed: boolean, detail: string) => {
    results.push({ id, label, applied, passed: applied ? passed : true, detail });
  };

  add(
    'gr-disposition-screen-failure',
    'Screen-failure exclusion logic',
    hasDomain('DM') || hasDomain('DS') || hasDomain('EX'),
    hasAny(['SCREEN FAILURE', 'SCRNFAIL', 'DSDECOD']) && (!hasDomain('EX') || anyConditional),
    'Looks for screen-failure disposition handling and conditional exclusion from exposure or treatment records.',
  );

  add(
    'gr-discontinued-cutoff',
    'No records after discontinuation',
    hasAny(['DISCONTINUED', 'WITHDRAWN', 'RFENDTC', 'DSSTDTC']),
    hasAny(['RFENDTC', 'DSSTDTC']) && anyConditional,
    'Checks that discontinuation/end-date logic is visible when terminal disposition dates are in scope.',
  );

  add(
    'gr-subject-traceability',
    'Every record traces to a subject',
    variables.some(variable => variable.name === 'USUBJID') || hasAny(['USUBJID']),
    hasAny(['STUDYID', 'USUBJID']) && domainNames.every(domain => wordPresent(upper, domain)),
    'Checks for STUDYID/USUBJID and scoped domain references in generated mapping code.',
  );

  add(
    'gr-chronology-timing',
    'Chronology and timing variables',
    variables.some(variable => /DTC$|STDTC$|ENDTC$|DY$/.test(variable.name)),
    hasAny(['DTC', 'STDTC', 'ENDTC', 'RFSTDTC', 'RFENDTC', 'DY']) && anyConditional,
    'Looks for SDTM timing variables and visible conditional or derivation logic around dates.',
  );

  const codelistVariables = variables.filter(variable => variable.codelist);
  add(
    'gr-controlled-terminology',
    'Controlled terminology handling',
    codelistVariables.length > 0,
    codelistVariables.length === 0 || codelistVariables.slice(0, 12).some(variable => wordPresent(upper, variable.codelist) || wordPresent(upper, variable.name)),
    codelistVariables.length
      ? `Checks codelist-linked variables: ${codelistVariables.slice(0, 8).map(variable => variable.name).join(', ')}${codelistVariables.length > 8 ? '...' : ''}.`
      : 'No codelist metadata was present in the scoped SDTM handoff.',
  );

  const exposureVariables = variables.filter(variable => variable.domain === 'EX');
  add(
    'gr-exposure-enrollment',
    'Exposure requires enrollment',
    exposureVariables.length > 0,
    hasAny(['EXSTDTC', 'EXTRT', 'RFSTDTC', 'RFXSTDTC']) && anyConditional,
    'Checks that EX mapping has treatment timing fields and conditional logic tied to enrollment/treatment status.',
  );

  add(
    'gr-rulebook-awareness',
    'Synthetic golden-rule awareness',
    true,
    RULES.some(rule => upper.includes(rule.id) || upper.includes(compact(rule.title))),
    'Looks for explicit traceability to the written synthetic-data golden-rule book in comments or review notes.',
  );

  return results;
}

function scoreReview(checks: SyntheticReviewCheck[], goldenCases: SyntheticGoldenCaseResult[], artifacts: ReviewArtifact[]) {
  let score = 100;
  checks.forEach(check => {
    if (check.passed) return;
    score -= check.severity === 'error' ? 14 : check.severity === 'warning' ? 7 : 3;
  });
  goldenCases.forEach(test => {
    if (test.applied && !test.passed) score -= 8;
  });
  artifacts.forEach(artifact => {
    score -= Math.min((artifact.warnings || []).length * 3, 9);
  });
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function confidenceColor(score: number) {
  if (score >= 85) return '#059669';
  if (score >= 65) return '#d97706';
  return '#dc2626';
}

export function reviewSyntheticSdtmGeneratedCode(params: ReviewParams): SyntheticGeneratedCodeReview {
  const { artifacts, designer } = params;
  const code = allCode(artifacts);
  const upper = normalize(code);
  const compactCode = compact(code);
  const variables = expectedVariables(designer);
  const requiredVariables = expectedRequiredVariables(designer);
  const labels = expectedLabels(variables);
  const domainNames = expectedDomains(designer);
  const checks: SyntheticReviewCheck[] = [];

  addCheck(
    checks,
    'non-empty-artifacts',
    'Generated artifacts are present',
    artifacts.length > 0 && artifacts.every(artifact => artifact.code.trim().length > 0),
    'error',
    artifacts.length ? `${artifacts.length} artifact(s) contain code.` : 'No generated artifacts were returned.',
  );

  const missingVariables = variables.filter(variable => !wordPresent(upper, variable.name));
  addCheck(
    checks,
    'all-handoff-variables-present',
    'All handoff variables appear in code',
    variables.length === 0 || missingVariables.length === 0,
    'error',
    variables.length === 0
      ? 'No SDTM variables were available in the scoped handoff.'
      : missingVariables.length
        ? `Missing variables: ${missingVariables.slice(0, 24).map(variable => `${variable.domain}.${variable.name}`).join(', ')}${missingVariables.length > 24 ? '...' : ''}.`
        : `All ${variables.length} scoped SDTM variable(s) from the handoff appear in generated code.`,
  );

  const missingRequiredVariables = requiredVariables.filter(variable => !wordPresent(upper, variable.name));
  addCheck(
    checks,
    'required-variables-present',
    'Required SDTM variables appear in code',
    requiredVariables.length === 0 || missingRequiredVariables.length === 0,
    'error',
    requiredVariables.length === 0
      ? 'No required SDTM variables were available in the scoped handoff.'
      : missingRequiredVariables.length
        ? `Missing required variables: ${missingRequiredVariables.slice(0, 20).map(variable => `${variable.domain}.${variable.name}`).join(', ')}${missingRequiredVariables.length > 20 ? '...' : ''}.`
        : 'Every required SDTM variable appears in generated code.',
  );

  const missingLabels = labels.filter(variable => !compactCode.includes(compact(variable.label)));
  addCheck(
    checks,
    'labels-assigned',
    'Variable labels are assigned',
    labels.length === 0 || missingLabels.length === 0,
    'warning',
    labels.length === 0
      ? 'No labels were available in SDTM metadata.'
      : missingLabels.length
        ? `Missing label coverage for: ${missingLabels.slice(0, 18).map(variable => `${variable.domain}.${variable.name}`).join(', ')}${missingLabels.length > 18 ? '...' : ''}.`
        : `${labels.length} SDTM label(s) are represented in generated code.`,
  );

  const missingDomains = domainNames.filter(domain => !wordPresent(upper, domain));
  addCheck(
    checks,
    'domains-present',
    'Selected SDTM domains appear in code',
    domainNames.length === 0 || missingDomains.length === 0,
    'error',
    missingDomains.length
      ? `Missing domain references: ${missingDomains.join(', ')}.`
      : 'Every selected SDTM domain appears in generated code.',
  );

  const markdownArtifacts = artifacts.filter(artifact => /```/.test(artifact.code));
  addCheck(
    checks,
    'no-markdown-fences',
    'No markdown fences',
    markdownArtifacts.length === 0,
    'error',
    markdownArtifacts.length
      ? `Markdown fences found in: ${markdownArtifacts.map(artifact => artifact.label).join(', ')}.`
      : 'Generated code is plain source text without markdown fences.',
  );

  const placeholderArtifacts = artifacts.filter(artifact => /todo|placeholder|not implemented|needs implementation|fill in|your code here/i.test(
    [artifact.code, ...(artifact.warnings || []), ...(artifact.reviewNotes || [])].join('\n'),
  ));
  addCheck(
    checks,
    'no-placeholder-core-logic',
    'No placeholder core logic',
    placeholderArtifacts.length === 0,
    'warning',
    placeholderArtifacts.length
      ? `Placeholder language remains in: ${placeholderArtifacts.map(artifact => artifact.label).join(', ')}.`
      : 'No TODO or placeholder language was detected in generated content.',
  );

  artifacts.forEach(artifact => {
    const language = normalize(artifact.language);
    const bleed = languageBleed(artifact);
    addCheck(
      checks,
      `language-bleed-${artifact.id}`,
      `${artifact.label}: no other-language bleed`,
      bleed.length === 0,
      'error',
      bleed.length ? `Detected ${bleed.join(', ')} in ${artifact.language} artifact.` : 'No obvious syntax from another programming language was detected.',
    );

    if (language === 'SAS') {
      addCheck(
        checks,
        `sas-structure-${artifact.id}`,
        `${artifact.label}: SAS structure`,
        /\bDATA\b|\bPROC\b/i.test(artifact.code),
        'warning',
        'Checks for recognizable SAS DATA or PROC structure.',
      );
      addCheck(
        checks,
        `sas-output-${artifact.id}`,
        `${artifact.label}: SAS output statements`,
        /\bSET\b|\bMERGE\b|\bOUTPUT\b|\bPROC\s+SORT\b/i.test(artifact.code),
        'warning',
        'Checks for source reads, joins, sorting, or output statements expected in SDTM mapping programs.',
      );
    }

    if (language === 'R') {
      addCheck(
        checks,
        `r-structure-${artifact.id}`,
        `${artifact.label}: R structure`,
        /<-|library\s*\(|mutate\s*\(|select\s*\(|function\s*\(/i.test(artifact.code),
        'warning',
        'Checks for recognizable R transformation or function structure.',
      );
      addCheck(
        checks,
        `r-output-${artifact.id}`,
        `${artifact.label}: R output handling`,
        /write_|haven::write_xpt|xpt|csv|saveRDS|arrow::/i.test(artifact.code),
        'info',
        'Checks for visible export or persistence handling in generated R mapping code.',
      );
    }
  });

  const suppDomains = unique(designer.domains.flatMap(domain => domain.supplementalQualifiers.map(supp => supp.suppDomain.toUpperCase())));
  const missingSupp = suppDomains.filter(domain => !wordPresent(upper, domain));
  addCheck(
    checks,
    'supp-domains-present',
    'SUPP-- metadata represented',
    suppDomains.length === 0 || missingSupp.length === 0,
    'warning',
    suppDomains.length === 0
      ? 'No supplemental qualifier metadata was present in the scoped handoff.'
      : missingSupp.length
        ? `Missing supplemental dataset references: ${missingSupp.join(', ')}.`
        : 'Supplemental qualifier datasets are represented in generated code.',
  );

  const vlmVariables = unique(designer.domains.flatMap(domain => domain.valueLevelMetadata.map(vlm => vlm.targetVariable.toUpperCase())));
  const missingVlm = vlmVariables.filter(variable => !wordPresent(upper, variable));
  addCheck(
    checks,
    'vlm-present',
    'Value-level metadata represented',
    vlmVariables.length === 0 || missingVlm.length === 0,
    'warning',
    vlmVariables.length === 0
      ? 'No value-level metadata was present in the scoped handoff.'
      : missingVlm.length
        ? `Missing VLM target references: ${missingVlm.join(', ')}.`
        : 'Value-level metadata target variables are represented.',
  );

  const codelists = unique(designer.domains.flatMap(domain => [
    ...domain.variables.map(variable => variable.codelist),
    ...domain.codelists.map(term => term.codelist),
  ]).filter(Boolean));
  const codelistCoverage = codelists.filter(codelist => wordPresent(upper, codelist));
  addCheck(
    checks,
    'codelists-represented',
    'Codelists are represented',
    codelists.length === 0 || codelistCoverage.length > 0,
    'warning',
    codelists.length === 0
      ? 'No codelist metadata was present in the scoped handoff.'
      : codelistCoverage.length
        ? `${codelistCoverage.length}/${codelists.length} codelist name(s) appear in generated code.`
        : `No codelist names were found in code: ${codelists.slice(0, 12).join(', ')}${codelists.length > 12 ? '...' : ''}.`,
  );

  const sourceDomains = unique(designer.domains.flatMap((domain: SdtmDomainDesign) => domain.sourceDomains.map(source => source.toUpperCase())));
  const missingSourceDomains = sourceDomains.filter(source => !wordPresent(upper, source));
  addCheck(
    checks,
    'source-traceability',
    'Source domain traceability',
    sourceDomains.length === 0 || missingSourceDomains.length === 0,
    'warning',
    sourceDomains.length === 0
      ? 'No raw source domains were listed in the scoped handoff.'
      : missingSourceDomains.length
        ? `Missing source domain references: ${missingSourceDomains.slice(0, 16).join(', ')}${missingSourceDomains.length > 16 ? '...' : ''}.`
        : 'All listed raw source domains appear in generated code.',
  );

  const goldenCases = runGoldenCases(artifacts, designer);
  const confidenceScore = scoreReview(checks, goldenCases, artifacts);
  const confidenceLabel = confidenceScore >= 85 ? 'High' : confidenceScore >= 65 ? 'Medium' : 'Low';
  const failedChecks = checks.filter(check => !check.passed).length;
  const failedGolden = goldenCases.filter(test => test.applied && !test.passed).length;

  return {
    confidenceScore,
    confidenceLabel,
    checks,
    goldenCases,
    summary: failedChecks || failedGolden
      ? `${failedChecks} deterministic check(s) and ${failedGolden} synthetic golden case(s) need review.`
      : 'Deterministic checks and applicable synthetic golden cases passed.',
  };
}
