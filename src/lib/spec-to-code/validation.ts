import { runGoldenCases } from './goldenCases';
import { runCustomValidationRules } from './customValidation';
import type {
  SpecLanguage,
  SpecRow,
  SpecStandard,
  ValidationCheck,
  ValidationReport,
  ValidationSeverity,
} from './types';

function normalize(value: string): string {
  return value.toUpperCase();
}

function compact(value: string): string {
  return normalize(value).replace(/[^A-Z0-9]/g, '');
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

function extractSasLibrefs(rows: SpecRow[]): string[] {
  const candidates = rows.flatMap(row => [row.source, row.target]);
  const refs: string[] = [];

  for (const candidate of candidates) {
    for (const part of candidate.split(/[,\s]+/)) {
      const match = part.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)\.[A-Za-z_][A-Za-z0-9_]*$/);
      if (match) refs.push(match[1].toUpperCase());
    }
  }

  return unique(refs);
}

function findInvalidSasQualifiedAssignments(code: string, librefs: string[]): string[] {
  const invalid: string[] = [];
  const librefPattern = librefs.length
    ? librefs.map(libref => libref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
    : '[A-Za-z_][A-Za-z0-9_]*';
  const assignmentPattern = new RegExp(
    `^\\s*[A-Za-z_][A-Za-z0-9_]*\\s*=\\s*[^;]*\\b(?:${librefPattern})\\.[A-Za-z_][A-Za-z0-9_]*(?:\\.[A-Za-z_][A-Za-z0-9_]*)?\\b`,
    'i',
  );

  for (const line of code.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('*') || trimmed.startsWith('/*')) continue;
    if (assignmentPattern.test(line)) invalid.push(trimmed);
  }

  return invalid;
}

function findInvalidSasHashLookupScopes(code: string): string[] {
  const invalid: string[] = [];
  const ifNOneBlockPattern = /if\s+_n_\s*=\s*1\s+then\s+do\s*;([\s\S]*?)\bend\s*;/gi;
  let match: RegExpExecArray | null;

  while ((match = ifNOneBlockPattern.exec(code)) !== null) {
    const block = match[0];
    if (/\bdeclare\s+hash\b/i.test(block) && /\.find\s*\(/i.test(block)) {
      invalid.push(block.split(/\r?\n/).map(line => line.trim()).filter(Boolean).slice(0, 6).join(' '));
    }
  }

  return invalid;
}

function addCheck(
  checks: ValidationCheck[],
  id: string,
  label: string,
  passed: boolean,
  severity: ValidationSeverity,
  detail: string,
): void {
  checks.push({ id, label, passed, severity, detail });
}

function languageChecks(code: string, language: SpecLanguage): { passed: boolean; detail: string } {
  const upper = normalize(code);

  if (language === 'SAS') {
    const hasDataOrProc = /\bDATA\b|\bPROC\b/i.test(code);
    const hasAttributes = /\bLENGTH\b|\bATTRIB\b|\bLABEL\b/i.test(code);
    return {
      passed: hasDataOrProc && hasAttributes,
      detail: hasDataOrProc && hasAttributes
        ? 'SAS program structure and attributes detected.'
        : 'Expected SAS DATA/PROC structure plus LENGTH/ATTRIB/LABEL statements.',
    };
  }

  if (language === 'R') {
    const hasRStructure = upper.includes('MUTATE') || upper.includes('SELECT') || upper.includes('DATA.FRAME') || upper.includes('<-');
    return {
      passed: hasRStructure,
      detail: hasRStructure ? 'R transformation structure detected.' : 'Expected recognizable R transformation code.',
    };
  }

  if (language === 'Python') {
    const hasPythonStructure = upper.includes('PANDAS') || upper.includes('PD.') || upper.includes('DEF ') || upper.includes('=') || upper.includes('DATAFRAME');
    return {
      passed: hasPythonStructure,
      detail: hasPythonStructure ? 'Python transformation structure detected.' : 'Expected recognizable Python/pandas code.',
    };
  }

  const hasSqlStructure = /\bSELECT\b|\bCREATE\b|\bINSERT\b/i.test(code);
  return {
    passed: hasSqlStructure,
    detail: hasSqlStructure ? 'SQL query structure detected.' : 'Expected recognizable SQL SELECT/CREATE/INSERT code.',
  };
}

export function validateGeneratedCode(params: {
  code: string;
  rows: SpecRow[];
  language: SpecLanguage;
  specType: SpecStandard;
  standardVersion: string;
  customValidationRules?: string;
}): ValidationReport {
  const { code, rows, language, specType, standardVersion, customValidationRules = '' } = params;
  const checks: ValidationCheck[] = [];
  const warnings: string[] = [];
  const upperCode = normalize(code);
  const targetDatasets = unique(rows.map(row => row.target || 'UNKNOWN'));
  const variables = unique(rows.map(row => row.variable));

  addCheck(
    checks,
    'non-empty-output',
    'Generated code is present',
    code.trim().length > 0,
    'error',
    code.trim().length > 0 ? 'Output contains generated code.' : 'No generated code was returned.',
  );

  const hasMarkdownFence = /```/.test(code);
  addCheck(
    checks,
    'no-markdown-fences',
    'No markdown fences',
    !hasMarkdownFence,
    'error',
    hasMarkdownFence ? 'Output contains markdown code fences.' : 'Output is plain code without markdown fences.',
  );

  const missingVariables = variables.filter(variable => !upperCode.includes(normalize(variable)));
  addCheck(
    checks,
    'all-spec-variables-present',
    'All spec variables appear in code',
    missingVariables.length === 0,
    'error',
    missingVariables.length
      ? `Missing variables: ${missingVariables.slice(0, 20).join(', ')}${missingVariables.length > 20 ? '...' : ''}.`
      : 'Every variable from the uploaded spec appears in the generated code.',
  );

  const missingTargets = targetDatasets.filter(target => target !== 'UNKNOWN' && !upperCode.includes(normalize(target)));
  addCheck(
    checks,
    'all-targets-present',
    'All target datasets appear in code',
    missingTargets.length === 0,
    'error',
    missingTargets.length
      ? `Missing targets: ${missingTargets.join(', ')}.`
      : 'Every target dataset from the uploaded spec appears in the generated code.',
  );

  const labeledRows = rows.filter(row => row.label && row.label.trim().length > 0);
  const compactCode = compact(code);
  const missingLabelAssignments = labeledRows.filter(row => {
    const variablePresent = upperCode.includes(normalize(row.variable));
    const labelPresent = compactCode.includes(compact(row.label));
    return !variablePresent || !labelPresent;
  });
  const sasHasLabelSyntax = language !== 'SAS' || /\bLABEL\b|\bATTRIB\b/i.test(code);
  const labelsPassed = labeledRows.length === 0 || (missingLabelAssignments.length === 0 && sasHasLabelSyntax);

  addCheck(
    checks,
    'variable-labels-assigned',
    'Variable labels assigned',
    labelsPassed,
    language === 'SAS' ? 'error' : 'warning',
    labeledRows.length === 0
      ? 'No variable labels were provided in the uploaded spec.'
      : labelsPassed
        ? `${labeledRows.length} label(s) from the uploaded spec appear in the generated code.`
        : `Missing label coverage for: ${missingLabelAssignments.slice(0, 15).map(row => row.variable).join(', ')}${missingLabelAssignments.length > 15 ? '...' : ''}${!sasHasLabelSyntax ? ' SAS LABEL or ATTRIB syntax was not detected.' : ''}`,
  );

  if (language === 'SAS') {
    const requiredLibrefs = extractSasLibrefs(rows);
    const missingLibrefs = requiredLibrefs.filter(libref => !new RegExp(`\\bLIBNAME\\s+${libref}\\b`, 'i').test(code));

    addCheck(
      checks,
      'sas-libname-statements',
      'SAS LIBNAME statements present',
      requiredLibrefs.length === 0 || missingLibrefs.length === 0,
      'error',
      requiredLibrefs.length === 0
        ? 'No two-level source or target dataset references were found in the spec.'
        : missingLibrefs.length === 0
          ? `LIBNAME statements found for required libref(s): ${requiredLibrefs.join(', ')}.`
          : `Missing LIBNAME statement(s) for libref(s): ${missingLibrefs.join(', ')}.`,
    );

    const invalidAssignments = findInvalidSasQualifiedAssignments(code, requiredLibrefs);
    addCheck(
      checks,
      'sas-no-qualified-rhs-assignments',
      'No invalid SAS qualified RHS assignments',
      invalidAssignments.length === 0,
      'error',
      invalidAssignments.length === 0
        ? 'No DATA-step assignments use invalid libref.dataset.variable syntax.'
        : `Invalid SAS assignment syntax detected: ${invalidAssignments.slice(0, 5).join(' | ')}${invalidAssignments.length > 5 ? '...' : ''}`,
    );

    const invalidHashScopes = findInvalidSasHashLookupScopes(code);
    addCheck(
      checks,
      'sas-hash-lookup-outside-init',
      'SAS hash lookup runs outside initialization block',
      invalidHashScopes.length === 0,
      'error',
      invalidHashScopes.length === 0
        ? 'No hash find() calls were detected inside an _N_=1 initialization-only block.'
        : `Hash lookup appears inside _N_=1 initialization block, so it will run only for the first DATA step row: ${invalidHashScopes.slice(0, 2).join(' | ')}${invalidHashScopes.length > 2 ? '...' : ''}`,
    );
  }

  const lang = languageChecks(code, language);
  addCheck(checks, 'language-structure', `${language} structure detected`, lang.passed, 'warning', lang.detail);

  const mentionsStandard = upperCode.includes(specType) || upperCode.includes(standardVersion.toUpperCase());
  addCheck(
    checks,
    'standard-context-mentioned',
    'Standard context appears in header/comments',
    mentionsStandard,
    'warning',
    mentionsStandard
      ? 'Generated code references the selected standard context.'
      : `Expected the generated header/comments to mention ${specType} or ${standardVersion}.`,
  );

  const duplicateKeys = rows
    .map(row => `${row.target || 'UNKNOWN'}::${row.variable}`)
    .filter((key, index, keys) => keys.indexOf(key) !== index);
  const duplicateCount = unique(duplicateKeys).length;
  if (duplicateCount > 0) {
    warnings.push(`${duplicateCount} duplicate target/variable mappings detected in the input spec.`);
  }

  const missingLogicCount = rows.filter(row => !row.logic || row.logic.trim().length === 0).length;
  if (missingLogicCount > 0) {
    warnings.push(`${missingLogicCount} spec row(s) had blank derivation logic and may need review.`);
  }

  addCheck(
    checks,
    'input-spec-warnings',
    'Input spec warning review',
    warnings.length === 0,
    'info',
    warnings.length ? warnings.join(' ') : 'No duplicate mappings or blank derivation logic detected.',
  );

  const goldenCases = runGoldenCases({ code, language, specType, rows });
  const appliedGoldenCases = goldenCases.filter(test => test.applied);
  const failedGoldenCases = appliedGoldenCases.filter(test => !test.passed);

  addCheck(
    checks,
    'golden-cases',
    'Golden case checks',
    failedGoldenCases.length === 0,
    'warning',
    appliedGoldenCases.length === 0
      ? 'No golden cases applied to this spec pattern yet.'
      : `${appliedGoldenCases.length - failedGoldenCases.length}/${appliedGoldenCases.length} applicable golden case checks passed.`,
  );

  const customChecks = runCustomValidationRules(code, customValidationRules);
  for (const customCheck of customChecks) {
    checks.push(customCheck);
  }

  const hardFailures = checks.filter(check => check.severity === 'error' && !check.passed);
  const failedChecks = checks.filter(check => !check.passed);
  const score = Math.round(((checks.length - failedChecks.length) / checks.length) * 100);
  const passed = hardFailures.length === 0 && failedGoldenCases.length === 0;

  return {
    passed,
    score,
    summary: passed
      ? `Validation passed with score ${score}. Continue with independent review before production use.`
      : `Validation found ${hardFailures.length + failedGoldenCases.length} issue(s) requiring review.`,
    checks,
    goldenCases,
    missingVariables,
    missingTargets,
    warnings,
  };
}
