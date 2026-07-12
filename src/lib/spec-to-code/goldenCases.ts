import type {
  GoldenCaseResult,
  SpecLanguage,
  SpecRow,
  SpecStandard,
} from './types';

interface GoldenCase {
  id: string;
  label: string;
  standard: SpecStandard;
  applies: (rows: SpecRow[]) => boolean;
  assert: (code: string, language: SpecLanguage, rows: SpecRow[]) => GoldenCaseResult;
}

function normalized(code: string): string {
  return code.toUpperCase();
}

function hasAny(code: string, values: string[]): boolean {
  const upper = normalized(code);
  return values.some(value => upper.includes(value.toUpperCase()));
}

function hasConditional(code: string, language: SpecLanguage): boolean {
  const patterns: Record<SpecLanguage, string[]> = {
    SAS: [' IF ', ' THEN ', ' ELSE ', ' SELECT', ' WHEN '],
    R: ['CASE_WHEN', 'IF_ELSE', 'IFELSE'],
    Python: ['NP.WHERE', '.WHERE', ' IF ', ' ELSE ', 'LAMBDA'],
    SQL: ['CASE', 'WHEN', 'THEN'],
  };

  return hasAny(code, patterns[language]);
}

function variablesForTarget(rows: SpecRow[], target: string): string[] {
  return rows
    .filter(row => row.target.toUpperCase() === target)
    .map(row => row.variable.toUpperCase());
}

const GOLDEN_CASES: GoldenCase[] = [
  {
    id: 'sdtm-dm-core',
    label: 'SDTM DM core mapping',
    standard: 'SDTM',
    applies: rows => {
      const dmVars = variablesForTarget(rows, 'DM');
      return dmVars.includes('USUBJID') && dmVars.includes('STUDYID');
    },
    assert: code => ({
      id: 'sdtm-dm-core',
      label: 'SDTM DM core mapping',
      applied: true,
      passed: hasAny(code, ['DM']) && hasAny(code, ['USUBJID']) && hasAny(code, ['STUDYID']),
      detail: 'Checks that generated code keeps the DM target and required study/subject identifiers visible.',
    }),
  },
  {
    id: 'sdtm-ae-conditional',
    label: 'SDTM AE conditional derivation',
    standard: 'SDTM',
    applies: rows => {
      const aeVars = variablesForTarget(rows, 'AE');
      return aeVars.includes('AESER') || aeVars.includes('AESEV') || aeVars.includes('AEREL');
    },
    assert: (code, language) => ({
      id: 'sdtm-ae-conditional',
      label: 'SDTM AE conditional derivation',
      applied: true,
      passed: hasAny(code, ['AE']) && hasConditional(code, language),
      detail: 'Checks that AE safety variables are implemented with explicit conditional logic.',
    }),
  },
  {
    id: 'adam-adsl-flags',
    label: 'ADaM ADSL population flags',
    standard: 'ADaM',
    applies: rows => {
      const adslVars = variablesForTarget(rows, 'ADSL');
      return adslVars.some(variable => variable.endsWith('FL'));
    },
    assert: (code, language, rows) => {
      const flagVars = variablesForTarget(rows, 'ADSL').filter(variable => variable.endsWith('FL'));
      const missingFlags = flagVars.filter(variable => !normalized(code).includes(variable));

      return {
        id: 'adam-adsl-flags',
        label: 'ADaM ADSL population flags',
        applied: true,
        passed: missingFlags.length === 0 && hasConditional(code, language),
        detail: missingFlags.length
          ? `Missing ADSL flag variables: ${missingFlags.join(', ')}.`
          : 'Checks that ADSL population flags are present and derived explicitly.',
      };
    },
  },
  {
    id: 'adam-bds-param',
    label: 'ADaM BDS parameter structure',
    standard: 'ADaM',
    applies: rows => {
      const variables = rows.map(row => row.variable.toUpperCase());
      return variables.includes('PARAM') && variables.includes('PARAMCD') && variables.some(v => v === 'AVAL' || v === 'AVALC');
    },
    assert: code => ({
      id: 'adam-bds-param',
      label: 'ADaM BDS parameter structure',
      applied: true,
      passed: hasAny(code, ['PARAM']) && hasAny(code, ['PARAMCD']) && hasAny(code, ['AVAL']),
      detail: 'Checks for the core BDS PARAM/PARAMCD/AVAL structure.',
    }),
  },
];

export function runGoldenCases(params: {
  code: string;
  language: SpecLanguage;
  specType: SpecStandard;
  rows: SpecRow[];
}): GoldenCaseResult[] {
  return GOLDEN_CASES
    .filter(test => test.standard === params.specType)
    .map(test => {
      if (!test.applies(params.rows)) {
        return {
          id: test.id,
          label: test.label,
          applied: false,
          passed: true,
          detail: 'Not applicable to this uploaded specification.',
        };
      }

      return test.assert(params.code, params.language, params.rows);
    });
}
