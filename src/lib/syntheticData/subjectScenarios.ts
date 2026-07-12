// ============================================================
// SYNTHETIC DATA GENERATOR — SUBJECT SCENARIOS + DETERMINISTIC ENGINE
// ------------------------------------------------------------
// Keeps the original raw-generator core logic: exactly 5 subjects,
// one per disposition status, with clinically-correct behavior. But
// instead of 5 blind AI agents, the data is built DETERMINISTICALLY
// from an imported eCRF spec, so the disposition rules are guaranteed
// (a screen failure simply never gets exposure records, etc.).
//
// Output is consumable two ways:
//   1. buildCheckStudy()  -> fed straight into checkGoldenRules()
//   2. generateRawDatasets() -> records + SAS code for download
// ============================================================
import type { EcrfSpec, EcrfDomain, EcrfVariable, DomainKind } from './types';
import type { CheckStudy, CheckDomain, DispositionStatus } from './goldenRules';

// ── Visit schedule (fixed, deterministic) ──────────────────
export interface ScheduledVisit {
  name: string;
  visitNum: number;
  date: string;     // yyyy-mm-dd
  phase: 'screening' | 'baseline' | 'treatment' | 'followup';
}

export const VISIT_SCHEDULE: ScheduledVisit[] = [
  { name: 'Screening', visitNum: 1, date: '2024-01-15', phase: 'screening' },
  { name: 'Baseline / Randomization', visitNum: 2, date: '2024-01-22', phase: 'baseline' },
  { name: 'Visit 2', visitNum: 3, date: '2024-02-19', phase: 'treatment' },
  { name: 'Visit 3', visitNum: 4, date: '2024-03-18', phase: 'treatment' },
  { name: 'Visit 4', visitNum: 5, date: '2024-04-15', phase: 'treatment' },
  { name: 'End of Treatment', visitNum: 6, date: '2024-05-13', phase: 'treatment' },
  { name: 'Follow-up', visitNum: 7, date: '2024-06-10', phase: 'followup' },
];

// ── The 5 subjects, one per disposition ────────────────────
export interface SubjectScenario {
  subjectId: string;
  disposition: DispositionStatus;
  dsDecod: string;          // disposition decode value
  label: string;            // short human label
  reachVisitIndex: number;  // last VISIT_SCHEDULE index the subject reaches (inclusive)
  randomized: boolean;
  // RFENDTC source: 'none' (ongoing), or the visit index whose date is the reference end
  referenceEndVisitIndex: number | null;
}

export const SUBJECTS: SubjectScenario[] = [
  { subjectId: '101-001', disposition: 'SCREEN FAILURE', dsDecod: 'SCREEN FAILURE', label: 'Screen Failure', reachVisitIndex: 0, randomized: false, referenceEndVisitIndex: null },
  { subjectId: '101-002', disposition: 'ONGOING', dsDecod: 'ONGOING', label: 'Enrolled & Ongoing', reachVisitIndex: 2, randomized: true, referenceEndVisitIndex: null },
  { subjectId: '101-003', disposition: 'COMPLETED', dsDecod: 'COMPLETED', label: 'Enrolled & Completed', reachVisitIndex: 5, randomized: true, referenceEndVisitIndex: 5 },
  { subjectId: '101-004', disposition: 'DISCONTINUED', dsDecod: 'WITHDREW CONSENT', label: 'Enrolled & Discontinued', reachVisitIndex: 2, randomized: true, referenceEndVisitIndex: 2 },
  { subjectId: '101-005', disposition: 'FOLLOW-UP', dsDecod: 'ONGOING', label: 'Dosed, in Follow-up', reachVisitIndex: 6, randomized: true, referenceEndVisitIndex: 6 },
];

const SCREENING = VISIT_SCHEDULE[0];
const BASELINE = VISIT_SCHEDULE[1];

function subjReferenceStart(s: SubjectScenario): string | undefined {
  return s.randomized ? BASELINE.date : undefined;
}
function subjReferenceEnd(s: SubjectScenario): string | undefined {
  return s.referenceEndVisitIndex != null ? VISIT_SCHEDULE[s.referenceEndVisitIndex].date : undefined;
}

// Which subjects appear in a domain of a given kind, and on which dates.
// Screen failures only appear in demographics / eligibility / disposition.
function subjectsForKind(kind: DomainKind): SubjectScenario[] {
  if (kind === 'demographics' || kind === 'eligibility' || kind === 'disposition') return SUBJECTS;
  if (kind === 'exposure' || kind === 'visit') return SUBJECTS.filter(s => s.randomized);
  return SUBJECTS.filter(s => s.randomized); // 'other' treated like a visit domain (no screen failures)
}

// ── Value generation ───────────────────────────────────────
const SUBJECT_PATTERNS = [/subj/i, /usubjid/i, /^subjid$/i, /patient/i];
const STUDYID_PATTERNS = [/^studyid$/i, /^study$/i, /^protocol$/i];
const SITE_PATTERNS = [/^site/i, /siteid/i];
const DATE_PATTERNS = [/dtc$/i, /date$/i, /\bdt\b/i, /_dt$/i, /dat$/i];

function isSubjectVar(v: EcrfVariable) { return SUBJECT_PATTERNS.some(p => p.test(v.name)); }
function isStudyVar(v: EcrfVariable) { return STUDYID_PATTERNS.some(p => p.test(v.name)); }
function isSiteVar(v: EcrfVariable) { return SITE_PATTERNS.some(p => p.test(v.name)); }
function isDateVar(v: EcrfVariable) {
  return DATE_PATTERNS.some(p => p.test(v.name)) || /date/i.test(v.type || '');
}
function isNumeric(v: EcrfVariable) {
  return /^(num|numeric|int|integer|float|decimal|n)$/i.test((v.type || '').trim());
}
function parseCodelist(raw?: string): string[] {
  if (!raw) return [];
  return raw.split(/[|,;/]/).map(s => s.trim()).filter(Boolean);
}

// deterministic pseudo-number from a seed string
function seededInt(seed: string, min: number, max: number): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  const span = max - min + 1;
  return min + (Math.abs(h) % span);
}

function isEligibilityQuestion(v: EcrfVariable): boolean {
  const t = `${v.name} ${v.label || ''}`;
  return /eligib|inclusion|exclusion|criteria|meet/i.test(t);
}

let STUDY_PLACEHOLDER = 'STUDY01';

function valueFor(
  v: EcrfVariable,
  subject: SubjectScenario,
  domain: EcrfDomain,
  recordDate: string,
): string {
  if (isSubjectVar(v)) return subject.subjectId;
  if (isStudyVar(v)) return STUDY_PLACEHOLDER;
  if (isSiteVar(v)) return '101';
  if (isDateVar(v)) return recordDate;

  // Disposition decode
  if (domain.kind === 'disposition' && /dsdecod|disposition|status|reason|outcome/i.test(`${v.name} ${v.label || ''}`)) {
    return subject.dsDecod;
  }

  const codes = parseCodelist(v.codelist);
  // Eligibility / inclusion question: screen failure answers No.
  if (domain.kind === 'eligibility' && isEligibilityQuestion(v)) {
    const yn = codes.length ? codes : ['Y', 'N'];
    if (subject.disposition === 'SCREEN FAILURE') return yn.find(c => /^n/i.test(c)) || 'N';
    return yn.find(c => /^y/i.test(c)) || 'Y';
  }
  if (codes.length) {
    // deterministic pick from the codelist
    return codes[seededInt(subject.subjectId + v.name, 0, codes.length - 1)];
  }
  if (/^y\s*\/\s*n$/i.test(v.codelist || '')) {
    return subject.disposition === 'SCREEN FAILURE' && domain.kind === 'eligibility' ? 'N' : 'Y';
  }
  if (isNumeric(v)) {
    // crude realistic ranges by name
    const n = v.name.toLowerCase();
    if (/sysbp|systol/.test(n)) return String(seededInt(subject.subjectId + n, 110, 140));
    if (/diabp|diastol/.test(n)) return String(seededInt(subject.subjectId + n, 70, 90));
    if (/pulse|hr|heart/.test(n)) return String(seededInt(subject.subjectId + n, 60, 100));
    if (/temp/.test(n)) return (seededInt(subject.subjectId + n, 362, 372) / 10).toFixed(1);
    if (/weight|wt/.test(n)) return String(seededInt(subject.subjectId + n, 55, 95));
    if (/height|ht/.test(n)) return String(seededInt(subject.subjectId + n, 150, 190));
    if (/age/.test(n)) return String(seededInt(subject.subjectId + n, 35, 75));
    return String(seededInt(subject.subjectId + n, 1, 100));
  }
  // text fallback
  return `${v.name}_${subject.subjectId.slice(-3)}`;
}

// ── Build records for a domain ─────────────────────────────
export interface GeneratedDomain {
  name: string;
  crfPage: string;
  kind: DomainKind;
  variables: EcrfVariable[];
  records: Record<string, string>[];
}

export interface GeneratedStudy {
  studyName: string;
  subjects: SubjectScenario[];
  domains: GeneratedDomain[];
}

function ensureSubjectVar(vars: EcrfVariable[]): EcrfVariable[] {
  if (vars.some(isSubjectVar)) return vars;
  return [{ name: 'Subject', label: 'Subject Identifier', type: 'Char', length: '10' }, ...vars];
}

function recordsForDomain(domain: EcrfDomain): Record<string, string>[] {
  const vars = ensureSubjectVar(domain.variables);
  const subjects = subjectsForKind(domain.kind);
  const records: Record<string, string>[] = [];

  for (const subject of subjects) {
    if (domain.kind === 'visit' || domain.kind === 'other') {
      // one record per reached visit in baseline+ phases
      for (let i = 1; i <= subject.reachVisitIndex; i++) {
        const visit = VISIT_SCHEDULE[i];
        if (visit.phase === 'screening') continue;
        const rec: Record<string, string> = { __VISIT__: visit.name, __VISITNUM__: String(visit.visitNum), __DATE__: visit.date };
        for (const v of vars) rec[v.name] = valueFor(v, subject, domain, visit.date);
        records.push(rec);
      }
    } else if (domain.kind === 'exposure') {
      // single exposure span from first dose to last treatment-phase date
      const lastTreatmentIdx = Math.min(subject.reachVisitIndex, 5); // up to End of Treatment
      const endDate = VISIT_SCHEDULE[Math.max(1, lastTreatmentIdx)].date;
      const rec: Record<string, string> = { __VISIT__: 'Treatment Period', __VISITNUM__: '2', __DATE__: BASELINE.date, __ENDDATE__: endDate };
      for (const v of vars) {
        if (/endt|enddtc|exendtc|end.*date/i.test(v.name)) { rec[v.name] = endDate; continue; }
        rec[v.name] = valueFor(v, subject, domain, BASELINE.date);
      }
      records.push(rec);
    } else {
      // demographics / eligibility / disposition: one record, dated at screening
      // (disposition dated at the subject's reference end where it exists)
      const recDate = domain.kind === 'disposition' ? (subjReferenceEnd(subject) || SCREENING.date) : SCREENING.date;
      const rec: Record<string, string> = { __VISIT__: 'Screening', __VISITNUM__: '1', __DATE__: recDate };
      for (const v of vars) rec[v.name] = valueFor(v, subject, domain, recDate);
      records.push(rec);
    }
  }
  return records;
}

export function generateRawDatasets(spec: EcrfSpec): GeneratedStudy {
  STUDY_PLACEHOLDER = spec.studyName || 'STUDY01';
  const domains: GeneratedDomain[] = spec.domains.map(d => ({
    name: d.name,
    crfPage: d.crfPage,
    kind: d.kind,
    variables: ensureSubjectVar(d.variables),
    records: recordsForDomain(d),
  }));
  return { studyName: spec.studyName, subjects: SUBJECTS, domains };
}

// ── Adapt generated study to the golden-rule checker shape ──
export function buildCheckStudy(study: GeneratedStudy): CheckStudy {
  const subjectVarName = (vars: EcrfVariable[]) => (vars.find(isSubjectVar)?.name) || 'Subject';
  const domains: CheckDomain[] = study.domains.map(d => {
    const key = subjectVarName(d.variables);
    return {
      name: d.name,
      kind: d.kind,
      records: d.records.map(r => ({ subjectId: r[key], date: r.__DATE__, endDate: r.__ENDDATE__ })),
    };
  });
  return {
    studyId: study.studyName,
    subjects: study.subjects.map(s => ({
      subjectId: s.subjectId,
      disposition: s.disposition,
      screeningDate: SCREENING.date,
      randomizationDate: s.randomized ? BASELINE.date : undefined,
      referenceStart: subjReferenceStart(s),
      referenceEnd: subjReferenceEnd(s),
    })),
    domains,
  };
}

// ── Deterministic SAS emitter ──────────────────────────────
function sasName(name: string): string {
  return name.replace(/[^A-Za-z0-9_]/g, '_').replace(/^([0-9])/, '_$1').slice(0, 32);
}

export function emitSasProgram(study: GeneratedStudy): string {
  const ts = new Date().toISOString();
  const lines: string[] = [];
  lines.push('/***********************************************************************');
  lines.push(` * Synthetic raw datasets — study ${study.studyName}`);
  lines.push(` * Generated: ${ts}`);
  lines.push(' * Deterministic engine — 5 subjects, one per disposition status:');
  for (const s of study.subjects) lines.push(` *   ${s.subjectId}  ${s.disposition.padEnd(15)} ${s.label}`);
  lines.push(' * Golden-rule guarantees: screen failures carry no exposure/visit records;');
  lines.push(' * discontinued subjects carry no records past their termination date.');
  lines.push(' ***********************************************************************/');
  lines.push('libname raw "C:\\\\RawData";');
  lines.push('');

  for (const d of study.domains) {
    const ds = sasName(d.name || d.crfPage);
    const vars = d.variables;
    lines.push(`/* ${d.crfPage}  (kind: ${d.kind}) */`);
    lines.push(`data raw.${ds};`);
    lines.push('  length ' + vars.map(v => {
      const num = isNumeric(v) && !isDateVar(v) && !isSubjectVar(v);
      const len = (v.length || '').replace('$', '') || (num ? '8' : '20');
      return num ? `${sasName(v.name)} 8` : `${sasName(v.name)} $${len}`;
    }).join(' ') + ';');
    lines.push('  label');
    for (const v of vars) lines.push(`    ${sasName(v.name)} = "${(v.label || v.name).replace(/"/g, "'")}"`);
    lines.push('  ;');
    if (d.records.length === 0) {
      lines.push('  /* No records — excluded by disposition rules */');
      lines.push('  stop;');
    }
    for (const rec of d.records) {
      const assigns = vars.map(v => {
        const num = isNumeric(v) && !isDateVar(v) && !isSubjectVar(v);
        const raw = rec[v.name] ?? '';
        return num ? `${sasName(v.name)}=${raw === '' ? '.' : raw}` : `${sasName(v.name)}="${String(raw).replace(/"/g, "'")}"`;
      }).join('; ');
      lines.push(`  ${assigns}; output;`);
    }
    lines.push('run;');
    lines.push('');
  }
  lines.push('proc contents data=raw._all_ varnum; run;');
  return lines.join('\n');
}

function rName(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9_]/g, '_').replace(/^([0-9])/, '_\\1');
  return cleaned || 'VAR';
}

function rString(value: string): string {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export function emitRProgram(study: GeneratedStudy): string {
  const ts = new Date().toISOString();
  const lines: string[] = [];
  lines.push('# Synthetic raw datasets');
  lines.push(`# Study: ${study.studyName}`);
  lines.push(`# Generated: ${ts}`);
  lines.push('# Deterministic engine: 5 subjects, one per disposition status.');
  lines.push('library(tibble)');
  lines.push('library(readr)');
  lines.push('library(purrr)');
  lines.push('');
  lines.push('raw <- list()');
  lines.push('');

  for (const d of study.domains) {
    const ds = rName(d.name || d.crfPage);
    const vars = d.variables;
    lines.push(`# ${d.crfPage} (kind: ${d.kind})`);
    if (d.records.length === 0) {
      lines.push(`raw$${ds} <- tibble(${vars.map(v => `${rName(v.name)} = character()`).join(', ')})`);
      lines.push('');
      continue;
    }
    lines.push(`raw$${ds} <- tribble(`);
    lines.push(`  ${vars.map(v => `~${rName(v.name)}`).join(', ')},`);
    d.records.forEach((rec, idx) => {
      const values = vars.map(v => {
        const num = isNumeric(v) && !isDateVar(v) && !isSubjectVar(v);
        const raw = rec[v.name] ?? '';
        return num ? (raw === '' ? 'NA_real_' : raw) : rString(raw);
      });
      lines.push(`  ${values.join(', ')}${idx === d.records.length - 1 ? '' : ','}`);
    });
    lines.push(')');
    lines.push('');
  }

  lines.push('dir.create("raw", showWarnings = FALSE)');
  lines.push('iwalk <- purrr::iwalk');
  lines.push('iwalk(raw, ~ write_csv(.x, file.path("raw", paste0(.y, ".csv"))))');
  return lines.join('\n');
}
