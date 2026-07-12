import type {
  SpecLanguage,
  SpecRow,
  SpecStandard,
  ValidationReport,
} from './types';

function summarizeIssues(report: ValidationReport): string {
  const failedChecks = report.checks
    .filter(check => !check.passed)
    .map(check => `- ${check.label} [${check.severity}]: ${check.detail}`);

  const failedGoldenCases = report.goldenCases
    .filter(test => test.applied && !test.passed)
    .map(test => `- Golden case "${test.label}": ${test.detail}`);

  return [...failedChecks, ...failedGoldenCases].join('\n') || '- No explicit failed checks were reported.';
}

function serializeRows(rows: SpecRow[]): string {
  return rows.map(row => {
    let line = `Source: ${row.source} | Target: ${row.target} | Variable: ${row.variable}`;
    if (row.label) line += ` | Label: ${row.label}`;
    if (row.type) line += ` | Type: ${row.type}`;
    if (row.length) line += ` | Length: ${row.length}`;
    line += ` | Logic: ${row.logic || 'Direct Map'}`;
    return line;
  }).join('\n');
}

export function buildRepairSystemPrompt(
  language: SpecLanguage,
  specType: SpecStandard,
  standardVersion: string,
  skillsMarkdown: string = '',
): string {
  return `You are a senior clinical programming repair agent.

TASK:
Repair generated ${language} code for a ${specType} spec using ${standardVersion}.

USER-PROVIDED SKILLS.MD / STUDY CONVENTIONS:
${skillsMarkdown.trim() ? skillsMarkdown.trim() : 'None provided.'}

RULES:
- Return ONLY corrected ${language} code.
- Do not return markdown fences or prose outside code comments.
- Preserve all correct logic already present.
- Fix only issues proven by the validation report.
- Implement every variable from the original spec exactly once unless duplicate input mappings require comments.
- Keep target dataset sections clear.
- Keep the selected standard/version visible in the program header comments.`;
}

export function buildRepairUserPrompt(params: {
  language: SpecLanguage;
  specType: SpecStandard;
  standardVersion: string;
  rows: SpecRow[];
  currentCode: string;
  validationReport: ValidationReport;
  attempt: number;
  skillsMarkdown?: string;
}): string {
  return `Repair attempt: ${params.attempt}
Language: ${params.language}
Standard: ${params.specType}
Version: ${params.standardVersion}

USER-PROVIDED SKILLS.MD / RAW-CDASH FORMAT GUIDANCE:
${params.skillsMarkdown?.trim() ? params.skillsMarkdown.trim() : 'None provided.'}

${params.language === 'SAS' ? `SAS REPAIR RULES:
- Do not write right-hand-side assignments using libref.variable or libref.dataset.variable syntax, such as STUDYID = RAW.STUDYID; or SUBJID = RAW.DM.SUBJID;.
- Use SET, MERGE, PROC SQL FROM/JOIN, RENAME=, aliases, or helper datasets to bring source variables into the DATA step.
- Prefer PROC SQL joins or sorted MERGE for cross-dataset lookups.
- If a SAS hash object is used, declare and define it inside IF _N_=1 THEN DO; but call hash.find() after that block so lookup runs for every input row.
- Include LIBNAME statements for source/output libraries.` : ''}

VALIDATION ISSUES TO FIX:
${summarizeIssues(params.validationReport)}

MISSING VARIABLES:
${params.validationReport.missingVariables.length ? params.validationReport.missingVariables.join(', ') : 'None'}

MISSING TARGET DATASETS:
${params.validationReport.missingTargets.length ? params.validationReport.missingTargets.join(', ') : 'None'}

ORIGINAL SPEC ROWS:
${serializeRows(params.rows)}

CURRENT GENERATED CODE:
${params.currentCode}

Return the fully repaired ${params.language} code now.`;
}

export function collectIssueLabels(report: ValidationReport): string[] {
  const failedChecks = report.checks
    .filter(check => !check.passed)
    .map(check => check.label);
  const failedGoldenCases = report.goldenCases
    .filter(test => test.applied && !test.passed)
    .map(test => `Golden case: ${test.label}`);

  return [...failedChecks, ...failedGoldenCases];
}
