'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle, BookOpen, CheckCircle2, Download, ExternalLink, FileJson,
  FileSpreadsheet, FileText, HardDrive, Loader2, Maximize2, MessageSquare,
  Minimize2, MonitorCheck, MousePointerClick, Play,
  RotateCcw, ServerCog, ShieldCheck, Terminal, Upload, XCircle,
} from 'lucide-react';

type ValidationMode = 'browser' | 'local';
type Severity = 'pass' | 'warning' | 'error' | 'info';

interface FileProfile {
  id: string;
  name: string;
  size: number;
  extension: string;
  domain: string;
  role: 'dataset' | 'define' | 'metadata' | 'unsupported';
  columns: string[];
  rowCount: number | null;
  note: string;
  parseError: string | null;
  file: File;
}

// One record-level violation instance (row from Issue_Details)
interface FindingRecord {
  dataset: string;
  rowNum: string;
  variable: string;
  value: string;
  extra: Record<string, string>;
}

// Grouped finding — one per unique rule+message combination
interface Finding {
  severity: Severity;
  scope: string;          // primary dataset / scope label
  rule: string;           // rule ID, e.g. CORE-000022
  message: string;        // human-readable rule description
  detail: string;         // brief summary line
  count: number;          // total number of violating records
  datasets: string[];     // all datasets this rule fired on
  records: FindingRecord[];
  executionStatus?: string;
}

interface LocalStatus {
  ok: boolean;
  message: string;
  engine?: string;
  python?: string;
  pythonVersion?: string;
  enginePython?: string;
}

const LOCAL_CORE_URL = 'http://127.0.0.1:8787';

const modeCards = [
  {
    key: 'browser' as const,
    title: 'Browser CORE Subset',
    icon: MonitorCheck,
    summary: 'Fast preflight checks. Files stay in this page session and are not uploaded.',
    detail: 'Best for package shape, metadata, Define-XML consistency, simple variable/value checks, and early review.',
    action: 'Click to use browser subset',
  },
  {
    key: 'local' as const,
    title: 'Local Python CORE',
    icon: ServerCog,
    summary: 'Use the Python CDISC CORE engine through a localhost bridge.',
    detail: 'Best for fuller rule coverage, XPT handling, CT cache use, and JSON reports from the official engine.',
    action: 'Click to use local Python CORE',
  },
];

const standardOptions = [
  ['sdtmig', 'SDTMIG'],
  ['adamig', 'ADaMIG'],
  ['sendig', 'SENDIG'],
  ['tig', 'TIG'],
  ['usdm', 'USDM'],
];

const versionHints: Record<string, string> = {
  sdtmig: '3-4',
  adamig: '1-3',
  sendig: '3-1',
  tig: '1-0',
  usdm: '3-0',
};

function bytesLabel(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function extensionOf(name: string) {
  const index = name.lastIndexOf('.');
  return index >= 0 ? name.slice(index + 1).toLowerCase() : '';
}

function stemOf(name: string) {
  return name.replace(/\.[^.]+$/, '');
}

function inferDomain(name: string) {
  const stem = stemOf(name).replace(/^_/, '');
  return stem.slice(0, 8).toUpperCase();
}

function roleForFile(name: string): FileProfile['role'] {
  const lower = name.toLowerCase();
  const ext = extensionOf(name);
  if (lower.includes('define') && ext === 'xml') return 'define';
  if (lower === '_datasets.csv' || lower === 'datasets.csv' || lower === '_variables.csv' || lower === 'variables.csv') return 'metadata';
  if (['csv', 'json', 'ndjson', 'xlsx', 'xpt'].includes(ext)) return 'dataset';
  return 'unsupported';
}

function readAsText(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Unable to read file.'));
    reader.readAsText(file);
  });
}

function readAsArrayBuffer(file: File) {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error || new Error('Unable to read file.'));
    reader.readAsArrayBuffer(file);
  });
}

function splitCsvLine(line: string) {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    const next = line[i + 1];
    if (ch === '"' && quoted && next === '"') {
      cell += '"';
      i += 1;
    } else if (ch === '"') {
      quoted = !quoted;
    } else if (ch === ',' && !quoted) {
      cells.push(cell.trim());
      cell = '';
    } else {
      cell += ch;
    }
  }
  cells.push(cell.trim());
  return cells;
}

function parseCsv(text: string, maxRows = 5000) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim().length > 0);
  const headers = lines.length ? splitCsvLine(lines[0]).map(h => h.trim().toUpperCase()) : [];
  const rows = lines.slice(1, maxRows + 1).map(splitCsvLine);
  return { headers, rows, rowCount: Math.max(lines.length - 1, 0), sampled: lines.length - 1 > maxRows };
}

function addFinding(
  findings: Finding[],
  severity: Severity,
  scope: string,
  rule: string,
  message: string,
  detail: string,
  records: FindingRecord[] = [],
) {
  findings.push({
    severity, scope, rule, message, detail,
    count: records.length || 1,
    datasets: [scope],
    records,
  });
}

function makeFinding(
  severity: Severity,
  scope: string,
  rule: string,
  message: string,
  detail: string,
  records: FindingRecord[] = [],
): Finding {
  return {
    severity,
    scope,
    rule,
    message,
    detail,
    count: records.length || 1,
    datasets: [scope],
    records,
  };
}

async function profileFile(file: File, forcedRole?: FileProfile['role']): Promise<FileProfile> {
  const ext = extensionOf(file.name);
  const role = forcedRole || roleForFile(file.name);
  const base: FileProfile = {
    id: `${file.name}-${file.size}-${file.lastModified}`,
    name: file.name,
    size: file.size,
    extension: ext,
    domain: inferDomain(file.name),
    role,
    columns: [],
    rowCount: null,
    note: '',
    parseError: null,
    file,
  };

  try {
    if (ext === 'csv') {
      const parsed = parseCsv(await readAsText(file));
      return { ...base, columns: parsed.headers, rowCount: parsed.rowCount, note: parsed.sampled ? 'Sampled first 5,000 rows for value checks.' : '' };
    }

    if (ext === 'json') {
      const json = JSON.parse(await readAsText(file)) as Record<string, unknown>;
      const columns = Array.isArray(json.columns)
        ? json.columns.map(col => typeof col === 'object' && col && 'name' in col ? String((col as { name: unknown }).name).toUpperCase() : '').filter(Boolean)
        : [];
      const rows = Array.isArray(json.rows) ? json.rows.length : null;
      const domain = typeof json.name === 'string' ? json.name.toUpperCase() : base.domain;
      return { ...base, columns, rowCount: rows, domain, note: columns.length ? 'Dataset-JSON structure detected.' : 'JSON parsed, but Dataset-JSON columns were not detected.' };
    }

    if (ext === 'ndjson') {
      const lines = (await readAsText(file)).split(/\r?\n/).filter(Boolean);
      const first = lines[0] ? JSON.parse(lines[0]) as Record<string, unknown> : {};
      return { ...base, columns: Object.keys(first).map(key => key.toUpperCase()), rowCount: lines.length, note: 'NDJSON columns inferred from first record.' };
    }

    if (ext === 'xlsx') {
      const XLSX = await import('xlsx');
      const workbook = XLSX.read(await readAsArrayBuffer(file), { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      const rows = firstSheetName ? XLSX.utils.sheet_to_json<string[]>(workbook.Sheets[firstSheetName], { header: 1, blankrows: false }) : [];
      const headers = Array.isArray(rows[0]) ? rows[0].map(value => String(value || '').trim().toUpperCase()).filter(Boolean) : [];
      return { ...base, columns: headers, rowCount: Math.max(rows.length - 1, 0), note: firstSheetName ? `Read first workbook sheet: ${firstSheetName}.` : 'Workbook had no readable sheets.' };
    }

    if (ext === 'xml') {
      const xml = await readAsText(file);
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      if (doc.getElementsByTagName('parsererror').length) {
        return { ...base, domain: 'DEFINE', role: 'define', parseError: 'Unable to parse Define-XML.', note: 'Unable to parse Define-XML.' };
      }
      const itemGroups = Array.from(doc.getElementsByTagName('*'))
        .filter(node => node.localName === 'ItemGroupDef')
        .map(node => node.getAttribute('Name') || '')
        .filter(Boolean);
      return { ...base, domain: 'DEFINE', role: 'define', columns: itemGroups.map(name => name.toUpperCase()), rowCount: itemGroups.length, note: 'Define-XML dataset names inferred from ItemGroupDef elements.' };
    }

    if (ext === 'xpt') {
      return { ...base, note: 'XPT binary parsing is reserved for Local Python CORE mode.' };
    }
  } catch (error) {
    return { ...base, note: error instanceof Error ? error.message : 'Unable to inspect file.' };
  }

  return base;
}

function validateBrowserSubset(files: FileProfile[], standard: string) {
  const findings: Finding[] = [];
  const datasets = files.filter(file => file.role === 'dataset');
  const define = files.find(file => file.role === 'define');
  const unsupported = files.filter(file => file.role === 'unsupported');
  const metadataNames = new Set(files.filter(file => file.role === 'metadata').map(file => file.name.toLowerCase()));
  const datasetDomains = datasets.map(file => file.domain).filter(Boolean);

  if (!files.length) {
    addFinding(findings, 'error', 'Upload', 'BROWSER-000', 'No files selected', 'Choose one or more datasets before running browser validation.');
    return findings;
  }

  if (datasets.length) {
    addFinding(findings, 'pass', 'Upload', 'BROWSER-001', 'Datasets loaded into page memory', `${datasets.length} dataset file(s) are available for client-side inspection.`);
  } else {
    addFinding(findings, 'error', 'Upload', 'BROWSER-001', 'No dataset files found', 'Define-XML alone is not enough for dataset validation.');
  }

  unsupported.forEach(file => {
    addFinding(findings, 'error', file.name, 'BROWSER-002', 'Unsupported file type', `.${file.extension || 'unknown'} is not part of this browser subset.`);
  });

  files.filter(file => file.extension === 'xpt').forEach(file => {
    addFinding(findings, 'info', file.name, 'BROWSER-003', 'XPT requires Local Python CORE', 'The browser subset does not parse SAS Transport v5 files. Use Local Python CORE for official XPT handling.');
  });

  if (datasets.some(file => file.extension === 'csv')) {
    if (!metadataNames.has('_datasets.csv') && !metadataNames.has('datasets.csv')) {
      addFinding(findings, 'warning', 'CSV package', 'BROWSER-010', 'Dataset metadata file not found', 'CORE CSV packages normally need _datasets.csv or datasets.csv for labels and filenames.');
    }
    if (!metadataNames.has('_variables.csv') && !metadataNames.has('variables.csv')) {
      addFinding(findings, 'warning', 'CSV package', 'BROWSER-011', 'Variable metadata file not found', 'CORE CSV packages normally need _variables.csv or variables.csv for variable labels and types.');
    }
  }

  const duplicateDomains = datasetDomains.filter((domain, index) => datasetDomains.indexOf(domain) !== index);
  [...new Set(duplicateDomains)].forEach(domain => {
    addFinding(findings, 'warning', domain, 'BROWSER-020', 'Duplicate dataset domain detected', 'Multiple uploaded datasets resolve to the same 8-character domain name.');
  });

  datasets.forEach(file => {
    if (file.domain.length > 8) {
      addFinding(findings, 'warning', file.name, 'BROWSER-021', 'Dataset name exceeds 8 characters', 'CDISC transport-style dataset names are expected to fit within 8 characters.');
    }
    if (!file.columns.length && file.extension !== 'xpt') {
      addFinding(findings, 'warning', file.name, 'BROWSER-030', 'No columns detected', file.note || 'The browser subset could not infer dataset variables.');
    }
    if (file.columns.length) {
      addFinding(findings, 'pass', file.domain, 'BROWSER-031', 'Variables detected', `${file.columns.length} variable(s), ${file.rowCount ?? 'unknown'} row(s).`);
    }
    if (standard !== 'usdm' && file.extension !== 'xpt' && !file.columns.includes('USUBJID') && !['TA', 'TE', 'TI', 'TS', 'TV'].includes(file.domain)) {
      addFinding(findings, 'warning', file.domain, 'BROWSER-032', 'USUBJID not detected', 'Most subject-level SDTM and ADaM datasets should include USUBJID.');
    }
    file.columns.filter(column => column.endsWith('FL')).forEach(column => {
      addFinding(findings, 'info', file.domain, 'BROWSER-040', `${column} is a flag variable`, 'Browser subset recommends checking flag values against Y/null conventions; Local Python CORE can apply richer rules.');
    });
  });

  if (define) {
    if (define.parseError) {
      addFinding(findings, 'error', 'Define-XML', 'BROWSER-049', 'Define-XML is not readable XML', define.parseError);
    } else {
      addFinding(findings, 'pass', 'Define-XML', 'BROWSER-050', 'Define-XML detected', `${define.rowCount ?? 0} ItemGroupDef dataset reference(s) found.`);
      datasets.filter(file => file.extension !== 'xpt').forEach(file => {
        if (define.columns.length && !define.columns.includes(file.domain)) {
          addFinding(findings, 'warning', file.domain, 'BROWSER-051', 'Dataset missing from Define-XML', `${file.domain} was uploaded but was not found as an ItemGroupDef Name.`);
        }
      });
    }
  } else {
    addFinding(findings, 'info', 'Define-XML', 'BROWSER-052', 'No Define-XML uploaded', 'Add Define-XML to check dataset names against submission metadata.');
  }

  return findings;
}

function severityStyle(severity: Severity) {
  if (severity === 'error') return { background: '#fee2e2', color: '#991b1b', border: '#fecaca' };
  if (severity === 'warning') return { background: 'var(--warning-bg)', color: 'var(--warning-text)', border: 'var(--warning-border)' };
  if (severity === 'pass') return { background: '#dcfce7', color: '#166534', border: '#bbf7d0' };
  return { background: '#e0f2fe', color: '#075985', border: '#bae6fd' };
}

function summarize(findings: Finding[]) {
  return findings.reduce(
    (acc, finding) => {
      acc[finding.severity] += 1;
      return acc;
    },
    { pass: 0, warning: 0, error: 0, info: 0 } as Record<Severity, number>,
  );
}

// Fields that are already captured in the structured FindingRecord — skip in "extra"
const KNOWN_RECORD_FIELDS = new Set([
  'Rule_ID','Rule','core_id','rule_id','RULE_ID',
  'Message','Description','message',
  'Dataset','Domain','dataset','domain',
  'Variable','variable','Column','column',
  'Value','value',
  'Sequence','Record','Row','row','seq','row_number','SEQUENCE',
]);

function normalizeLocalFindings(payload: unknown): Finding[] {
  const root = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  const reportValue = root.report ?? root;
  const report = reportValue && typeof reportValue === 'object' && !Array.isArray(reportValue) ? reportValue as Record<string, unknown> : {};
  const issueDetails = report.Issue_Details || report['Issue Details'] || report.issueDetails || report.issue_details;
  const rulesReport = report.Rules_Report || report['Rules Report'] || report.rulesReport || report.rules_report;
  const findings: Finding[] = [];

  if (Array.isArray(issueDetails) && issueDetails.length > 0) {
    // Group per-record violations by rule ID + message
    type RuleGroup = {
      severity: Severity;
      scope: string;
      rule: string;
      message: string;
      datasets: Set<string>;
      records: FindingRecord[];
      executionStatus?: string;
    };
    const groups = new Map<string, RuleGroup>();

    for (const item of issueDetails) {
      const row = item && typeof item === 'object' ? item as Record<string, unknown> : {};
      const ruleId = String(row.Rule_ID || row.Rule || row.core_id || row.rule_id || 'CORE-???');
      const message = String(row.Message || row.Description || row.message || 'CORE issue reported');
      const dataset = String(row.Dataset || row.Domain || row.dataset || row.domain || 'CORE');
      const variable = String(row.Variable || row.variable || row.Column || row.column || '');
      const value = String(row.Value || row.value || '');
      const rowNum = String(row.Sequence || row.Record || row.Row || row.row || row.seq || row.row_number || row.SEQUENCE || '');

      // Capture any other fields as "extra"
      const extra: Record<string, string> = {};
      for (const [k, v] of Object.entries(row)) {
        if (!KNOWN_RECORD_FIELDS.has(k)) extra[k] = String(v ?? '');
      }

      const groupKey = ruleId;
      if (!groups.has(groupKey)) {
        groups.set(groupKey, {
          severity: 'error',
          scope: dataset,
          rule: ruleId,
          message,
          datasets: new Set(),
          records: [],
        });
      }
      const g = groups.get(groupKey)!;
      g.datasets.add(dataset);
      g.records.push({ dataset, rowNum, variable, value, extra });
    }

    for (const g of groups.values()) {
      const datasetList = [...g.datasets];
      findings.push({
        severity: g.severity,
        scope: datasetList[0],
        rule: g.rule,
        message: g.message,
        detail: `${g.records.length} record${g.records.length !== 1 ? 's' : ''} affected · ${datasetList.join(', ')}`,
        count: g.records.length,
        datasets: datasetList,
        records: g.records,
      });
    }

    // Sort by count descending so highest-frequency issues surface first
    findings.sort((a, b) => b.count - a.count);
  }

  // Rules_Report: shows execution status of all evaluated rules (pass + fail)
  if (!findings.length && Array.isArray(rulesReport)) {
    for (const item of rulesReport) {
      const row = item && typeof item === 'object' ? item as Record<string, unknown> : {};
      const status = String(row.Status || row.status || '').toLowerCase();
      const hasIssue = status.includes('issue') || status.includes('error') || status.includes('fail');
      const count = Number(row.Count || row.count || row.Issues || row.issues || 0);
      findings.push({
        severity: hasIssue ? 'warning' : 'pass',
        scope: 'CORE',
        rule: String(row.Rule_ID || row.Rule || row.core_id || ''),
        message: String(row.Status || row.status || 'Rule completed'),
        detail: String(row.Message || row.message || 'Returned by local CORE.'),
        count: count || 1,
        datasets: ['CORE'],
        records: [],
        executionStatus: String(row.Status || row.status || ''),
      });
    }
  }

  // Flat array fallback
  if (!findings.length && Array.isArray(reportValue)) {
    for (const item of reportValue) {
      const row = item && typeof item === 'object' ? item as Record<string, unknown> : {};
      const status = String(row.Status || row.status || row.outcome || '').toLowerCase();
      findings.push({
        severity: status.includes('issue') || status.includes('error') || status.includes('fail') ? 'warning' : 'pass',
        scope: String(row.Dataset || row.Domain || row.dataset || 'CORE'),
        rule: String(row.Rule_ID || row.Rule || row.core_id || row.rule_id || ''),
        message: String(row.Message || row.Description || row.message || row.Status || row.status || 'Rule result'),
        detail: String(row.Variable || row.Record || row.detail || 'Returned by local CORE.'),
        count: 1,
        datasets: [String(row.Dataset || row.Domain || row.dataset || 'CORE')],
        records: [],
        executionStatus: String(row.Status || row.status || ''),
      });
    }
  }

  if (!findings.length) {
    addFinding(findings, 'info', 'Local CORE', 'LOCAL-000', 'Local CORE returned a report', 'The JSON report did not match the built-in normalizer; use the raw JSON download for full details.');
  }

  return findings;
}

function localFailureDetail(payload: unknown) {
  const root = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  if (root.error) return String(root.error);
  for (const value of [root.stderr, root.stdout]) {
    const lines = String(value || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (lines.length) return lines[lines.length - 1];
  }
  return String(root.message || 'Review local service logs.');
}

// ── FindingsTabs: 4-tab report view ────────────────────────────────────────
type FindingsTabId = 'summary' | 'issues' | 'details' | 'rules';

function FindingsTabs({
  findings,
  comments,
  onCommentChange,
}: {
  findings: Finding[];
  comments: Record<string, string>;
  onCommentChange: (key: string, value: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<FindingsTabId>('summary');
  const [selectedRule, setSelectedRule] = useState<string | null>(null);
  const [issueSearch, setIssueSearch] = useState('');
  const [detailSearch, setDetailSearch] = useState('');
  const [openComment, setOpenComment] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState<Severity | 'all'>('all');

  if (!findings.length) {
    return (
      <div className="rounded-lg p-8 text-center" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-faint)' }}>
        Run a validation mode to populate findings.
      </div>
    );
  }

  const totals = summarize(findings);
  const errorFindings = findings.filter(f => f.severity === 'error');
  const warnFindings  = findings.filter(f => f.severity === 'warning');

  // Dataset breakdown for summary tab
  const datasetMap = new Map<string, { error: number; warning: number; pass: number; info: number }>();
  for (const f of findings) {
    for (const ds of f.datasets) {
      if (!datasetMap.has(ds)) datasetMap.set(ds, { error: 0, warning: 0, pass: 0, info: 0 });
      datasetMap.get(ds)![f.severity] += f.count;
    }
  }

  // Filtered findings for Issue List
  const filteredFindings = findings.filter(f => {
    const matchesSeverity = severityFilter === 'all' || f.severity === severityFilter;
    const q = issueSearch.toLowerCase();
    const matchesSearch = !q || f.rule.toLowerCase().includes(q) || f.message.toLowerCase().includes(q) || f.datasets.join(' ').toLowerCase().includes(q);
    return matchesSeverity && matchesSearch;
  });

  // Selected finding for details tab
  const selectedFinding = selectedRule ? findings.find(f => f.rule === selectedRule) ?? null : null;
  const filteredRecords = selectedFinding ? selectedFinding.records.filter(r => {
    const q = detailSearch.toLowerCase();
    return !q || r.dataset.toLowerCase().includes(q) || r.rowNum.includes(q) || r.variable.toLowerCase().includes(q) || r.value.toLowerCase().includes(q);
  }) : [];

  // Extra columns for details tab
  const extraKeys = selectedFinding
    ? [...new Set(selectedFinding.records.flatMap(r => Object.keys(r.extra)))].slice(0, 5)
    : [];

  const TAB_STYLES = (id: FindingsTabId) => ({
    color: activeTab === id ? 'var(--accent-text)' : 'var(--text-muted)',
    borderBottom: activeTab === id ? '2px solid var(--accent)' : '2px solid transparent',
    background: activeTab === id ? 'var(--accent-muted)' : 'transparent',
  });

  return (
    <div className="flex flex-col min-h-0">
      {/* Tab bar */}
      <div className="flex items-center gap-0 border-b" style={{ borderColor: 'var(--divider)' }}>
        {([
          { id: 'summary' as FindingsTabId, label: 'Summary' },
          { id: 'issues'  as FindingsTabId, label: `Issue List (${findings.filter(f => f.severity === 'error' || f.severity === 'warning').length})` },
          { id: 'details' as FindingsTabId, label: selectedFinding ? `Details: ${selectedFinding.rule}` : 'Issue Details' },
          { id: 'rules'   as FindingsTabId, label: `Rules (${findings.length})` },
        ] as {id: FindingsTabId; label: string}[]).map(tab => (
          <button key={tab.id} type="button" onClick={() => setActiveTab(tab.id)}
            className="px-4 py-2.5 text-xs font-bold whitespace-nowrap transition"
            style={TAB_STYLES(tab.id)}>
            {tab.label}
          </button>
        ))}
      </div>

      {/* ── SUMMARY TAB ── */}
      {activeTab === 'summary' && (
        <div className="p-4 space-y-4 overflow-y-auto" style={{ maxHeight: '560px' }}>
          {/* Severity pills */}
          <div className="flex flex-wrap gap-2">
            {(['error','warning','pass','info'] as Severity[]).map(sev => {
              const st = severityStyle(sev);
              return (
                <div key={sev} className="rounded-xl px-4 py-3 flex flex-col items-center min-w-[80px]"
                  style={{ background: st.background, border: `1px solid ${st.border}` }}>
                  <span className="text-2xl font-black" style={{ color: st.color }}>{totals[sev]}</span>
                  <span className="text-[10px] font-black uppercase tracking-wider mt-0.5" style={{ color: st.color }}>{sev}</span>
                  {(sev === 'error' || sev === 'warning') && totals[sev] > 0 && (
                    <span className="text-[9px] mt-0.5" style={{ color: st.color }}>
                      {findings.filter(f => f.severity === sev).reduce((s, f) => s + f.count, 0)} records
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Top issues */}
          {[...errorFindings, ...warnFindings].length > 0 && (
            <div>
              <p className="text-xs font-black mb-2 uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Top Issues by Record Count</p>
              <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--inner-border)' }}>
                <table className="w-full text-xs">
                  <thead style={{ background: 'var(--surface-3)' }}>
                    <tr>
                      {['Rule ID', 'Description', 'Datasets', 'Records'].map(h => (
                        <th key={h} className="px-3 py-2 text-left font-black" style={{ color: 'var(--text-faint)', borderBottom: '1px solid var(--inner-border)' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[...errorFindings, ...warnFindings].slice(0, 10).map(f => {
                      const st = severityStyle(f.severity);
                      return (
                        <tr key={f.rule} style={{ borderTop: '1px solid var(--inner-border)', cursor: 'pointer' }}
                          className="hover:bg-[var(--accent-muted)] transition-colors"
                          onClick={() => { setSelectedRule(f.rule); setActiveTab('details'); }}>
                          <td className="px-3 py-2">
                            <span className="rounded px-1.5 py-0.5 font-mono text-[10px] font-bold" style={{ background: st.background, color: st.color }}>{f.rule}</span>
                          </td>
                          <td className="px-3 py-2 font-semibold" style={{ color: 'var(--text-primary)', maxWidth: '320px' }}>{f.message}</td>
                          <td className="px-3 py-2 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>{f.datasets.join(', ')}</td>
                          <td className="px-3 py-2 font-black text-right" style={{ color: f.severity === 'error' ? '#dc2626' : '#d97706' }}>{f.count}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Dataset breakdown */}
          {datasetMap.size > 0 && (
            <div>
              <p className="text-xs font-black mb-2 uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Dataset Breakdown</p>
              <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--inner-border)' }}>
                <table className="w-full text-xs">
                  <thead style={{ background: 'var(--surface-3)' }}>
                    <tr>
                      {['Dataset', 'Errors', 'Warnings', 'Pass', 'Info'].map(h => (
                        <th key={h} className="px-3 py-2 text-left font-black" style={{ color: 'var(--text-faint)', borderBottom: '1px solid var(--inner-border)' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[...datasetMap.entries()].sort((a, b) => (b[1].error + b[1].warning) - (a[1].error + a[1].warning)).map(([ds, counts]) => (
                      <tr key={ds} style={{ borderTop: '1px solid var(--inner-border)' }}>
                        <td className="px-3 py-2 font-mono font-bold" style={{ color: 'var(--text-primary)' }}>{ds}</td>
                        <td className="px-3 py-2 font-bold" style={{ color: counts.error ? '#dc2626' : 'var(--text-faint)' }}>{counts.error || '—'}</td>
                        <td className="px-3 py-2 font-bold" style={{ color: counts.warning ? '#d97706' : 'var(--text-faint)' }}>{counts.warning || '—'}</td>
                        <td className="px-3 py-2" style={{ color: counts.pass ? '#16a34a' : 'var(--text-faint)' }}>{counts.pass || '—'}</td>
                        <td className="px-3 py-2" style={{ color: 'var(--text-faint)' }}>{counts.info || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── ISSUE LIST TAB ── */}
      {activeTab === 'issues' && (
        <div className="flex flex-col min-h-0">
          <div className="p-3 flex flex-wrap gap-2 items-center" style={{ borderBottom: '1px solid var(--divider)' }}>
            <input
              type="text" placeholder="Search rule ID, description, dataset…"
              className="flex-1 min-w-[180px] text-xs rounded-lg px-3 py-1.5"
              style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}
              value={issueSearch} onChange={e => setIssueSearch(e.target.value)}
            />
            <div className="flex gap-1">
              {(['all','error','warning','pass','info'] as const).map(sev => {
                const active = severityFilter === sev;
                return (
                  <button key={sev} type="button" onClick={() => setSeverityFilter(sev)}
                    className="px-2.5 py-1 rounded text-[11px] font-bold transition"
                    style={sev === 'all'
                      ? { background: active ? 'var(--accent)' : 'var(--surface-3)', color: active ? '#fff' : 'var(--text-muted)', border: '1px solid var(--inner-border)' }
                      : (() => { const st = severityStyle(sev as Severity); return { background: active ? st.background : 'var(--surface-3)', color: active ? st.color : 'var(--text-muted)', border: `1px solid ${active ? st.border : 'var(--inner-border)'}` }; })()
                    }>
                    {sev === 'all' ? 'All' : sev.charAt(0).toUpperCase() + sev.slice(1)}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="overflow-y-auto" style={{ maxHeight: '500px' }}>
            <table className="w-full text-xs border-collapse">
              <thead style={{ background: 'var(--surface-3)', position: 'sticky', top: 0, zIndex: 1 }}>
                <tr>
                  {['Severity', 'Rule ID', 'Description', 'Datasets', 'Count', 'Note'].map(h => (
                    <th key={h} className="px-3 py-2 text-left font-black" style={{ color: 'var(--text-faint)', borderBottom: '2px solid var(--inner-border)' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredFindings.map(f => {
                  const st = severityStyle(f.severity);
                  const hasComment = Boolean(comments[f.rule]);
                  const isOpenC = openComment === f.rule;
                  return (
                    <React.Fragment key={f.rule}>
                      <tr style={{ borderTop: '1px solid var(--inner-border)', background: selectedRule === f.rule ? 'var(--accent-muted)' : undefined }}
                        className="hover:bg-[var(--accent-muted)] transition-colors cursor-pointer"
                        onClick={() => { setSelectedRule(f.rule); setActiveTab('details'); setDetailSearch(''); }}>
                        <td className="px-3 py-2">
                          <span className="rounded-full px-2 py-0.5 text-[10px] font-black uppercase" style={{ background: st.background, color: st.color, border: `1px solid ${st.border}` }}>{f.severity}</span>
                        </td>
                        <td className="px-3 py-2 font-mono font-bold" style={{ color: 'var(--accent-text)', whiteSpace: 'nowrap' }}>{f.rule}</td>
                        <td className="px-3 py-2 font-semibold" style={{ color: 'var(--text-primary)', maxWidth: '340px' }}>{f.message}</td>
                        <td className="px-3 py-2 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>{f.datasets.join(', ')}</td>
                        <td className="px-3 py-2 font-black text-right" style={{ color: f.severity === 'error' ? '#dc2626' : f.severity === 'warning' ? '#d97706' : 'var(--text-faint)' }}>{f.count}</td>
                        <td className="px-3 py-2" onClick={e => { e.stopPropagation(); setOpenComment(isOpenC ? null : f.rule); }}>
                          <button type="button"
                            className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded"
                            style={{ background: hasComment ? 'var(--accent-muted)' : 'var(--surface-2)', color: hasComment ? 'var(--accent-text)' : 'var(--text-faint)', border: `1px solid ${hasComment ? 'var(--accent-border)' : 'var(--divider)'}` }}>
                            <MessageSquare size={10} /> {hasComment ? 'Note' : '+'}
                          </button>
                        </td>
                      </tr>
                      {isOpenC && (
                        <tr style={{ borderTop: '1px solid var(--inner-border)' }}>
                          <td colSpan={6} className="px-4 py-2" style={{ background: 'var(--accent-muted)' }}>
                            <textarea rows={2} placeholder="Add comment / explanation for this rule…"
                              className="w-full text-xs rounded px-2 py-1.5 resize-y"
                              style={{ background: 'var(--surface-1)', border: '1px solid var(--accent-border)', color: 'var(--text-primary)', fontFamily: 'inherit' }}
                              value={comments[f.rule] ?? ''}
                              onChange={e => onCommentChange(f.rule, e.target.value)}
                            />
                            <button type="button" onClick={() => setOpenComment(null)}
                              className="mt-1 text-[11px] font-bold px-2.5 py-1 rounded"
                              style={{ background: 'var(--accent)', color: '#fff' }}>Save</button>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
                {!filteredFindings.length && (
                  <tr><td colSpan={6} className="px-4 py-8 text-center" style={{ color: 'var(--text-faint)' }}>No issues match the current filter.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── ISSUE DETAILS TAB ── */}
      {activeTab === 'details' && (
        <div className="flex flex-col min-h-0">
          {!selectedFinding ? (
            <div className="p-8 text-center" style={{ color: 'var(--text-faint)' }}>
              Select an issue from the <button type="button" className="font-bold underline" style={{ color: 'var(--accent-text)' }} onClick={() => setActiveTab('issues')}>Issue List</button> to see record-level details.
            </div>
          ) : (
            <>
              {/* Detail header */}
              <div className="p-3 space-y-2" style={{ borderBottom: '1px solid var(--divider)', background: 'var(--surface-3)' }}>
                <div className="flex flex-wrap items-start gap-2">
                  <button type="button" onClick={() => setActiveTab('issues')}
                    className="text-[11px] font-bold px-2 py-1 rounded"
                    style={{ background: 'var(--surface-2)', color: 'var(--text-muted)', border: '1px solid var(--divider)' }}>
                    ← Issue List
                  </button>
                  {(() => { const st = severityStyle(selectedFinding.severity); return <span className="rounded-full px-2.5 py-1 text-[10px] font-black uppercase" style={{ background: st.background, color: st.color, border: `1px solid ${st.border}` }}>{selectedFinding.severity}</span>; })()}
                  <span className="font-mono text-xs font-bold" style={{ color: 'var(--accent-text)' }}>{selectedFinding.rule}</span>
                  <span className="rounded px-2 py-0.5 text-[10px] font-black" style={{ background: '#fee2e2', color: '#dc2626' }}>{selectedFinding.count} records</span>
                </div>
                <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{selectedFinding.message}</p>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Datasets: {selectedFinding.datasets.join(', ')}</p>
                {/* Inline comment */}
                {comments[selectedFinding.rule] ? (
                  <div className="rounded px-2.5 py-1.5 text-xs italic flex items-start gap-1.5"
                    style={{ background: 'var(--accent-muted)', color: 'var(--accent-text)', border: '1px solid var(--accent-border)' }}>
                    <MessageSquare size={11} className="mt-0.5 shrink-0" />
                    {comments[selectedFinding.rule]}
                    <button type="button" className="ml-auto text-[10px] underline" onClick={() => setOpenComment(openComment === selectedFinding.rule ? null : selectedFinding.rule)}>edit</button>
                  </div>
                ) : (
                  <button type="button" onClick={() => setOpenComment(openComment === selectedFinding.rule ? null : selectedFinding.rule)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded"
                    style={{ background: 'var(--surface-2)', color: 'var(--text-faint)', border: '1px solid var(--divider)' }}>
                    <MessageSquare size={10} /> Add note / explanation
                  </button>
                )}
                {openComment === selectedFinding.rule && (
                  <div>
                    <textarea rows={2} placeholder="e.g. 'Known issue — AESER will be re-derived in v1.3'"
                      className="w-full text-xs rounded px-2 py-1.5 resize-y"
                      style={{ background: 'var(--surface-1)', border: '1px solid var(--accent-border)', color: 'var(--text-primary)', fontFamily: 'inherit' }}
                      value={comments[selectedFinding.rule] ?? ''}
                      onChange={e => onCommentChange(selectedFinding.rule, e.target.value)} />
                    <button type="button" onClick={() => setOpenComment(null)} className="mt-1 text-[11px] font-bold px-2.5 py-1 rounded" style={{ background: 'var(--accent)', color: '#fff' }}>Save</button>
                  </div>
                )}
                <input type="text" placeholder="Filter records…"
                  className="w-full text-xs rounded-lg px-3 py-1.5 mt-1"
                  style={{ background: 'var(--surface-2)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}
                  value={detailSearch} onChange={e => setDetailSearch(e.target.value)} />
              </div>
              {/* Records table */}
              {selectedFinding.records.length === 0 ? (
                <div className="p-6 text-center text-xs" style={{ color: 'var(--text-faint)' }}>No record-level detail available (browser-subset findings are aggregate only).</div>
              ) : (
                <div className="overflow-y-auto overflow-x-auto" style={{ maxHeight: '440px' }}>
                  <table className="w-full text-xs border-collapse" style={{ minWidth: '520px' }}>
                    <thead style={{ background: 'var(--surface-3)', position: 'sticky', top: 0, zIndex: 1 }}>
                      <tr>
                        {['#', 'Dataset', 'Row', 'Variable', 'Value', ...extraKeys].map(h => (
                          <th key={h} className="px-3 py-2 text-left font-black whitespace-nowrap" style={{ color: 'var(--text-faint)', borderBottom: '2px solid var(--inner-border)' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRecords.map((rec, ri) => (
                        <tr key={ri} style={{ borderTop: '1px solid var(--inner-border)', background: ri % 2 === 0 ? 'var(--surface-1)' : 'var(--surface-2)' }}>
                          <td className="px-3 py-1.5 font-mono" style={{ color: 'var(--text-faint)', whiteSpace: 'nowrap' }}>{ri + 1}</td>
                          <td className="px-3 py-1.5 font-mono font-bold" style={{ color: 'var(--accent-text)', whiteSpace: 'nowrap' }}>{rec.dataset}</td>
                          <td className="px-3 py-1.5 font-mono" style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{rec.rowNum || '—'}</td>
                          <td className="px-3 py-1.5 font-mono font-bold" style={{ color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>{rec.variable || '—'}</td>
                          <td className="px-3 py-1.5 font-mono" style={{ color: 'var(--text-muted)' }}>{rec.value || '—'}</td>
                          {extraKeys.map(k => (
                            <td key={k} className="px-3 py-1.5" style={{ color: 'var(--text-faint)' }}>{rec.extra[k] ?? '—'}</td>
                          ))}
                        </tr>
                      ))}
                      {!filteredRecords.length && (
                        <tr><td colSpan={5 + extraKeys.length} className="px-4 py-6 text-center" style={{ color: 'var(--text-faint)' }}>No records match the filter.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ── RULES TAB ── */}
      {activeTab === 'rules' && (
        <div className="overflow-y-auto" style={{ maxHeight: '560px' }}>
          <table className="w-full text-xs border-collapse">
            <thead style={{ background: 'var(--surface-3)', position: 'sticky', top: 0, zIndex: 1 }}>
              <tr>
                {['Rule ID', 'Description / Status', 'Severity', 'Datasets', 'Record Count', 'Note'].map(h => (
                  <th key={h} className="px-3 py-2 text-left font-black" style={{ color: 'var(--text-faint)', borderBottom: '2px solid var(--inner-border)' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {findings.map(f => {
                const st = severityStyle(f.severity);
                const hasComment = Boolean(comments[f.rule]);
                return (
                  <tr key={f.rule} style={{ borderTop: '1px solid var(--inner-border)' }}
                    className="hover:bg-[var(--accent-muted)] transition-colors">
                    <td className="px-3 py-2 font-mono font-bold whitespace-nowrap" style={{ color: 'var(--accent-text)' }}>{f.rule}</td>
                    <td className="px-3 py-2" style={{ color: 'var(--text-primary)', maxWidth: '320px' }}>
                      <p className="font-semibold">{f.message}</p>
                      {f.executionStatus && <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-faint)' }}>{f.executionStatus}</p>}
                    </td>
                    <td className="px-3 py-2">
                      <span className="rounded-full px-2 py-0.5 text-[10px] font-black uppercase" style={{ background: st.background, color: st.color, border: `1px solid ${st.border}` }}>{f.severity}</span>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>{f.datasets.join(', ')}</td>
                    <td className="px-3 py-2 font-black text-right" style={{ color: f.count > 0 && f.severity !== 'pass' ? '#dc2626' : 'var(--text-faint)' }}>
                      {f.severity === 'pass' ? '✓' : f.count}
                    </td>
                    <td className="px-3 py-2">
                      {hasComment ? (
                        <span className="text-[10px] italic" style={{ color: 'var(--accent-text)' }}>💬 {(comments[f.rule] || '').slice(0, 40)}{(comments[f.rule] || '').length > 40 ? '…' : ''}</span>
                      ) : (
                        <button type="button" onClick={() => { setSelectedRule(f.rule); setActiveTab('details'); }}
                          className="text-[10px] font-bold px-2 py-0.5 rounded"
                          style={{ background: 'var(--surface-2)', color: 'var(--text-faint)', border: '1px solid var(--divider)' }}>View</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function CoreValidationPage() {
  const [mode, setMode] = useState<ValidationMode>('browser');
  const [standard, setStandard] = useState('sdtmig');
  const [version, setVersion] = useState(versionHints.sdtmig);
  const [substandard, setSubstandard] = useState('sdtm');
  const [rules, setRules] = useState('');
  const [excludeRules, setExcludeRules] = useState('');
  const [profiles, setProfiles] = useState<FileProfile[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [rawLocalReport, setRawLocalReport] = useState<unknown | null>(null);
  const [isProfiling, setIsProfiling] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [localStatus, setLocalStatus] = useState<LocalStatus>({ ok: false, message: 'Not checked yet.' });
  const [findingsFullscreen, setFindingsFullscreen] = useState(false);
  // comments keyed by rule ID for per-finding annotation
  const [comments, setComments] = useState<Record<string, string>>({});
  const totals = useMemo(() => summarize(findings), [findings]);

  // ── Versioning state ───────────────────────────────────────────────────────
  type RunSummary = { id: string; label: string; mode: string; standard: string; version: string; totals: Record<string, number>; created_at: string };
  const [savedRuns, setSavedRuns] = useState<RunSummary[]>([]);
  const [runsLoaded, setRunsLoaded] = useState(false);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [isSavingRun, setIsSavingRun] = useState(false);
  const [runLabel, setRunLabel] = useState('');
  const [showRunHistory, setShowRunHistory] = useState(false);
  const commentSyncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load run history
  async function loadRuns() {
    try {
      const res = await fetch('/api/validation-runs');
      if (!res.ok) return;
      const data = await res.json() as { runs: RunSummary[] };
      setSavedRuns(data.runs);
      setRunsLoaded(true);
    } catch { /* silently ignore — user may not be logged in */ }
  }

  // Save current run
  async function saveCurrentRun() {
    if (!findings.length) return;
    setIsSavingRun(true);
    try {
      const res = await fetch('/api/validation-runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: runLabel.trim() || `Synthetic ${standard.toUpperCase()} ${version} - ${new Date().toLocaleString()}`,
          mode,
          standard,
          version,
          substandard,
          fileNames: profiles.map(p => p.name),
          findings,
          totals,
        }),
      });
      if (res.ok) {
        const data = await res.json() as { id: string };
        setActiveRunId(data.id);
        setRunLabel('');
        await loadRuns();
        setShowRunHistory(true);
      }
    } catch { /* ignore */ } finally {
      setIsSavingRun(false);
    }
  }

  // Load a saved run
  async function loadRun(runId: string) {
    try {
      const res = await fetch(`/api/validation-runs/${runId}`);
      if (!res.ok) return;
      const data = await res.json() as { run: { findings: Finding[]; mode: string; standard: string; version: string; label: string }; comments: Record<string, string> };
      setFindings(Array.isArray(data.run.findings) ? data.run.findings : []);
      setComments(data.comments || {});
      setActiveRunId(runId);
      setMode(data.run.mode as ValidationMode);
      setStandard(data.run.standard);
      setVersion(data.run.version);
      setRunLabel(data.run.label);
      setShowRunHistory(false);
    } catch { /* ignore */ }
  }

  // Delete a saved run
  async function deleteRun(runId: string) {
    try {
      await fetch(`/api/validation-runs/${runId}`, { method: 'DELETE' });
      if (activeRunId === runId) setActiveRunId(null);
      await loadRuns();
    } catch { /* ignore */ }
  }

  // Sync comment to DB when activeRunId is set (debounced)
  function handleCommentChange(key: string, value: string) {
    setComments(prev => ({ ...prev, [key]: value }));
    if (!activeRunId) return;
    if (commentSyncTimer.current) clearTimeout(commentSyncTimer.current);
    commentSyncTimer.current = setTimeout(async () => {
      try {
        await fetch(`/api/validation-runs/${activeRunId}/comments`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ findingKey: key, comment: value }),
        });
      } catch { /* ignore */ }
    }, 800);
  }

  // ESC to exit fullscreen
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') setFindingsFullscreen(false); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  async function onDatasetFilesSelected(fileList: FileList | null) {
    const files = Array.from(fileList || []);
    setIsProfiling(true);
    setFindings([]);
    setRawLocalReport(null);
    try {
      const next = await Promise.all(files.map(file => profileFile(file)));
      setProfiles(current => [...next.filter(profile => profile.role !== 'define'), ...current.filter(profile => profile.role === 'define')]);
    } finally {
      setIsProfiling(false);
    }
  }

  async function onDefineFileSelected(fileList: FileList | null) {
    const file = fileList?.[0];
    if (!file) return;
    if (extensionOf(file.name) !== 'xml') {
      setFindings([makeFinding('error', 'Define-XML', 'UPLOAD-XML', 'Define-XML must be an XML file', 'Choose a file with the .xml extension for the Define-XML attachment.')]);
      return;
    }
    setIsProfiling(true);
    setFindings([]);
    setRawLocalReport(null);
    try {
      const next = await profileFile(file, 'define');
      setProfiles(current => [...current.filter(profile => profile.role !== 'define'), next]);
    } finally {
      setIsProfiling(false);
    }
  }

  function clearSession() {
    setProfiles([]);
    setFindings([]);
    setRawLocalReport(null);
    setLocalStatus({ ok: false, message: 'Not checked yet.' });
  }

  async function runBrowserValidation() {
    setIsRunning(true);
    setRawLocalReport(null);
    setActiveRunId(null);
    setComments({});
    try {
      setFindings(validateBrowserSubset(profiles, standard));
    } finally {
      setIsRunning(false);
    }
  }

  async function checkLocalCore() {
    setIsRunning(true);
    try {
      const response = await fetch(`${LOCAL_CORE_URL}/health`, { method: 'GET' });
      const json = await response.json() as LocalStatus;
      setLocalStatus({
        ok: response.ok && Boolean(json.ok),
        message: json.message || 'Local service responded.',
        engine: json.engine,
        python: json.python,
        pythonVersion: json.pythonVersion,
        enginePython: json.enginePython,
      });
    } catch (error) {
      setLocalStatus({ ok: false, message: error instanceof Error ? error.message : 'Unable to reach local CORE service.' });
    } finally {
      setIsRunning(false);
    }
  }

  async function runLocalCore() {
    setIsRunning(true);
    setRawLocalReport(null);
    setActiveRunId(null);
    setComments({});
    try {
      const body = new FormData();
      body.append('standard', standard);
      body.append('version', version);
      body.append('substandard', substandard);
      body.append('rules', rules);
      body.append('excludeRules', excludeRules);
      profiles.forEach(profile => {
        if (profile.role === 'define') body.append('defineXml', profile.file, profile.name);
        if (profile.role === 'dataset' || profile.role === 'metadata') body.append('datasets', profile.file, profile.name);
      });
      const response = await fetch(`${LOCAL_CORE_URL}/validate`, { method: 'POST', body });
      const json = await response.json();
      setRawLocalReport(json);
      if (!response.ok) {
        setFindings([makeFinding('error', 'Local CORE', 'LOCAL-500', 'Local CORE validation failed', localFailureDetail(json))]);
      } else {
        setFindings(normalizeLocalFindings(json));
      }
    } catch (error) {
      setFindings([makeFinding('error', 'Local CORE', 'LOCAL-001', 'Unable to call local CORE service', error instanceof Error ? error.message : 'Start the local Python CORE bridge and try again.')]);
    } finally {
      setIsRunning(false);
    }
  }

  function downloadJson() {
    const payload = {
      generatedAt: new Date().toISOString(),
      mode,
      standard,
      version,
      files: profiles.map(({ file, ...profile }) => {
        void file;
        return profile;
      }),
      findings: findings.map(f => ({ ...f, comment: comments[f.rule] || '' })),
      localReport: rawLocalReport,
      privacy: 'Uploaded dataset File objects are not stored in IndexedDB/localStorage and are not sent to this Next.js app.',
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `synthetic-core-validation-${mode}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function downloadCsv() {
    const q = (s: string) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    // Summary section: one row per unique finding
    const summaryHeader = ['#', 'Severity', 'Rule ID', 'Description', 'Datasets', 'Record Count', 'Comment'];
    const summaryRows = findings.map((f, i) => [
      String(i + 1),
      f.severity,
      f.rule,
      f.message,
      f.datasets.join('; '),
      String(f.count),
      comments[f.rule] || '',
    ].map(q).join(','));

    // Details section: one row per violating record
    const detailHeader = ['Rule ID', 'Dataset', 'Row', 'Variable', 'Value'];
    const detailRows: string[] = [];
    for (const f of findings) {
      for (const rec of f.records) {
        detailRows.push([f.rule, rec.dataset, rec.rowNum, rec.variable, rec.value].map(q).join(','));
      }
    }

    const lines = [
      '# ISSUE SUMMARY',
      summaryHeader.map(q).join(','),
      ...summaryRows,
      '',
      '# RECORD DETAILS',
      detailHeader.map(q).join(','),
      ...detailRows,
    ];

    const csv = lines.join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `synthetic-core-validation-${mode}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const canRun = profiles.some(profile => profile.role === 'dataset');

  return (
    <div className="max-w-7xl mx-auto py-6 md:py-10 space-y-6 px-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div />
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <span className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-black uppercase tracking-wider" style={{ background: '#ecfeff', color: '#155e75', border: '1px solid #a5f3fc' }}>
            <ShieldCheck size={14} /> No app-side dataset persistence
          </span>
        </div>
      </div>

      <section className="rounded-lg overflow-hidden" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)', borderLeft: '3px solid var(--accent)' }}>
        <div className="grid grid-cols-1 lg:grid-cols-[1.05fr_0.95fr]">
          <div className="p-6 md:p-8">
            <div className="text-[11px] font-black uppercase tracking-wider" style={{ color: 'var(--accent-text)' }}>Synthetic Data Validation Workspace</div>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <h1 className="text-3xl md:text-5xl font-black" style={{ color: 'var(--text-primary)' }}>CORE Validation</h1>
              <Link href="/instructions" className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-bold"
                style={{ background: 'var(--surface-3)', color: 'var(--accent-text)', border: '1px solid var(--inner-border)' }}>
                <BookOpen size={15} /> Instructions
              </Link>
            </div>
            <p className="mt-3 max-w-3xl text-sm md:text-base leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Validate generated or uploaded SDTM packages through either a browser-only CORE subset or a local Python bridge to the CDISC CORE rules engine.
            </p>
          </div>
          <div className="p-6 md:p-8 space-y-3" style={{ background: 'var(--surface-1)', borderLeft: '1px solid var(--card-border)' }}>
            <div className="flex gap-3">
              <HardDrive size={20} style={{ color: 'var(--accent-text)' }} />
              <div>
                <h2 className="text-sm font-black" style={{ color: 'var(--text-primary)' }}>GxP-friendly handling</h2>
                <p className="mt-1 text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  The browser path keeps files in transient page state. The local Python path sends files only to 127.0.0.1, where the bridge creates temporary files required by CORE and deletes them after the run.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {modeCards.map(card => {
          const Icon = card.icon;
          const selected = mode === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setMode(card.key)}
              aria-pressed={selected}
              className="group relative text-left rounded-lg p-5 transition hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-offset-2"
              style={{
                background: selected ? 'var(--accent-muted)' : 'var(--surface-2)',
                border: `2px solid ${selected ? 'var(--accent)' : 'var(--card-border)'}`,
                boxShadow: selected ? '0 0 0 1px var(--accent-border)' : 'none',
              }}
            >
              <span
                className="absolute right-4 top-4 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wider"
                style={{
                  background: selected ? 'var(--accent)' : 'var(--surface-3)',
                  color: selected ? '#fff' : 'var(--text-faint)',
                  border: `1px solid ${selected ? 'var(--accent)' : 'var(--inner-border)'}`,
                }}
              >
                {selected ? 'Selected' : 'Select'}
              </span>
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-lg flex items-center justify-center" style={{ background: selected ? 'var(--accent)' : 'var(--surface-3)' }}>
                  <Icon size={21} style={{ color: selected ? '#fff' : 'var(--accent-text)' }} />
                </div>
                <div className="pr-20">
                  <h2 className="font-black" style={{ color: 'var(--text-primary)' }}>{card.title}</h2>
                  <p className="mt-1 text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>{card.summary}</p>
                  <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>{card.detail}</p>
                  <div className="mt-4 inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-black" style={{ background: selected ? 'var(--surface-3)' : 'var(--surface-3)', color: 'var(--accent-text)', border: `1px solid ${selected ? 'var(--accent-border)' : 'var(--inner-border)'}` }}>
                    <MousePointerClick size={14} /> {card.action}
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </section>

      <section className="grid grid-cols-1 xl:grid-cols-[0.85fr_1.15fr] gap-5">
        <div className="space-y-5">
          <div className="rounded-lg p-5 space-y-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
            <div className="flex items-center gap-2">
              <Upload size={18} style={{ color: 'var(--accent-text)' }} />
              <h2 className="font-black" style={{ color: 'var(--text-primary)' }}>Validation Inputs</h2>
            </div>
            <div className="grid gap-3">
              <label className="block rounded-lg p-4 cursor-pointer" style={{ border: '1px dashed var(--inner-border)', background: 'var(--surface-3)' }}>
                <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Upload datasets</span>
                <span className="block mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>CSV, Dataset-JSON, NDJSON, XLSX, or XPT. Select multiple datasets and CSV metadata files together.</span>
                <input
                  className="mt-3 block w-full text-sm"
                  type="file"
                  multiple
                  accept=".csv,.json,.ndjson,.xlsx,.xpt"
                  onChange={event => onDatasetFilesSelected(event.currentTarget.files)}
                />
              </label>
              <label className="block rounded-lg p-4 cursor-pointer" style={{ border: '1px dashed var(--inner-border)', background: 'var(--surface-3)' }}>
                <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Attach Define-XML</span>
                <span className="block mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>Optional <code>define.xml</code>; it stays attached when you replace your dataset selection.</span>
                <input
                  className="mt-3 block w-full text-sm"
                  type="file"
                  accept=".xml,application/xml,text/xml"
                  onChange={event => onDefineFileSelected(event.currentTarget.files)}
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                Standard
                <select
                  className="mt-1 w-full rounded-lg px-3 py-2 text-sm"
                  value={standard}
                  onChange={event => {
                    setStandard(event.target.value);
                    setVersion(versionHints[event.target.value] || '');
                  }}
                  style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}
                >
                  {standardOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                Version
                <input
                  className="mt-1 w-full rounded-lg px-3 py-2 text-sm"
                  value={version}
                  onChange={event => setVersion(event.target.value)}
                  style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}
                />
              </label>
              <label className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                Substandard
                <select
                  className="mt-1 w-full rounded-lg px-3 py-2 text-sm"
                  value={substandard}
                  onChange={event => setSubstandard(event.target.value)}
                  style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }}
                >
                  {['sdtm', 'adam', 'send', 'cdash'].map(value => <option key={value} value={value}>{value.toUpperCase()}</option>)}
                </select>
              </label>
              <div className="flex items-end gap-2">
                <button
                  type="button"
                  onClick={mode === 'browser' ? runBrowserValidation : runLocalCore}
                  disabled={!canRun || isRunning || isProfiling}
                  className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-black disabled:opacity-50"
                  style={{ background: 'var(--accent)', color: '#fff' }}
                >
                  {isRunning ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                  Run
                </button>
                <button
                  type="button"
                  onClick={clearSession}
                  className="inline-flex min-h-10 items-center justify-center rounded-lg px-3"
                  title="Clear validation session"
                  style={{ background: 'var(--surface-3)', color: 'var(--text-primary)', border: '1px solid var(--inner-border)' }}
                >
                  <RotateCcw size={16} />
                </button>
              </div>
            </div>

            {mode === 'local' && (
              <div className="rounded-lg p-4 space-y-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-black" style={{ color: 'var(--text-primary)' }}>Local bridge</h3>
                    <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                      Start the bridge from your local bridge folder, then check connection. Files are posted to localhost only.
                    </p>
                  </div>
                  <button type="button" onClick={checkLocalCore} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-black" style={{ background: 'var(--accent-muted)', color: 'var(--accent-text)', border: '1px solid var(--accent-border)' }}>
                    Check
                  </button>
                </div>
                <div className="grid gap-3">
                  <div className="rounded-lg p-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
                    <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider" style={{ color: 'var(--text-primary)' }}>
                      <Terminal size={14} /> Start command
                    </div>
                    <pre className="mt-2 overflow-auto rounded-md p-3 text-xs" style={{ background: '#0f172a', color: '#e2e8f0' }}>{`cd C:\\path\\to\\cdisc-rules-engine-main
.\\.venv\\Scripts\\python.exe core.py update-cache
cd C:\\path\\to\\bridge-folder
$env:CORE_ENGINE_DIR = "C:\\path\\to\\cdisc-rules-engine-main"
python core-local-service.py`}</pre>
                    <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                      CORE validation requires its cached rules. Run <code>update-cache</code> once after installation and again when you need updated rules. Keep the bridge terminal open while validating.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <a
                      href="/api/core-local-service"
                      className="inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-black"
                      style={{ background: 'var(--accent-muted)', color: 'var(--accent-text)', border: '1px solid var(--accent-border)' }}
                    >
                      <Download size={14} /> Download bridge script
                    </a>
                    <a
                      href="https://github.com/cdisc-org/cdisc-rules-engine/archive/refs/heads/main.zip"
                      className="inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-black"
                      style={{ background: 'var(--surface-3)', color: 'var(--accent-text)', border: '1px solid var(--inner-border)' }}
                    >
                      <Download size={14} /> Download CDISC CORE
                    </a>
                    <a
                      href="https://github.com/cdisc-org/cdisc-rules-engine"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-black sm:col-span-2"
                      style={{ background: 'var(--surface-3)', color: 'var(--text-primary)', border: '1px solid var(--inner-border)' }}
                    >
                      <ExternalLink size={14} /> Open CDISC CORE GitHub repository
                    </a>
                  </div>
                  <div className="rounded-lg p-3 text-xs leading-relaxed" style={{ background: 'var(--warning-bg)', color: 'var(--warning-body)', border: '1px solid var(--warning-border)' }}>
                    Unzip or clone CDISC CORE, then point <code>CORE_ENGINE_DIR</code> to the folder that contains <code>core.py</code>. This CORE source release requires Python 3.12; install its <code>requirements.txt</code> into <code>&lt;CORE_ENGINE_DIR&gt;\.venv</code>. The bridge automatically uses that environment when it is present, or you can set <code>CORE_PYTHON</code> explicitly.
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs font-bold" style={{ color: localStatus.ok ? '#166534' : '#991b1b' }}>
                  {localStatus.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                  {localStatus.message}{localStatus.engine ? ` (${localStatus.engine})` : ''}
                </div>
                {localStatus.python && (
                  <div className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    Bridge Python: <code>{localStatus.python}</code>{localStatus.pythonVersion ? ` (${localStatus.pythonVersion})` : ''}
                  </div>
                )}
                {localStatus.enginePython && (
                  <div className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    Engine Python: <code>{localStatus.enginePython}</code>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                    Include rules
                    <input className="mt-1 w-full rounded-lg px-3 py-2 text-sm" placeholder="CORE-000001, CORE-000351" value={rules} onChange={event => setRules(event.target.value)} style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }} />
                  </label>
                  <label className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                    Exclude rules
                    <input className="mt-1 w-full rounded-lg px-3 py-2 text-sm" placeholder="CORE-000123" value={excludeRules} onChange={event => setExcludeRules(event.target.value)} style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)', color: 'var(--text-primary)' }} />
                  </label>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-lg p-5" style={{ background: '#fef2f2', border: '1px solid #fecaca' }}>
            <div className="flex items-start gap-2">
              <AlertTriangle size={18} className="mt-0.5" style={{ color: '#b91c1c' }} />
              <div>
                <h2 className="text-sm font-black" style={{ color: '#991b1b' }}>Validation boundary</h2>
                <p className="mt-1 text-sm leading-relaxed" style={{ color: '#7f1d1d' }}>
                  Browser subset results are preflight findings, not a replacement for the official CORE engine. Local Python CORE is closer to formal validation, but outputs still require qualified review.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-5">
          <div className="rounded-lg p-5" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <FileText size={18} style={{ color: 'var(--accent-text)' }} />
                <h2 className="font-black" style={{ color: 'var(--text-primary)' }}>Loaded Files</h2>
              </div>
              <span className="text-xs font-bold" style={{ color: 'var(--text-faint)' }}>{profiles.length} file(s)</span>
            </div>
            <div className="mt-4 overflow-auto rounded-lg" style={{ border: '1px solid var(--inner-border)' }}>
              <table className="w-full text-left text-sm">
                <thead style={{ background: 'var(--surface-3)', color: 'var(--text-muted)' }}>
                  <tr>
                    {['File', 'Role', 'Domain', 'Rows', 'Columns', 'Size'].map(label => <th key={label} className="px-3 py-2 font-black">{label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {profiles.map(profile => (
                    <tr key={profile.id} style={{ borderTop: '1px solid var(--inner-border)' }}>
                      <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>
                        <div className="font-bold">{profile.name}</div>
                        {profile.note && <div className="text-xs" style={{ color: 'var(--text-faint)' }}>{profile.note}</div>}
                      </td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-muted)' }}>{profile.role}</td>
                      <td className="px-3 py-2 font-mono text-xs" style={{ color: 'var(--text-muted)' }}>{profile.domain}</td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-muted)' }}>{profile.rowCount ?? '-'}</td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-muted)' }}>{profile.columns.length}</td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-muted)' }}>{bytesLabel(profile.size)}</td>
                    </tr>
                  ))}
                  {!profiles.length && (
                    <tr>
                      <td colSpan={6} className="px-3 py-8 text-center text-sm" style={{ color: 'var(--text-faint)' }}>
                        {isProfiling ? 'Inspecting selected files...' : 'No files loaded yet.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* ── Findings panel (can go fullscreen) ── */}
          {findingsFullscreen && (
            <div className="fixed inset-0 z-[60] flex flex-col" style={{ background: 'var(--surface-0)' }}>
              {/* fullscreen header */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 flex-shrink-0"
                style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--card-border)' }}>
                <div className="flex items-center gap-2">
                  <FileJson size={18} style={{ color: 'var(--accent-text)' }} />
                  <h2 className="font-black" style={{ color: 'var(--text-primary)' }}>Findings</h2>
                  <span className="text-xs ml-1" style={{ color: 'var(--text-faint)' }}>{findings.length} total</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(['error', 'warning', 'pass', 'info'] as Severity[]).map(sev => {
                    const st = severityStyle(sev);
                    return <span key={sev} className="rounded-full px-2.5 py-1 text-[11px] font-black uppercase" style={{ background: st.background, color: st.color, border: `1px solid ${st.border}` }}>{sev}: {totals[sev]}</span>;
                  })}
                  <button type="button" onClick={downloadJson} disabled={!findings.length} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-black disabled:opacity-50" style={{ background: 'var(--surface-3)', color: 'var(--text-primary)', border: '1px solid var(--inner-border)' }}>
                    <Download size={13} /> JSON
                  </button>
                  <button type="button" onClick={downloadCsv} disabled={!findings.length} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-black disabled:opacity-50" style={{ background: 'var(--surface-3)', color: 'var(--text-primary)', border: '1px solid var(--inner-border)' }}>
                    <FileSpreadsheet size={13} /> CSV
                  </button>
                  <button type="button" onClick={() => setFindingsFullscreen(false)}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold"
                    style={{ background: 'linear-gradient(135deg,#dc2626,#b91c1c)', color: '#fff' }}>
                    <Minimize2 size={13} /> Exit
                  </button>
                </div>
              </div>
              {/* fullscreen findings list */}
              <div className="flex-1 overflow-y-auto p-5">
                <FindingsTabs findings={findings} comments={comments} onCommentChange={handleCommentChange} />
              </div>
            </div>
          )}

          <div className="rounded-lg p-5" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <FileJson size={18} style={{ color: 'var(--accent-text)' }} />
                <h2 className="font-black" style={{ color: 'var(--text-primary)' }}>Findings</h2>
                {findings.length > 0 && (
                  <span className="text-xs" style={{ color: 'var(--text-faint)' }}>{findings.length} total</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(['error', 'warning', 'pass', 'info'] as Severity[]).map(severity => {
                  const style = severityStyle(severity);
                  return (
                    <span key={severity} className="rounded-full px-2.5 py-1 text-[11px] font-black uppercase" style={{ background: style.background, color: style.color, border: `1px solid ${style.border}` }}>
                      {severity}: {totals[severity]}
                    </span>
                  );
                })}
                <button type="button" onClick={downloadJson} disabled={!findings.length} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-black disabled:opacity-50" style={{ background: 'var(--surface-3)', color: 'var(--text-primary)', border: '1px solid var(--inner-border)' }}>
                  <Download size={13} /> JSON
                </button>
                <button type="button" onClick={downloadCsv} disabled={!findings.length} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-black disabled:opacity-50" style={{ background: 'var(--surface-3)', color: 'var(--text-primary)', border: '1px solid var(--inner-border)' }}>
                  <FileSpreadsheet size={13} /> CSV
                </button>
                <button type="button" onClick={() => setFindingsFullscreen(true)} disabled={!findings.length}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                  title="Expand findings to full screen"
                  style={{ background: 'linear-gradient(135deg,#0f766e,#2563eb)', color: '#fff' }}>
                  <Maximize2 size={13} /> Expand
                </button>
              </div>
            </div>
            {/* 4-tab findings panel */}
            <div className="mt-4">
              <FindingsTabs findings={findings} comments={comments} onCommentChange={handleCommentChange} />
            </div>
          </div>
        </div>
      </section>
      {/* ── Validation Run History ── */}
      <section className="rounded-lg p-5 space-y-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileText size={18} style={{ color: 'var(--accent-text)' }} />
            <h2 className="font-black" style={{ color: 'var(--text-primary)' }}>Validation Run History</h2>
            {activeRunId && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full" style={{ background: 'var(--accent-muted)', color: 'var(--accent-text)', border: '1px solid var(--accent-border)' }}>Run saved</span>}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button type="button"
              onClick={() => { if (!runsLoaded) loadRuns(); setShowRunHistory(v => !v); }}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold"
              style={{ background: 'var(--surface-3)', color: 'var(--text-primary)', border: '1px solid var(--inner-border)' }}>
              {showRunHistory ? 'Hide History' : `Show History${savedRuns.length ? ` (${savedRuns.length})` : ''}`}
            </button>
          </div>
        </div>

        {/* Save current run */}
        {findings.length > 0 && !activeRunId && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg p-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
            <input
              type="text"
              placeholder={`Label this run (e.g. "v1 SDTM pre-submission")`}
              className="flex-1 min-w-[200px] text-sm rounded-lg px-3 py-2"
              style={{ background: 'var(--surface-2)', border: '1px solid var(--divider)', color: 'var(--text-primary)' }}
              value={runLabel}
              onChange={e => setRunLabel(e.target.value)}
            />
            <button type="button" onClick={saveCurrentRun} disabled={isSavingRun}
              className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-black disabled:opacity-50"
              style={{ background: 'linear-gradient(135deg,#0f766e,#2563eb)', color: '#fff' }}>
              {isSavingRun ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
              Save Run
            </button>
          </div>
        )}

        {/* Run list */}
        {showRunHistory && (
          <div>
            {!runsLoaded && (
              <button type="button" onClick={loadRuns} className="text-xs font-bold px-3 py-1.5 rounded-lg" style={{ background: 'var(--surface-3)', color: 'var(--text-primary)', border: '1px solid var(--inner-border)' }}>
                Load history
              </button>
            )}
            {runsLoaded && savedRuns.length === 0 && (
              <p className="text-sm" style={{ color: 'var(--text-faint)' }}>No saved runs yet. Run a validation and click &ldquo;Save Run&rdquo; to start tracking.</p>
            )}
            {runsLoaded && savedRuns.length > 0 && (
              <div className="overflow-auto rounded-lg" style={{ border: '1px solid var(--inner-border)' }}>
                <table className="w-full text-xs">
                  <thead style={{ background: 'var(--surface-3)' }}>
                    <tr>
                      {['Label', 'Standard', 'Mode', 'Errors', 'Warnings', 'Date', ''].map(h => (
                        <th key={h} className="px-3 py-2 text-left font-black" style={{ color: 'var(--text-faint)', borderBottom: '1px solid var(--inner-border)' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {savedRuns.map(run => {
                      const t = run.totals as Record<string, number>;
                      const isActive = run.id === activeRunId;
                      return (
                        <tr key={run.id} style={{ borderTop: '1px solid var(--inner-border)', background: isActive ? 'var(--accent-muted)' : undefined }}>
                          <td className="px-3 py-2 font-bold" style={{ color: isActive ? 'var(--accent-text)' : 'var(--text-primary)', maxWidth: '220px' }}>
                            {run.label || <span style={{ color: 'var(--text-faint)' }}>Untitled</span>}
                          </td>
                          <td className="px-3 py-2 font-mono" style={{ color: 'var(--text-muted)' }}>{run.standard.toUpperCase()} {run.version}</td>
                          <td className="px-3 py-2" style={{ color: 'var(--text-muted)' }}>{run.mode}</td>
                          <td className="px-3 py-2 font-bold" style={{ color: t.error ? '#dc2626' : 'var(--text-faint)' }}>{t.error ?? 0}</td>
                          <td className="px-3 py-2 font-bold" style={{ color: t.warning ? '#d97706' : 'var(--text-faint)' }}>{t.warning ?? 0}</td>
                          <td className="px-3 py-2" style={{ color: 'var(--text-faint)' }}>{new Date(run.created_at).toLocaleString()}</td>
                          <td className="px-3 py-2">
                            <div className="flex gap-2">
                              <button type="button" onClick={() => loadRun(run.id)} disabled={isActive}
                                className="text-[11px] font-bold px-2 py-1 rounded disabled:opacity-40"
                                style={{ background: 'var(--accent-muted)', color: 'var(--accent-text)', border: '1px solid var(--accent-border)' }}>
                                {isActive ? 'Active' : 'Load'}
                              </button>
                              <button type="button" onClick={() => deleteRun(run.id)}
                                className="text-[11px] font-bold px-2 py-1 rounded"
                                style={{ background: '#fee2e2', color: '#dc2626', border: '1px solid #fecaca' }}>
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

    </div>
  );
}
