import type { SpecLanguage, SpecRow, SpecStandard } from './types';

const LANGUAGE_INSTRUCTIONS: Record<SpecLanguage, string> = {
  SAS: `Write production-ready SAS code.
- Use DATA steps and PROC SQL as appropriate.
- Include LENGTH, LABEL, and FORMAT/INFORMAT statements.
- Use proper SAS date conversions (input(), put(), date9., yymmdd10.).
- Add ATTRIB statements for variable attributes.
- Use libname references for source/target datasets.
- Include explicit LIBNAME statements near the top for each source/output library used, with placeholder paths if paths are unknown.
- Treat values like RAW.DM as dataset names only in SET, MERGE, PROC SQL FROM/JOIN, or DATA statements.
- Never write DATA-step assignments like STUDYID = RAW.STUDYID; or SUBJID = RAW.DM.SUBJID; SAS does not support libref.variable or libref.dataset.variable references on the right-hand side.
- After SET/MERGE, reference variables by their variable name, or use RENAME= options to avoid collisions.
- For multi-source derivations, use PROC SQL joins, DATA step MERGE with BY keys, or pre-summarized helper datasets.
- Prefer PROC SQL joins or sorted DATA step MERGE for cross-dataset lookups.
- If using a SAS hash object, declare and define it inside IF _N_=1 THEN DO; but run hash.find() outside that initialization block for each DATA step row.
- Include proper comments for each derivation block.`,

  R: `Write production-ready R code using tidyverse conventions.
- Use dplyr verbs (mutate, select, filter, left_join, case_when).
- Use lubridate for date conversions.
- Include proper column type coercion (as.numeric, as.character, as.Date).
- Use haven::read_sas() / haven::write_sas() for SAS dataset I/O if applicable.
- Use descriptive variable assignments with comments.`,

  Python: `Write production-ready Python code using pandas.
- Use pd.read_sas() or pd.read_csv() for input.
- Use pandas operations: assign, merge, apply, np.where.
- Use pd.to_datetime for date conversions.
- Include proper dtype casting and column renaming.
- Follow PEP 8 style guidelines with clear comments.`,

  SQL: `Write production-ready SQL code (ANSI SQL compatible).
- Use CREATE TABLE AS SELECT or INSERT INTO ... SELECT patterns.
- Use CASE WHEN for conditional logic.
- Use CAST/CONVERT for type conversions.
- Use LEFT JOIN for merging datasets.
- Include column aliases matching the target variable names and labels as comments.
- Add clear comments for each derivation block.`,
};

const STANDARD_CONTEXT: Record<SpecStandard, string> = {
  SDTM: `Use SDTM submission programming conventions. Respect domain-level target datasets, standard variable naming, ISO 8601 character date/time handling, controlled terminology placeholders, and traceable source-to-target mappings.`,
  ADaM: `Use ADaM analysis programming conventions. Respect ADSL/BDS/OCCDS-style structures where applicable, preserve traceability, include analysis-ready derivations, and keep PARAM/PARAMCD/AVAL/AVALC logic explicit when present.`,
};

export function chunkByTarget(rows: SpecRow[]): Record<string, SpecRow[]> {
  const groups: Record<string, SpecRow[]> = {};

  for (const row of rows) {
    const key = row.target || 'UNKNOWN';
    if (!groups[key]) groups[key] = [];
    groups[key].push(row);
  }

  return groups;
}

export function buildChunkPrompt(targetDataset: string, rows: SpecRow[]): string {
  const lines = rows.map(row => {
    let line = `Source: ${row.source} | Target: ${row.target} | Variable: ${row.variable}`;
    if (row.label) line += ` | Label: ${row.label}`;
    if (row.type) line += ` | Type: ${row.type}`;
    if (row.length) line += ` | Length: ${row.length}`;
    line += ` | Logic: ${row.logic || 'Direct Map'}`;
    return line;
  });

  return `Target Dataset: ${targetDataset}\n\nSpecification Rows:\n${lines.join('\n')}`;
}

export function buildSystemPrompt(
  language: SpecLanguage,
  specType: SpecStandard,
  standardVersion: string,
  skillsMarkdown: string = '',
): string {
  return `You are a Senior Clinical Programmer and CDISC expert specializing in ${specType} programming.

STANDARD CONTEXT:
- Standard family: ${specType}
- Implementation guide / model version selected by user: ${standardVersion}
- Version-aware rule: do not blend assumptions from other IG versions unless the spec explicitly requires it.
${STANDARD_CONTEXT[specType]}

USER-PROVIDED SKILLS.MD / STUDY CONVENTIONS:
${skillsMarkdown.trim() ? skillsMarkdown.trim() : 'None provided.'}

TASK:
Generate ${language} code that implements the mapping/derivation specification provided.
Each row in the spec defines one variable derivation: Source dataset, Target dataset, Variable name, Label, Type, Length, and Derivation Logic.

LANGUAGE-SPECIFIC REQUIREMENTS:
${LANGUAGE_INSTRUCTIONS[language]}

GENERAL RULES:
- Generate ONE consolidated program that processes ALL target datasets.
- Group derivations by target dataset with clear section headers.
- Include a program header comment with: Purpose, Author (Auto-generated), Date, Spec Type (${specType}), and Standard Version (${standardVersion}).
- Implement EVERY variable in the spec. Do not skip any rows.
- Use the EXACT variable names from the spec.
- If logic says "Direct Map", copy the source variable directly.
- If logic says "Hardcode", assign the literal value.
- If logic describes a conditional, implement the full conditional logic.
- If logic references date conversions, use proper ${language} date functions.
- Add inline comments explaining each derivation step.
- The output must be ONLY valid ${language} code. No markdown fences, no prose outside code comments.`;
}

export function buildUserPrompt(
  language: SpecLanguage,
  specType: SpecStandard,
  standardVersion: string,
  specRows: SpecRow[],
  targetDatasets: string[],
  allChunkPrompts: string,
  skillsMarkdown: string = '',
): string {
  return `Generate a complete ${language} program that implements ALL of the following ${specType} mapping specifications.

Selected standard version: ${standardVersion}
Total Variables: ${specRows.length}
Target Datasets: ${targetDatasets.join(', ')}

USER-PROVIDED SKILLS.MD / RAW-CDASH FORMAT GUIDANCE:
${skillsMarkdown.trim() ? skillsMarkdown.trim() : 'None provided.'}

${language === 'SAS' ? `SAS-SPECIFIC CLARIFICATION:
- Source values such as RAW.DM, RAW.EX, SDTM.DM, or ADSL are dataset references from the spec.
- Use them in SET/MERGE/PROC SQL FROM/JOIN statements, not as variable dereferences.
- Correct DATA step pattern: set raw.dm; subjid = subjid; or set raw.dm(rename=(subjid=raw_subjid)); subjid = raw_subjid;
- Incorrect patterns: studyid = raw.studyid; subjid = raw.dm.subjid;
- Do not use libref.variable or libref.dataset.variable syntax on the right-hand side of assignments.
- For lookups from another dataset, use PROC SQL joins or sorted MERGE unless a hash object is truly necessary.
- If a hash object is used, put only declaration/defineDone/call missing inside IF _N_=1 THEN DO; then call hash.find() after the END statement so it executes for every row.
- Include LIBNAME statements for source/output libraries before the derivation code.` : ''}

${'='.repeat(60)}
FULL SPECIFICATION:
${'='.repeat(60)}

${allChunkPrompts}

Generate the complete consolidated ${language} code now. Implement every variable listed above.`;
}

export function stripMarkdownFences(result: string): string {
  return result
    .replace(/^```[\w]*\n?/gm, '')
    .replace(/\n?```$/gm, '')
    .trim();
}
