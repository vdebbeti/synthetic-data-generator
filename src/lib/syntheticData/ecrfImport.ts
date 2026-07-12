// ============================================================
// SYNTHETIC DATA GENERATOR — DETERMINISTIC eCRF SPEC IMPORT
// ------------------------------------------------------------
// Reads an eCRF specification workbook (one sheet per CRF page)
// into structured EcrfSpec JSON, the same way ARS-CORE imports an
// ADaM workbook. Header-row detection and column mapping are
// deterministic, so the same workbook always yields the same spec.
// No AI is involved in parsing — that is the point.
// ============================================================
import type { EcrfSpec, EcrfDomain, EcrfVariable, EcrfImportResult, ImportMessage } from './types';
import { classifyDomain } from './types';

export interface RawSheet {
  name: string;
  rows: unknown[][]; // header:1 style — array of rows, each an array of cells
}

const HEADER_PATTERNS: Record<keyof Omit<EcrfVariable, never> | string, RegExp[]> = {
  name: [
    /^variable[\s_-]?name$/i, /^variable$/i, /^var[\s_-]?name$/i, /^field[\s_-]?name$/i,
    /^field$/i, /^item[\s_-]?name$/i, /^parameter[\s_-]?name$/i, /^parameter$/i,
    /^column[\s_-]?name$/i, /^dataset[\s_-]?variable$/i, /^crf[\s_-]?variable$/i,
    /^name$/i, /^field[\s_-]?oid$/i, /^oid$/i,
  ],
  label: [/^label$/i, /^variable[\s_-]?label$/i, /^description$/i, /^field[\s_-]?label$/i, /^question[\s_-]?text$/i, /^item[\s_-]?label$/i, /^prompt$/i],
  type: [/^type$/i, /^data[\s_-]?type$/i, /^variable[\s_-]?type$/i, /^field[\s_-]?type$/i],
  length: [/^length$/i, /^size$/i, /^field[\s_-]?length$/i],
  codelist: [/^codelist$/i, /^code[\s_-]?list$/i, /^controlled[\s_-]?terminology$/i, /^ct$/i, /^values$/i, /^possible[\s_-]?values$/i, /^valid[\s_-]?values$/i, /^allowed[\s_-]?values$/i, /^choices$/i],
  required: [/^required$/i, /^mandatory$/i, /^req$/i],
  notes: [/^notes$/i, /^comments$/i, /^comment$/i, /^derivation$/i, /^logic$/i, /^special[\s_-]?cases$/i, /^rules$/i, /^remark$/i, /^remarks$/i],
};

const COLUMN_KEYS = ['name', 'label', 'type', 'length', 'codelist', 'required', 'notes'] as const;

function str(cell: unknown): string {
  return cell == null ? '' : String(cell).trim();
}

function cellMatchesAnyHeader(value: string): boolean {
  if (!value) return false;
  return Object.values(HEADER_PATTERNS).some(ps => ps.some(p => p.test(value)));
}

function scoreRowAsHeader(row: string[]): number {
  const nonEmpty = row.filter(c => c !== '');
  if (nonEmpty.length < 2) return 0;
  return row.reduce((acc, c) => acc + (cellMatchesAnyHeader(c) ? 1 : 0), 0);
}

function detectHeaderRow(rows: string[][]): { headerIndex: number; preHeader: string[] } {
  const scan = Math.min(rows.length, 15);
  let bestIndex = 0, bestScore = 0;
  for (let i = 0; i < scan; i++) {
    const score = scoreRowAsHeader(rows[i] || []);
    if (score > bestScore) { bestScore = score; bestIndex = i; }
    if (score >= 3) { bestIndex = i; break; }
  }
  const preHeader: string[] = [];
  for (let i = 0; i < bestIndex; i++) {
    const t = (rows[i] || []).map(str).filter(Boolean).join(' | ');
    if (t) preHeader.push(t);
  }
  return { headerIndex: bestIndex, preHeader };
}

function mapColumns(header: string[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (const key of COLUMN_KEYS) {
    const patterns = HEADER_PATTERNS[key];
    const idx = header.findIndex(h => patterns.some(p => p.test(h)));
    if (idx >= 0) map[key] = idx;
  }
  // Fallback: if no name column matched, use the first non-empty header column.
  if (map.name == null) {
    const idx = header.findIndex(h => h !== '');
    if (idx >= 0) map.name = idx;
  }
  return map;
}

function extractPageTitle(preHeader: string[], sheetName: string): string {
  if (!preHeader.length) return sheetName;
  const patterns = [/^(?:CRF|eCRF|Form|Page|Dataset)[\s:_-]+(.+)/i, /^(?:Form|Page)\s*(?:Name|Title)[\s:_-]+(.+)/i];
  for (const row of preHeader) {
    for (const p of patterns) {
      const m = row.match(p);
      if (m) return m[1].split('|')[0].trim();
    }
  }
  const first = preHeader[0];
  if (first.length < 80 && !/version|date|draft|final|rev[\s.]|v\d/i.test(first) && !/^\d{4}[-/]/.test(first)) {
    const cleaned = first.split('|')[0].trim();
    if (cleaned.length > 2 && cleaned.length < 60) return cleaned;
  }
  return sheetName;
}

export function importEcrfWorkbook(sheets: RawSheet[], sourceFile: string, studyName: string): EcrfImportResult {
  const messages: ImportMessage[] = [];
  const domains: EcrfDomain[] = [];

  for (const sheet of sheets) {
    const rows = (sheet.rows || []).map(r => (r || []).map(str));
    if (rows.length === 0) {
      messages.push({ severity: 'warning', message: `Sheet "${sheet.name}" is empty and was skipped.` });
      continue;
    }
    const { headerIndex, preHeader } = detectHeaderRow(rows);
    const header = rows[headerIndex] || [];
    const colMap = mapColumns(header);
    if (colMap.name == null) {
      messages.push({ severity: 'warning', message: `Sheet "${sheet.name}": could not find a variable-name column; skipped.` });
      continue;
    }

    const variables: EcrfVariable[] = [];
    for (let i = headerIndex + 1; i < rows.length; i++) {
      const row = rows[i] || [];
      const name = str(row[colMap.name]);
      if (!name) continue;
      const v: EcrfVariable = { name };
      if (colMap.label != null) v.label = str(row[colMap.label]) || undefined;
      if (colMap.type != null) v.type = str(row[colMap.type]) || undefined;
      if (colMap.length != null) v.length = str(row[colMap.length]) || undefined;
      if (colMap.codelist != null) v.codelist = str(row[colMap.codelist]) || undefined;
      if (colMap.required != null) v.required = str(row[colMap.required]) || undefined;
      if (colMap.notes != null) v.notes = str(row[colMap.notes]) || undefined;
      variables.push(v);
    }
    if (variables.length === 0) {
      messages.push({ severity: 'warning', message: `Sheet "${sheet.name}": no variables found below the header; skipped.` });
      continue;
    }

    const crfPage = extractPageTitle(preHeader, sheet.name);
    const datasetName = sheet.name.replace(/[^A-Za-z0-9_]/g, '').slice(0, 8).toUpperCase() || `DS${domains.length + 1}`;
    domains.push({ name: datasetName, crfPage, kind: classifyDomain(datasetName, crfPage), variables });
  }

  if (domains.length === 0) {
    messages.push({ severity: 'error', message: 'No CRF pages could be parsed from this workbook. Check that each sheet has a header row with a variable-name column.' });
  } else {
    const kinds = new Set(domains.map(d => d.kind));
    if (!kinds.has('disposition')) messages.push({ severity: 'warning', message: 'No disposition/completion page detected. Disposition drives every subject status — consider adding a DS page.' });
    if (!kinds.has('exposure')) messages.push({ severity: 'info', message: 'No exposure/dosing page detected. Screen-failure exclusion rules will still apply where relevant.' });
    messages.push({ severity: 'info', message: `Parsed ${domains.length} CRF page${domains.length === 1 ? '' : 's'} deterministically. Review the kind classification in the designer before generating.` });
  }

  const spec: EcrfSpec = { version: 'eCRFSpec.v0.1', sourceFile, studyName, domains };
  return { spec, domains, messages };
}
