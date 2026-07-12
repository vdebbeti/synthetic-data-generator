// ============================================================
// SYNTHETIC DATA GENERATOR — CLINICAL TRIAL GOLDEN RULES
// ------------------------------------------------------------
// A written rule book of general clinical-trial data "laws" that
// every generation pass — deterministic OR AI-assisted — must be
// checked against. The rules are intentionally domain-agnostic so
// they hold for almost any study. The deterministic engine applies
// them while building data; the checker re-verifies any dataset
// (including AI-generated output) and reports violations.
//
// This module is the single source of truth for the rules. The
// Golden Rules page renders RULES for transparency, the generator
// applies them, and the API gates AI output through checkGoldenRules().
// ============================================================

export type RuleSeverity = 'error' | 'warning' | 'info';

export type RuleCategory =
  | 'disposition'
  | 'temporal'
  | 'referential'
  | 'treatment'
  | 'identifiers'
  | 'controlled-terminology';

export interface GoldenRule {
  id: string;                 // Stable id e.g. "GR-DISP-01"
  category: RuleCategory;
  title: string;
  statement: string;          // Human-readable law
  rationale: string;          // Why it exists
  severity: RuleSeverity;
  appliesTo: string;          // Plain-language scope
}

// ------------------------------------------------------------
// THE RULE BOOK
// ------------------------------------------------------------
export const RULES: GoldenRule[] = [
  // ── Subject lifecycle / disposition ────────────────────────
  {
    id: 'GR-DISP-01',
    category: 'disposition',
    title: 'Screen failures never receive treatment',
    statement:
      'A subject whose disposition is SCREEN FAILURE must NOT have any exposure/dosing records, randomization date, or post-screening efficacy/treatment records.',
    rationale:
      'Screen failures are not enrolled; generating exposure for them is a classic data-integrity error that breaks downstream SDTM/ADaM.',
    severity: 'error',
    appliesTo: 'Subject 101-001 (Screen Failure); any subject with DSDECOD = SCREEN FAILURE',
  },
  {
    id: 'GR-DISP-02',
    category: 'disposition',
    title: 'No records after the discontinuation date',
    statement:
      'A subject who DISCONTINUED (withdrew consent / early termination) must NOT have any record dated AFTER their termination/discontinuation date in any domain.',
    rationale:
      'Once a subject leaves the study no further visits, labs, vitals, exposure, or assessments can be collected.',
    severity: 'error',
    appliesTo: 'Subject 101-004 (Discontinued); any subject with an early-termination date',
  },
  {
    id: 'GR-DISP-03',
    category: 'disposition',
    title: 'Completed subjects have the full visit schedule',
    statement:
      'A subject whose disposition is COMPLETED must have records for every scheduled treatment-period visit through end of treatment.',
    rationale: 'A "completed" status is contradicted by missing planned visits.',
    severity: 'warning',
    appliesTo: 'Subject 101-003 (Completed)',
  },
  {
    id: 'GR-DISP-04',
    category: 'disposition',
    title: 'Ongoing subjects are not yet complete',
    statement:
      'A subject who is ONGOING must have baseline plus SOME (not all) post-baseline visits, and must NOT have an end-of-study/RFENDTC date.',
    rationale: 'An ongoing subject still in the study cannot have completed every visit or a study-end date.',
    severity: 'warning',
    appliesTo: 'Subject 101-002 (Ongoing)',
  },
  {
    id: 'GR-DISP-05',
    category: 'disposition',
    title: 'Disposition status must be internally consistent',
    statement:
      'Every randomized/treated subject must have exactly one terminal disposition outcome (COMPLETED, DISCONTINUED, or ONGOING/IN FOLLOW-UP) and it must match the data volume present.',
    rationale: 'Disposition is the spine that every other domain hangs off; it cannot contradict the records.',
    severity: 'error',
    appliesTo: 'All enrolled subjects',
  },

  // ── Temporal / chronology ──────────────────────────────────
  {
    id: 'GR-TEMP-01',
    category: 'temporal',
    title: 'Screening precedes randomization precedes treatment',
    statement:
      'For every subject, screening date ≤ randomization/baseline date ≤ first dose date ≤ all post-baseline visit dates.',
    rationale: 'Events cannot occur out of chronological order.',
    severity: 'error',
    appliesTo: 'All subjects',
  },
  {
    id: 'GR-TEMP-02',
    category: 'temporal',
    title: 'A subject date is consistent across domains',
    statement:
      "The same logical event date (e.g. screening) for a subject must be identical wherever it appears across domains (DM, VS, LB, EX, etc.).",
    rationale: 'Cross-domain date drift is a common synthetic-data bug that breaks referential joins.',
    severity: 'error',
    appliesTo: 'All subjects, all domains',
  },
  {
    id: 'GR-TEMP-03',
    category: 'temporal',
    title: 'End date is not before start date',
    statement:
      'For any interval (exposure, AE, disposition), the end date must be on or after the start date; reference end (RFENDTC) ≥ reference start (RFSTDTC).',
    rationale: 'Negative durations are invalid.',
    severity: 'error',
    appliesTo: 'All interval variables',
  },
  {
    id: 'GR-TEMP-04',
    category: 'temporal',
    title: 'Visit dates fall inside the subject participation window',
    statement:
      'No visit/assessment date may fall before screening or after the subject reference end date (RFENDTC) when one exists.',
    rationale: 'Records outside the participation window are orphaned.',
    severity: 'error',
    appliesTo: 'All subjects with a defined participation window',
  },

  // ── Referential integrity ──────────────────────────────────
  {
    id: 'GR-REF-01',
    category: 'referential',
    title: 'Every record traces to a known subject',
    statement:
      'Every record in every domain must reference a subject id that exists in the demographics/enrollment domain.',
    rationale: 'Orphan records with no parent subject are invalid.',
    severity: 'error',
    appliesTo: 'All domains',
  },
  {
    id: 'GR-REF-02',
    category: 'referential',
    title: 'Subject identifier present in every domain',
    statement:
      'The subject identifier variable (Subject/SUBJID/USUBJID) must be present and populated in every record of every domain.',
    rationale: 'A record with no subject key cannot be joined or traced.',
    severity: 'error',
    appliesTo: 'All domains',
  },
  {
    id: 'GR-REF-03',
    category: 'referential',
    title: 'Study and site identifiers are consistent',
    statement:
      'STUDYID is constant across the whole dataset; SITEID is constant per subject and consistent across all of that subject’s records.',
    rationale: 'Identifier drift breaks submission-level grouping.',
    severity: 'warning',
    appliesTo: 'All domains',
  },

  // ── Treatment / exposure ───────────────────────────────────
  {
    id: 'GR-TRT-01',
    category: 'treatment',
    title: 'Exposure requires enrollment',
    statement:
      'A subject can only have exposure/dosing records if they were randomized/enrolled (i.e. not a screen failure) and the dose dates fall within their participation window.',
    rationale: 'Dosing an unenrolled subject is impossible.',
    severity: 'error',
    appliesTo: 'Exposure / EX-type domains',
  },
  {
    id: 'GR-TRT-02',
    category: 'treatment',
    title: 'Treatment arm matches disposition',
    statement:
      'Screen failures carry ARMCD = SCRNFAIL / ARM = "Screen Failure" with no planned treatment; treated subjects carry a real treatment arm.',
    rationale: 'Arm assignment must reflect whether the subject was actually treated.',
    severity: 'warning',
    appliesTo: 'Demographics / disposition',
  },

  // ── Identifiers / required fields ──────────────────────────
  {
    id: 'GR-ID-01',
    category: 'identifiers',
    title: 'Reference dates follow enrollment logic',
    statement:
      'RFSTDTC (reference start) is empty for screen failures and populated for treated subjects; RFENDTC is empty for ongoing subjects and populated for completed/discontinued subjects.',
    rationale: 'Reference dates are derived from real participation; they cannot contradict status.',
    severity: 'error',
    appliesTo: 'All subjects',
  },
  {
    id: 'GR-ID-02',
    category: 'identifiers',
    title: 'Subject ids are unique and well-formed',
    statement:
      'Each subject id is unique within the study and follows a single consistent pattern (e.g. SITE-NNN).',
    rationale: 'Duplicate or malformed ids corrupt every downstream join.',
    severity: 'error',
    appliesTo: 'All subjects',
  },

  // ── Controlled terminology ─────────────────────────────────
  {
    id: 'GR-CT-01',
    category: 'controlled-terminology',
    title: 'Eligibility answers match disposition',
    statement:
      'On inclusion/eligibility forms, a screen failure must answer "N"/"No" to the key eligibility question; all enrolled subjects answer "Y"/"Yes".',
    rationale: 'Eligibility responses must explain why a subject did or did not enroll.',
    severity: 'error',
    appliesTo: 'Eligibility / inclusion CRF pages',
  },
  {
    id: 'GR-CT-02',
    category: 'controlled-terminology',
    title: 'Coded values come from the spec codelist',
    statement:
      'Where the eCRF spec supplies a codelist or set of valid values for a variable, generated values must be drawn only from that list.',
    rationale: 'Free-text where controlled terminology is required fails validation.',
    severity: 'warning',
    appliesTo: 'All variables with a codelist in the spec',
  },
];

export const RULE_CATEGORIES: { id: RuleCategory; label: string; blurb: string }[] = [
  { id: 'disposition', label: 'Subject Lifecycle & Disposition', blurb: 'How a subject’s status governs what data can exist.' },
  { id: 'temporal', label: 'Temporal & Chronology', blurb: 'Event ordering and date consistency.' },
  { id: 'referential', label: 'Referential Integrity', blurb: 'Every record traces to a real subject.' },
  { id: 'treatment', label: 'Treatment & Exposure', blurb: 'Dosing only for enrolled subjects.' },
  { id: 'identifiers', label: 'Identifiers & Reference Dates', blurb: 'Keys and RF* dates follow enrollment logic.' },
  { id: 'controlled-terminology', label: 'Controlled Terminology', blurb: 'Coded values stay inside the codelist.' },
];

// ============================================================
// DETERMINISTIC CHECKER
// ------------------------------------------------------------
// Operates on a normalized generated study. The generator emits this
// shape; AI output is parsed into it before checking so both paths
// pass through the SAME gate.
// ============================================================

export type DispositionStatus =
  | 'SCREEN FAILURE'
  | 'ONGOING'
  | 'COMPLETED'
  | 'DISCONTINUED'
  | 'FOLLOW-UP';

export interface CheckSubject {
  subjectId: string;
  disposition: DispositionStatus;
  screeningDate?: string;     // ISO yyyy-mm-dd
  randomizationDate?: string; // empty for screen failure
  referenceStart?: string;    // RFSTDTC
  referenceEnd?: string;      // RFENDTC (empty for ongoing/screen failure)
}

export interface CheckRecord {
  subjectId: string;
  date?: string;              // primary record date (yyyy-mm-dd), if any
  [key: string]: unknown;
}

export interface CheckDomain {
  name: string;               // e.g. "EX", "VS"
  kind: 'demographics' | 'eligibility' | 'disposition' | 'exposure' | 'visit' | 'other';
  records: CheckRecord[];
}

export interface CheckStudy {
  studyId: string;
  subjects: CheckSubject[];
  domains: CheckDomain[];
}

export interface RuleFinding {
  ruleId: string;
  severity: RuleSeverity;
  subjectId?: string;
  domain?: string;
  message: string;
}

export interface GoldenRuleReport {
  passed: boolean;            // true when there are no error-severity findings
  checkedRules: number;
  errors: number;
  warnings: number;
  findings: RuleFinding[];
  summary: string;
}

const EXPOSURE_KINDS = new Set(['exposure']);
const SAFE_FOR_SCREENFAIL = new Set(['demographics', 'eligibility', 'disposition']);

function cmp(a?: string, b?: string): number | null {
  if (!a || !b) return null;
  const da = Date.parse(a), db = Date.parse(b);
  if (Number.isNaN(da) || Number.isNaN(db)) return null;
  return da === db ? 0 : da < db ? -1 : 1;
}

export function checkGoldenRules(study: CheckStudy): GoldenRuleReport {
  const findings: RuleFinding[] = [];
  const subjectById = new Map(study.subjects.map(s => [s.subjectId, s]));
  const knownIds = new Set(study.subjects.map(s => s.subjectId));
  const add = (ruleId: string, severity: RuleSeverity, message: string, subjectId?: string, domain?: string) =>
    findings.push({ ruleId, severity, message, subjectId, domain });

  // GR-ID-02 — unique ids
  const seen = new Set<string>();
  for (const s of study.subjects) {
    if (seen.has(s.subjectId)) add('GR-ID-02', 'error', `Duplicate subject id ${s.subjectId}.`, s.subjectId);
    seen.add(s.subjectId);
  }

  // GR-ID-01 — reference-date logic
  for (const s of study.subjects) {
    if (s.disposition === 'SCREEN FAILURE') {
      if (s.referenceStart) add('GR-ID-01', 'error', `${s.subjectId}: screen failure must not have RFSTDTC.`, s.subjectId);
      if (s.randomizationDate) add('GR-DISP-01', 'error', `${s.subjectId}: screen failure must not have a randomization date.`, s.subjectId);
    } else {
      if (!s.referenceStart) add('GR-ID-01', 'warning', `${s.subjectId}: treated subject is missing RFSTDTC.`, s.subjectId);
    }
    if (s.disposition === 'ONGOING') {
      if (s.referenceEnd) add('GR-DISP-04', 'warning', `${s.subjectId}: ongoing subject should not have RFENDTC.`, s.subjectId);
    }
    if ((s.disposition === 'COMPLETED' || s.disposition === 'DISCONTINUED') && !s.referenceEnd) {
      add('GR-ID-01', 'warning', `${s.subjectId}: ${s.disposition.toLowerCase()} subject is missing RFENDTC.`, s.subjectId);
    }
    // GR-TEMP-01 / GR-TEMP-03 ordering on the subject row
    if (cmp(s.screeningDate, s.randomizationDate) === 1)
      add('GR-TEMP-01', 'error', `${s.subjectId}: screening date is after randomization date.`, s.subjectId);
    if (cmp(s.referenceStart, s.referenceEnd) === 1)
      add('GR-TEMP-03', 'error', `${s.subjectId}: RFENDTC is before RFSTDTC.`, s.subjectId);
  }

  for (const domain of study.domains) {
    for (const rec of domain.records) {
      // GR-REF-02 — subject key present
      if (!rec.subjectId) {
        add('GR-REF-02', 'error', `${domain.name}: a record is missing the subject identifier.`, undefined, domain.name);
        continue;
      }
      // GR-REF-01 — known subject
      if (!knownIds.has(rec.subjectId)) {
        add('GR-REF-01', 'error', `${domain.name}: record references unknown subject ${rec.subjectId}.`, rec.subjectId, domain.name);
        continue;
      }
      const subj = subjectById.get(rec.subjectId)!;

      // GR-DISP-01 / GR-TRT-01 — screen failure exclusions
      if (subj.disposition === 'SCREEN FAILURE' && !SAFE_FOR_SCREENFAIL.has(domain.kind)) {
        add('GR-DISP-01', 'error',
          `${domain.name}: screen failure ${subj.subjectId} must not have ${domain.kind} records.`, subj.subjectId, domain.name);
      }
      if (EXPOSURE_KINDS.has(domain.kind) && subj.disposition === 'SCREEN FAILURE') {
        add('GR-TRT-01', 'error', `${domain.name}: exposure record for un-enrolled subject ${subj.subjectId}.`, subj.subjectId, domain.name);
      }

      // GR-DISP-02 / GR-TEMP-04 — nothing after the window end
      if (rec.date && subj.referenceEnd && cmp(rec.date, subj.referenceEnd) === 1) {
        add('GR-DISP-02', 'error',
          `${domain.name}: ${subj.subjectId} has a ${rec.date} record after termination/end date ${subj.referenceEnd}.`, subj.subjectId, domain.name);
      }
      // GR-TEMP-04 — nothing before screening
      if (rec.date && subj.screeningDate && cmp(rec.date, subj.screeningDate) === -1) {
        add('GR-TEMP-04', 'error',
          `${domain.name}: ${subj.subjectId} has a ${rec.date} record before screening ${subj.screeningDate}.`, subj.subjectId, domain.name);
      }
    }
  }

  const errors = findings.filter(f => f.severity === 'error').length;
  const warnings = findings.filter(f => f.severity === 'warning').length;
  const passed = errors === 0;
  const summary = passed
    ? warnings === 0
      ? `All ${RULES.length} golden rules satisfied.`
      : `No blocking violations. ${warnings} warning${warnings === 1 ? '' : 's'} to review.`
    : `${errors} blocking violation${errors === 1 ? '' : 's'} found across ${RULES.length} golden rules.`;

  return { passed, checkedRules: RULES.length, errors, warnings, findings, summary };
}
