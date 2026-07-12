import type { ValidationCheck } from './types';

interface ParsedRule {
  index: number;
  kind: 'contains' | 'not_contains' | 'regex';
  value: string;
}

export function parseCustomValidationRules(rawRules: string): ParsedRule[] {
  return rawRules
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'))
    .map((line, index): ParsedRule | null => {
      const match = line.match(/^(contains|not_contains|regex)\s*:\s*(.+)$/i);
      if (!match) return null;

      return {
        index,
        kind: match[1].toLowerCase() as ParsedRule['kind'],
        value: match[2].trim(),
      };
    })
    .filter((rule): rule is ParsedRule => rule !== null);
}

export function runCustomValidationRules(code: string, rawRules: string): ValidationCheck[] {
  const rules = parseCustomValidationRules(rawRules);
  const upperCode = code.toUpperCase();

  return rules.map(rule => {
    let passed = false;
    let detail = '';

    if (rule.kind === 'contains') {
      passed = upperCode.includes(rule.value.toUpperCase());
      detail = passed
        ? `Output contains required text: ${rule.value}`
        : `Output is missing required text: ${rule.value}`;
    } else if (rule.kind === 'not_contains') {
      passed = !upperCode.includes(rule.value.toUpperCase());
      detail = passed
        ? `Output does not contain forbidden text: ${rule.value}`
        : `Output contains forbidden text: ${rule.value}`;
    } else {
      try {
        const regex = new RegExp(rule.value, 'im');
        passed = regex.test(code);
        detail = passed
          ? `Output matches required regex: ${rule.value}`
          : `Output does not match required regex: ${rule.value}`;
      } catch {
        passed = false;
        detail = `Invalid custom regex: ${rule.value}`;
      }
    }

    return {
      id: `custom-validation-${rule.index + 1}`,
      label: `Custom rule ${rule.index + 1}: ${rule.kind}`,
      passed,
      severity: 'error',
      detail,
    };
  });
}
