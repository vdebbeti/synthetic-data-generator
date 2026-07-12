import type { EcrfSpec } from './types';
import { CDISC_SDTMIG_REFERENCE, CDISC_SDTM_REFERENCE_SOURCE } from './sdtmCdiscLibraryReference';

export type SdtmType = 'Char' | 'Num' | 'Date' | 'Datetime';
export type SdtmCore = 'Req' | 'Exp' | 'Perm';
export type SdtmOrigin = 'CRF' | 'Derived' | 'Assigned' | 'Protocol';

export interface SdtmVariable {
  id: string;
  name: string;
  label: string;
  type: SdtmType;
  length: string;
  role: string;
  core: SdtmCore;
  origin: SdtmOrigin;
  sourceDomain: string;
  sourceVariable: string;
  derivation: string;
  codelist: string;
}

export interface ValueLevelMetadata {
  id: string;
  targetVariable: string;
  whereVariable: string;
  comparator: 'EQ' | 'IN' | 'NE' | 'NOTIN';
  whereValue: string;
  label: string;
  type: SdtmType;
  length: string;
  origin: SdtmOrigin;
  source: string;
  derivation: string;
}

export interface CodelistTerm {
  id: string;
  codelist: string;
  code: string;
  decode: string;
  submissionValue: string;
  source: 'CDISC CT' | 'Sponsor';
}

export interface SupplementalQualifier {
  id: string;
  suppDomain: string;
  qnam: string;
  qlabel: string;
  qval: string;
  qorig: SdtmOrigin;
  qeval: string;
  idvar: string;
  idvarval: string;
  sourceDomain: string;
  sourceVariable: string;
  derivation: string;
}

export interface SdtmDomainDesign {
  id: string;
  domain: string;
  name: string;
  igVersion: string;
  class: string;
  structure: string;
  purpose: string;
  keys: string[];
  sourceDomains: string[];
  variables: SdtmVariable[];
  supplementalQualifiers: SupplementalQualifier[];
  valueLevelMetadata: ValueLevelMetadata[];
  codelists: CodelistTerm[];
}

export interface SdtmDesignerState {
  schema: 'SyntheticSDTMDesigner.v0.2';
  studyName: string;
  igVersion: string;
  domains: SdtmDomainDesign[];
}

export interface DomainTemplate {
  domain: string;
  name: string;
  class: string;
  structure: string;
  purpose: string;
  keys: string[];
  variables: Array<Omit<SdtmVariable, 'id' | 'sourceDomain' | 'sourceVariable' | 'derivation'>>;
  valueLevelMetadata?: Array<Omit<ValueLevelMetadata, 'id'>>;
  codelists?: Array<Omit<CodelistTerm, 'id'>>;
}

export const IG_VERSIONS = ['SDTMIG 3.4', 'SDTMIG 3.3', 'SDTMIG 3.2'] as const;
export const SDTM_REFERENCE_SOURCE = {
  ...CDISC_SDTM_REFERENCE_SOURCE,
};

function uid(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

function v(
  name: string,
  label: string,
  type: SdtmType,
  length: string,
  role: string,
  core: SdtmCore,
  origin: SdtmOrigin,
  codelist = '',
): Omit<SdtmVariable, 'id' | 'sourceDomain' | 'sourceVariable' | 'derivation'> {
  return { name, label, type, length, role, core, origin, codelist };
}

function domainTemplate(
  domain: string,
  name: string,
  klass: string,
  topic: Array<Omit<SdtmVariable, 'id' | 'sourceDomain' | 'sourceVariable' | 'derivation'>>,
  extra: Partial<DomainTemplate> = {},
): DomainTemplate {
  const seq = `${domain}SEQ`;
  return {
    domain,
    name,
    class: klass,
    structure: 'One record per subject per topic observation',
    purpose: `Generate ${domain} from selected raw source domains using SDTMIG metadata.`,
    keys: ['STUDYID', 'USUBJID', seq],
    variables: [
      v('STUDYID', 'Study Identifier', 'Char', '20', 'Identifier', 'Req', 'Assigned'),
      v('DOMAIN', 'Domain Abbreviation', 'Char', '2', 'Identifier', 'Req', 'Assigned'),
      v('USUBJID', 'Unique Subject Identifier', 'Char', '40', 'Identifier', 'Req', 'Derived'),
      v(seq, 'Sequence Number', 'Num', '8', 'Identifier', 'Req', 'Derived'),
      ...topic,
      v('VISITNUM', 'Visit Number', 'Num', '8', 'Timing', 'Perm', 'Derived'),
      v('VISIT', 'Visit Name', 'Char', '80', 'Timing', 'Perm', 'CRF'),
      v(`${domain}DTC`, 'Date/Time of Collection', 'Char', '25', 'Timing', 'Perm', 'CRF'),
    ],
    ...extra,
  };
}

const BASE_TEMPLATES: DomainTemplate[] = [
  domainTemplate('DM', 'Demographics', 'Special Purpose', [
    v('SUBJID', 'Subject Identifier for the Study', 'Char', '20', 'Identifier', 'Req', 'CRF'),
    v('SITEID', 'Study Site Identifier', 'Char', '20', 'Identifier', 'Exp', 'CRF'),
    v('RFSTDTC', 'Subject Reference Start Date/Time', 'Char', '25', 'Timing', 'Exp', 'Derived'),
    v('RFENDTC', 'Subject Reference End Date/Time', 'Char', '25', 'Timing', 'Exp', 'Derived'),
    v('RFXSTDTC', 'Date/Time of First Study Treatment', 'Char', '25', 'Timing', 'Exp', 'Derived'),
    v('RFXENDTC', 'Date/Time of Last Study Treatment', 'Char', '25', 'Timing', 'Exp', 'Derived'),
    v('RFICDTC', 'Date/Time of Informed Consent', 'Char', '25', 'Timing', 'Exp', 'CRF'),
    v('DTHFL', 'Subject Death Flag', 'Char', '1', 'Record Qualifier', 'Exp', 'Derived', 'NY'),
    v('AGE', 'Age', 'Num', '8', 'Topic', 'Exp', 'CRF'),
    v('AGEU', 'Age Units', 'Char', '10', 'Variable Qualifier', 'Exp', 'Assigned', 'AGEU'),
    v('SEX', 'Sex', 'Char', '1', 'Topic', 'Req', 'CRF', 'SEX'),
    v('RACE', 'Race', 'Char', '80', 'Topic', 'Exp', 'CRF', 'RACE'),
    v('ETHNIC', 'Ethnicity', 'Char', '80', 'Topic', 'Exp', 'CRF', 'ETHNIC'),
    v('ARMCD', 'Planned Arm Code', 'Char', '20', 'Timing', 'Exp', 'Protocol'),
    v('ARM', 'Description of Planned Arm', 'Char', '40', 'Timing', 'Exp', 'Protocol', 'ARM'),
    v('ACTARMCD', 'Actual Arm Code', 'Char', '20', 'Timing', 'Exp', 'Derived'),
    v('ACTARM', 'Description of Actual Arm', 'Char', '40', 'Timing', 'Exp', 'Derived'),
    v('COUNTRY', 'Country', 'Char', '3', 'Identifier', 'Perm', 'CRF', 'COUNTRY'),
    v('DTHDTC', 'Date/Time of Death', 'Char', '25', 'Timing', 'Perm', 'CRF'),
    v('BRTHDTC', 'Date/Time of Birth', 'Char', '25', 'Timing', 'Perm', 'CRF'),
  ], { structure: 'One record per subject', keys: ['STUDYID', 'USUBJID'] }),
  domainTemplate('AE', 'Adverse Events', 'Events', [
    v('AETERM', 'Reported Term for the Adverse Event', 'Char', '200', 'Topic', 'Req', 'CRF'),
    v('AEDECOD', 'Dictionary-Derived Term', 'Char', '200', 'Qualifier', 'Exp', 'Derived'),
    v('AEBODSYS', 'Body System or Organ Class', 'Char', '200', 'Qualifier', 'Exp', 'Derived'),
    v('AESEV', 'Severity/Intensity', 'Char', '20', 'Qualifier', 'Exp', 'CRF', 'AESEV'),
    v('AESER', 'Serious Event', 'Char', '1', 'Qualifier', 'Exp', 'CRF', 'NY'),
    v('AEREL', 'Causality', 'Char', '40', 'Qualifier', 'Exp', 'CRF'),
    v('AEACN', 'Action Taken with Study Treatment', 'Char', '40', 'Qualifier', 'Exp', 'CRF'),
    v('AEOUT', 'Outcome of Adverse Event', 'Char', '40', 'Qualifier', 'Exp', 'CRF'),
    v('AESTDTC', 'Start Date/Time of Adverse Event', 'Char', '25', 'Timing', 'Exp', 'CRF'),
    v('AEENDTC', 'End Date/Time of Adverse Event', 'Char', '25', 'Timing', 'Exp', 'CRF'),
    v('AESDTH', 'Results in Death', 'Char', '1', 'Qualifier', 'Perm', 'CRF', 'NY'),
    v('AESHOSP', 'Requires or Prolongs Hospitalization', 'Char', '1', 'Qualifier', 'Perm', 'CRF', 'NY'),
    v('AETOXGR', 'Standard Toxicity Grade', 'Char', '20', 'Qualifier', 'Perm', 'Derived'),
  ]),
  domainTemplate('EX', 'Exposure', 'Interventions', [
    v('EXTRT', 'Name of Treatment', 'Char', '200', 'Topic', 'Req', 'CRF'),
    v('EXDOSE', 'Dose', 'Num', '8', 'Qualifier', 'Exp', 'CRF'),
    v('EXDOSU', 'Dose Units', 'Char', '20', 'Qualifier', 'Exp', 'CRF'),
    v('EXDOSFRM', 'Dose Form', 'Char', '40', 'Qualifier', 'Perm', 'CRF'),
    v('EXROUTE', 'Route of Administration', 'Char', '40', 'Qualifier', 'Perm', 'CRF', 'ROUTE'),
    v('EXSTDTC', 'Start Date/Time of Treatment', 'Char', '25', 'Timing', 'Exp', 'CRF'),
    v('EXENDTC', 'End Date/Time of Treatment', 'Char', '25', 'Timing', 'Exp', 'CRF'),
    v('EXDUR', 'Duration of Treatment', 'Char', '20', 'Timing', 'Perm', 'Derived'),
    v('EXADJ', 'Reason for Dose Adjustment', 'Char', '200', 'Qualifier', 'Perm', 'CRF'),
  ]),
  domainTemplate('DS', 'Disposition', 'Events', [
    v('DSTERM', 'Reported Term for the Disposition Event', 'Char', '200', 'Topic', 'Req', 'CRF'),
    v('DSDECOD', 'Standardized Disposition Term', 'Char', '200', 'Qualifier', 'Exp', 'Derived', 'NCOMPLT'),
    v('DSCAT', 'Category for Disposition Event', 'Char', '80', 'Qualifier', 'Exp', 'Assigned'),
    v('DSSCAT', 'Subcategory for Disposition Event', 'Char', '80', 'Qualifier', 'Perm', 'Assigned'),
    v('DSSTDTC', 'Start Date/Time of Disposition Event', 'Char', '25', 'Timing', 'Exp', 'CRF'),
  ]),
  domainTemplate('SV', 'Subject Visits', 'Special Purpose', [
    v('VISITNUM', 'Visit Number', 'Num', '8', 'Timing', 'Req', 'Derived'),
    v('VISIT', 'Visit Name', 'Char', '80', 'Timing', 'Req', 'CRF'),
    v('SVSTDTC', 'Start Date/Time of Visit', 'Char', '25', 'Timing', 'Exp', 'CRF'),
    v('SVENDTC', 'End Date/Time of Visit', 'Char', '25', 'Timing', 'Exp', 'CRF'),
    v('SVSTDY', 'Study Day of Start of Visit', 'Num', '8', 'Timing', 'Perm', 'Derived'),
    v('SVENDY', 'Study Day of End of Visit', 'Num', '8', 'Timing', 'Perm', 'Derived'),
  ], { keys: ['STUDYID', 'USUBJID', 'VISITNUM'] }),
  domainTemplate('VS', 'Vital Signs', 'Findings', [
    v('VSTESTCD', 'Vital Signs Test Short Name', 'Char', '8', 'Topic', 'Req', 'Assigned', 'VSTESTCD'),
    v('VSTEST', 'Vital Signs Test Name', 'Char', '40', 'Synonym Qualifier', 'Req', 'Assigned', 'VSTEST'),
    v('VSORRES', 'Result or Finding in Original Units', 'Char', '40', 'Result Qualifier', 'Exp', 'CRF'),
    v('VSORRESU', 'Original Units', 'Char', '20', 'Variable Qualifier', 'Exp', 'CRF', 'UNIT'),
    v('VSSTRESC', 'Character Result/Finding in Standard Format', 'Char', '40', 'Result Qualifier', 'Exp', 'Derived'),
    v('VSSTRESN', 'Numeric Result/Finding in Standard Units', 'Num', '8', 'Result Qualifier', 'Exp', 'Derived'),
    v('VSSTRESU', 'Standard Units', 'Char', '20', 'Variable Qualifier', 'Exp', 'Derived', 'UNIT'),
    v('VSDTC', 'Date/Time of Measurements', 'Char', '25', 'Timing', 'Exp', 'CRF'),
    v('VSCAT', 'Category for Vital Signs', 'Char', '80', 'Grouping Qualifier', 'Perm', 'Assigned'),
    v('VSPOS', 'Vital Signs Position of Subject', 'Char', '40', 'Record Qualifier', 'Perm', 'CRF'),
    v('VSBLFL', 'Baseline Flag', 'Char', '1', 'Record Qualifier', 'Perm', 'Derived', 'NY'),
    v('VSLOBXFL', 'Last Observation Before Exposure Flag', 'Char', '1', 'Record Qualifier', 'Perm', 'Derived', 'NY'),
  ], {
    valueLevelMetadata: [
      { targetVariable: 'VSORRES', whereVariable: 'VSTESTCD', comparator: 'EQ', whereValue: 'SYSBP', label: 'Systolic Blood Pressure original result', type: 'Char', length: '40', origin: 'CRF', source: 'Raw vital signs result', derivation: 'Map raw systolic blood pressure result.' },
      { targetVariable: 'VSORRES', whereVariable: 'VSTESTCD', comparator: 'EQ', whereValue: 'DIABP', label: 'Diastolic Blood Pressure original result', type: 'Char', length: '40', origin: 'CRF', source: 'Raw vital signs result', derivation: 'Map raw diastolic blood pressure result.' },
    ],
    codelists: [
      { codelist: 'VSTESTCD', code: 'SYSBP', decode: 'Systolic Blood Pressure', submissionValue: 'SYSBP', source: 'CDISC CT' },
      { codelist: 'VSTESTCD', code: 'DIABP', decode: 'Diastolic Blood Pressure', submissionValue: 'DIABP', source: 'CDISC CT' },
    ],
  }),
  domainTemplate('LB', 'Laboratory Test Results', 'Findings', [
    v('LBTESTCD', 'Lab Test or Examination Short Name', 'Char', '8', 'Topic', 'Req', 'Assigned', 'LBTESTCD'),
    v('LBTEST', 'Lab Test or Examination Name', 'Char', '40', 'Synonym Qualifier', 'Req', 'Assigned', 'LBTEST'),
    v('LBCAT', 'Category for Lab Test', 'Char', '80', 'Grouping Qualifier', 'Perm', 'Assigned'),
    v('LBORRES', 'Result or Finding in Original Units', 'Char', '40', 'Result Qualifier', 'Exp', 'CRF'),
    v('LBORRESU', 'Original Units', 'Char', '20', 'Variable Qualifier', 'Exp', 'CRF', 'UNIT'),
    v('LBSTRESC', 'Character Result/Finding in Standard Format', 'Char', '40', 'Result Qualifier', 'Exp', 'Derived'),
    v('LBSTRESN', 'Numeric Result/Finding in Standard Units', 'Num', '8', 'Result Qualifier', 'Exp', 'Derived'),
    v('LBSTRESU', 'Standard Units', 'Char', '20', 'Variable Qualifier', 'Exp', 'Derived', 'UNIT'),
    v('LBDTC', 'Date/Time of Specimen Collection', 'Char', '25', 'Timing', 'Exp', 'CRF'),
    v('LBNRIND', 'Reference Range Indicator', 'Char', '20', 'Variable Qualifier', 'Perm', 'Derived'),
    v('LBBLFL', 'Baseline Flag', 'Char', '1', 'Record Qualifier', 'Perm', 'Derived', 'NY'),
    v('LBLOBXFL', 'Last Observation Before Exposure Flag', 'Char', '1', 'Record Qualifier', 'Perm', 'Derived', 'NY'),
  ]),
  domainTemplate('CM', 'Concomitant/Prior Medications', 'Interventions', [
    v('CMTRT', 'Reported Name of Drug', 'Char', '200', 'Topic', 'Req', 'CRF'),
    v('CMDECOD', 'Standardized Medication Name', 'Char', '200', 'Qualifier', 'Exp', 'Derived'),
    v('CMCAT', 'Category for Medication', 'Char', '80', 'Grouping Qualifier', 'Perm', 'Assigned'),
    v('CMINDC', 'Indication', 'Char', '200', 'Record Qualifier', 'Perm', 'CRF'),
    v('CMSTDTC', 'Start Date/Time of Medication', 'Char', '25', 'Timing', 'Exp', 'CRF'),
    v('CMENDTC', 'End Date/Time of Medication', 'Char', '25', 'Timing', 'Exp', 'CRF'),
  ]),
  domainTemplate('MH', 'Medical History', 'Events', [
    v('MHTERM', 'Reported Term for the Medical History', 'Char', '200', 'Topic', 'Req', 'CRF'),
    v('MHDECOD', 'Dictionary-Derived Term', 'Char', '200', 'Qualifier', 'Exp', 'Derived'),
    v('MHCAT', 'Category for Medical History', 'Char', '80', 'Grouping Qualifier', 'Perm', 'Assigned'),
    v('MHSTDTC', 'Start Date/Time of Medical History Event', 'Char', '25', 'Timing', 'Perm', 'CRF'),
    v('MHENRF', 'End Relative to Reference Period', 'Char', '20', 'Timing', 'Perm', 'Derived'),
  ]),
  domainTemplate('EG', 'ECG Test Results', 'Findings', [
    v('EGTESTCD', 'ECG Test Short Name', 'Char', '8', 'Topic', 'Req', 'Assigned'),
    v('EGTEST', 'ECG Test Name', 'Char', '40', 'Synonym Qualifier', 'Req', 'Assigned'),
    v('EGORRES', 'Result or Finding in Original Units', 'Char', '40', 'Result Qualifier', 'Exp', 'CRF'),
    v('EGSTRESC', 'Character Result/Finding in Standard Format', 'Char', '40', 'Result Qualifier', 'Exp', 'Derived'),
    v('EGDTC', 'Date/Time of ECG', 'Char', '25', 'Timing', 'Exp', 'CRF'),
    v('EGPOS', 'ECG Position of Subject', 'Char', '40', 'Record Qualifier', 'Perm', 'CRF'),
    v('EGLOBXFL', 'Last Observation Before Exposure Flag', 'Char', '1', 'Record Qualifier', 'Perm', 'Derived', 'NY'),
  ]),
  domainTemplate('PE', 'Physical Examination', 'Findings', [
    v('PETESTCD', 'Body System Examined Short Name', 'Char', '8', 'Topic', 'Req', 'Assigned'),
    v('PETEST', 'Body System Examined', 'Char', '40', 'Synonym Qualifier', 'Req', 'Assigned'),
    v('PEORRES', 'Result or Finding in Original Units', 'Char', '40', 'Result Qualifier', 'Exp', 'CRF'),
    v('PESTRESC', 'Character Result/Finding in Standard Format', 'Char', '40', 'Result Qualifier', 'Exp', 'Derived'),
    v('PEDTC', 'Date/Time of Examination', 'Char', '25', 'Timing', 'Exp', 'CRF'),
    v('PESTAT', 'Completion Status', 'Char', '20', 'Record Qualifier', 'Perm', 'CRF'),
    v('PEREASND', 'Reason Not Done', 'Char', '200', 'Record Qualifier', 'Perm', 'CRF'),
    v('PELOBXFL', 'Last Observation Before Exposure Flag', 'Char', '1', 'Record Qualifier', 'Perm', 'Derived', 'NY'),
  ]),
  domainTemplate('IE', 'Inclusion/Exclusion Criteria Not Met', 'Findings', [
    v('IETESTCD', 'Inclusion/Exclusion Criterion Short Name', 'Char', '8', 'Topic', 'Req', 'Assigned'),
    v('IETEST', 'Inclusion/Exclusion Criterion', 'Char', '200', 'Synonym Qualifier', 'Req', 'Assigned'),
    v('IECAT', 'Category for Inclusion/Exclusion', 'Char', '80', 'Grouping Qualifier', 'Exp', 'Assigned'),
    v('IEORRES', 'Result or Finding in Original Units', 'Char', '40', 'Result Qualifier', 'Exp', 'CRF'),
    v('IESTRESC', 'Character Result/Finding in Standard Format', 'Char', '40', 'Result Qualifier', 'Exp', 'Derived'),
    v('IEDTC', 'Date/Time of Collection', 'Char', '25', 'Timing', 'Perm', 'CRF'),
  ]),
  domainTemplate('QS', 'Questionnaires', 'Findings', [
    v('QSTESTCD', 'Question Short Name', 'Char', '8', 'Topic', 'Req', 'Assigned'),
    v('QSTEST', 'Question Name', 'Char', '40', 'Synonym Qualifier', 'Req', 'Assigned'),
    v('QSCAT', 'Category for Question', 'Char', '80', 'Grouping Qualifier', 'Exp', 'Assigned'),
    v('QSORRES', 'Finding in Original Units', 'Char', '200', 'Result Qualifier', 'Exp', 'CRF'),
    v('QSSTRESC', 'Character Result/Finding in Standard Format', 'Char', '200', 'Result Qualifier', 'Exp', 'Derived'),
    v('QSDTC', 'Date/Time of Questionnaire', 'Char', '25', 'Timing', 'Exp', 'CRF'),
    v('QSBLFL', 'Baseline Flag', 'Char', '1', 'Record Qualifier', 'Perm', 'Derived', 'NY'),
    v('QSLOBXFL', 'Last Observation Before Exposure Flag', 'Char', '1', 'Record Qualifier', 'Perm', 'Derived', 'NY'),
  ]),
];

function cloneTemplates(templates: readonly DomainTemplate[]): DomainTemplate[] {
  return templates.map(template => ({
    ...template,
    keys: [...template.keys],
    variables: template.variables.map(variable => ({ ...variable })),
    valueLevelMetadata: template.valueLevelMetadata?.map(item => ({ ...item })),
    codelists: template.codelists?.map(item => ({ ...item })),
  }));
}

const CURATED_TEMPLATE_LIBRARY: Record<string, DomainTemplate[]> = Object.fromEntries(
  IG_VERSIONS.map(ig => [ig, cloneTemplates(BASE_TEMPLATES)]),
);

export const TEMPLATE_LIBRARY: Record<string, DomainTemplate[]> = {
  ...CURATED_TEMPLATE_LIBRARY,
  ...Object.fromEntries(
    Object.entries(CDISC_SDTMIG_REFERENCE).map(([ig, templates]) => [ig, cloneTemplates(templates as unknown as readonly DomainTemplate[])]),
  ),
};

export function getTemplatesForIg(igVersion: string): DomainTemplate[] {
  return TEMPLATE_LIBRARY[igVersion] || TEMPLATE_LIBRARY[IG_VERSIONS[0]];
}

export function getTemplateForDomain(igVersion: string, domain: string): DomainTemplate | undefined {
  return getTemplatesForIg(igVersion).find(template => template.domain === domain);
}

export function suppDomainName(domain: string): string {
  return `SUPP${domain.replace(/^SUPP/i, '').toUpperCase().slice(0, 4)}`;
}

export function isSuppDomain(domain: string): boolean {
  return /^SUPP[A-Z0-9]{2,4}$/i.test(domain) || /^SUPPQUAL$/i.test(domain);
}

export function variableKey(variable: Pick<SdtmVariable, 'name'>): string {
  return variable.name.toUpperCase();
}

export function instantiateVariable(
  templateDomain: string,
  variable: Omit<SdtmVariable, 'id' | 'sourceDomain' | 'sourceVariable' | 'derivation'>,
  sourceDomain = '',
): SdtmVariable {
  return {
    id: uid('sdtmvar'),
    ...variable,
    sourceDomain,
    sourceVariable: '',
    derivation: variable.origin === 'Assigned'
      ? `Assign ${variable.name === 'DOMAIN' ? `'${templateDomain}'` : variable.name}.`
      : `Map or derive ${variable.name} from raw source metadata.`,
  };
}

export function instantiateTemplate(template: DomainTemplate, igVersion: string, sourceDomains: string[] = []): SdtmDomainDesign {
  const sourceDomain = sourceDomains[0] || '';
  return {
    id: uid('sdtmdom'),
    domain: template.domain,
    name: template.name,
    igVersion,
    class: template.class,
    structure: template.structure,
    purpose: template.purpose,
    keys: [...template.keys],
    sourceDomains,
    variables: template.variables
      .filter(variable => variable.core !== 'Perm')
      .map(variable => instantiateVariable(template.domain, variable, sourceDomain)),
    supplementalQualifiers: [],
    valueLevelMetadata: (template.valueLevelMetadata || []).map(item => ({ id: uid('vlm'), ...item })),
    codelists: (template.codelists || []).map(item => ({ id: uid('ct'), ...item })),
  };
}

export function hydrateDomain(domain: Partial<SdtmDomainDesign>, igVersion: string): SdtmDomainDesign {
  const normalizedDomain = String(domain.domain || '').toUpperCase();
  const template = getTemplateForDomain(igVersion, normalizedDomain);
  return {
    id: domain.id || uid('sdtmdom'),
    domain: normalizedDomain || template?.domain || 'DM',
    name: domain.name || template?.name || `${normalizedDomain || 'DM'} Domain`,
    igVersion,
    class: domain.class || template?.class || 'Custom',
    structure: domain.structure || template?.structure || 'One record per subject per topic observation',
    purpose: domain.purpose || template?.purpose || `Generate ${normalizedDomain || 'DM'} from selected raw source domains.`,
    keys: Array.isArray(domain.keys) ? domain.keys : template?.keys || ['STUDYID', 'USUBJID'],
    sourceDomains: Array.isArray(domain.sourceDomains) ? domain.sourceDomains : [],
    variables: Array.isArray(domain.variables) ? domain.variables as SdtmVariable[] : [],
    supplementalQualifiers: Array.isArray(domain.supplementalQualifiers) ? domain.supplementalQualifiers : [],
    valueLevelMetadata: Array.isArray(domain.valueLevelMetadata) ? domain.valueLevelMetadata as ValueLevelMetadata[] : [],
    codelists: Array.isArray(domain.codelists) ? domain.codelists as CodelistTerm[] : [],
  };
}

export function permissibleVariablesForDomain(domain: SdtmDomainDesign): Array<Omit<SdtmVariable, 'id' | 'sourceDomain' | 'sourceVariable' | 'derivation'>> {
  const template = getTemplateForDomain(domain.igVersion, domain.domain);
  if (!template) return [];
  const selected = new Set(domain.variables.map(variableKey));
  return template.variables.filter(variable => variable.core === 'Perm' && !selected.has(variableKey(variable)));
}

export function addSupplementalQualifier(parentDomain: SdtmDomainDesign): SupplementalQualifier {
  return {
    id: uid('supp'),
    suppDomain: suppDomainName(parentDomain.domain),
    qnam: 'QNAM',
    qlabel: 'Supplemental qualifier label',
    qval: '',
    qorig: 'CRF',
    qeval: '',
    idvar: parentDomain.keys.find(key => /SEQ$/i.test(key)) || '',
    idvarval: '',
    sourceDomain: parentDomain.sourceDomains[0] || '',
    sourceVariable: '',
    derivation: `Create ${suppDomainName(parentDomain.domain)} row linked to ${parentDomain.domain}.`,
  };
}

export function suggestedTemplatesForSpec(spec: EcrfSpec | null, igVersion: string): DomainTemplate[] {
  if (!spec) return [];
  const templates = getTemplatesForIg(igVersion);
  const suggestions = new Set<string>();
  for (const raw of spec.domains) {
    const hay = `${raw.name} ${raw.crfPage}`.toUpperCase();
    if (raw.kind === 'demographics' || /\bDM\b|DEMOG/.test(hay)) suggestions.add('DM');
    if (raw.kind === 'disposition' || /\bDS\b|DISPOSITION/.test(hay)) suggestions.add('DS');
    if (raw.kind === 'exposure' || /\bEX\b|DOS|DRUG|TREATMENT/.test(hay)) suggestions.add('EX');
    if (raw.kind === 'eligibility' || /\bIE\b|INCLUSION|EXCLUSION|ELIG/.test(hay)) suggestions.add('IE');
    if (/\bAE\b|ADVERSE/.test(hay)) suggestions.add('AE');
    if (/\bVS\b|VITAL/.test(hay)) suggestions.add('VS');
    if (/\bLB\b|LAB/.test(hay)) suggestions.add('LB');
    if (/\bCM\b|CONMED|MEDICATION/.test(hay)) suggestions.add('CM');
    if (/\bMH\b|HISTORY/.test(hay)) suggestions.add('MH');
    if (raw.kind === 'visit' || /\bSV\b|VISIT/.test(hay)) suggestions.add('SV');
  }
  return templates.filter(template => suggestions.has(template.domain));
}

export function designFromSpec(spec: EcrfSpec, igVersion = 'SDTMIG 3.4'): SdtmDesignerState {
  const templates = suggestedTemplatesForSpec(spec, igVersion);
  return {
    schema: 'SyntheticSDTMDesigner.v0.2',
    studyName: spec.studyName,
    igVersion,
    domains: templates.map(template => instantiateTemplate(
      template,
      igVersion,
      spec.domains
        .filter(raw => `${raw.name} ${raw.crfPage}`.toUpperCase().includes(template.domain) || (raw.kind === 'demographics' && template.domain === 'DM'))
        .map(raw => raw.name),
    )),
  };
}
