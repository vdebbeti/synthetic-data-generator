import Link from 'next/link';
import {
  ArrowRight,
  ArrowRightLeft,
  BookOpen,
  Database,
  Download,
  FileArchive,
  FileSpreadsheet,
  MonitorCheck,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react';

type InstructionSection = {
  id: string;
  step: string;
  title: string;
  route: string;
  icon: LucideIcon;
  accent: string;
  goal: string;
  before: string[];
  doThis: string[];
  doneWhen: string[];
};

const sections: InstructionSection[] = [
  {
    id: 'ecrf-import',
    step: '01',
    title: 'Import eCRF Specification',
    route: '/ecrf-import',
    icon: FileSpreadsheet,
    accent: '#7c3aed',
    goal: 'Convert an Excel eCRF specification into normalized JSON that the rest of the workbench can use deterministically.',
    before: [
      'Use one worksheet per CRF page or domain.',
      'Include a variable-name column. Optional columns such as Label, Type, Length, Codelist, Required, and Notes improve downstream output.',
      'Download the sample workbook if you want a known-good test file.',
    ],
    doThis: [
      'Enter or confirm the study name.',
      'Upload the workbook.',
      'Review the parsed pages, import messages, domain-kind classifications, and JSON preview.',
      'Continue to Designer when there are no blocking import errors.',
    ],
    doneWhen: [
      'The Parsed Spec panel shows the expected CRF pages and variables.',
      'Status is Ready.',
      'The spec has been saved into the current run.',
    ],
  },
  {
    id: 'designer',
    step: '02',
    title: 'Raw Designer',
    route: '/designer',
    icon: SlidersHorizontal,
    accent: '#2563eb',
    goal: 'Review the imported spec and confirm the generation behavior for each CRF page before any data is created.',
    before: [
      'Import an eCRF spec first.',
      'Know which pages represent demographics, eligibility, disposition, exposure, visits, or other assessment data.',
    ],
    doThis: [
      'Select each imported CRF page from the domain list.',
      'Confirm the domain kind, because it controls which subjects receive records.',
      'Adjust variable names, labels, types, and codelists if the import needs cleanup.',
      'Save the reviewed spec before generating.',
    ],
    doneWhen: [
      'Every page has the right domain kind.',
      'Key variables and codelists look correct.',
      'The designer shows "Saved to this run."',
    ],
  },
  {
    id: 'generate-raw',
    step: '03',
    title: 'Generate Raw Datasets',
    route: '/generate',
    icon: Database,
    accent: '#9333ea',
    goal: 'Create linked raw datasets for five fixed subject scenarios, then gate the output through the golden-rule engine.',
    before: [
      'Import and review an eCRF spec.',
      'Use the deterministic engine unless you are explicitly testing the AI-assisted path.',
      'Confirm exposure and visit pages are correctly classified in the Designer.',
    ],
    doThis: [
      'Configure AI model routing and compiler controls, or use deterministic mode for fixed baselines.',
      'Click Generate code.',
      'Review the compiler request JSON and golden-rule report.',
      'Review generated code and the golden-rule section at the end of the page.',
    ],
    doneWhen: [
      'Golden-rule gate shows PASSED.',
      'Screen failure has no exposure or post-screening records.',
      'Discontinued subjects have no records after termination.',
      'The SAS program is available for copy or download.',
    ],
  },
  {
    id: 'raw-to-sdtm',
    step: '04',
    title: 'SDTM Designer',
    route: '/sdtm-mapping',
    icon: ArrowRightLeft,
    accent: '#0f766e',
    goal: 'Create selected SDTM metadata using IG templates or imported SDTM Excel specs.',
    before: [
      'Raw generation is recommended first.',
      'Choose the SDTMIG version expected for the study.',
      'Have an SDTM mapping workbook ready if you want to import an existing spec.',
    ],
    doThis: [
      'Add SDTM templates from the left-bottom template library, or import an SDTM Excel spec.',
      'Edit variable metadata, supplemental qualifier metadata, value-level metadata, and codelists for every selected SDTM.',
      'Save metadata before moving to Generate SDTM.',
    ],
    doneWhen: [
      'Every selected SDTM has the required variable metadata.',
      'SUPP-- rows, VLM, and codelists are captured where needed.',
      'The SDTM metadata is saved into the current run.',
    ],
  },
  {
    id: 'generate-sdtm',
    step: '05',
    title: 'Generate SDTM',
    route: '/generate-sdtm',
    icon: Database,
    accent: '#7c3aed',
    goal: 'Generate raw-to-SDTM mapping code from saved SDTM metadata.',
    before: [
      'Raw generation is recommended first.',
      'Save SDTM metadata from the designer.',
      'Confirm the backend target: SAS, R, or R+SAS.',
    ],
    doThis: [
      'Choose backend, model routing, temperature, and max tokens.',
      'Review the compiler request JSON.',
      'Generate SDTM mapping code, then copy or download it.',
    ],
    doneWhen: [
      'Mapping code is produced in the selected backend.',
      'Generated code and compiler request are saved into the current run.',
    ],
  },
  {
    id: 'core-validation',
    step: '06',
    title: 'CORE Validation',
    route: '/core-validation',
    icon: MonitorCheck,
    accent: '#0f766e',
    goal: 'Validate generated or uploaded SDTM package files using the browser CORE subset or the local CDISC CORE bridge.',
    before: [
      'Generate SDTM code and prepare the SDTM datasets, CSV package files, Dataset-JSON files, XPT files, or Define-XML you want to validate.',
      'Use Browser CORE Subset for quick page-local preflight checks.',
      'Use Local Python CORE when you need official engine coverage or XPT handling.',
    ],
    doThis: [
      'Upload datasets and optionally attach Define-XML.',
      'Confirm standard, version, and substandard settings.',
      'Run validation and review the findings summary, issue list, details, and rules tabs.',
      'Download findings as JSON or CSV, or save a validation run for later review comments.',
    ],
    doneWhen: [
      'Blocking errors are reviewed and either resolved or documented.',
      'Validation findings have been exported or saved if they are needed for review.',
      'The package is ready to move to audit packaging.',
    ],
  },
  {
    id: 'package-audit',
    step: '07',
    title: 'Package and Audit Trail',
    route: '/package-audit',
    icon: FileArchive,
    accent: '#be123c',
    goal: 'Review handoff JSON panels and create one downloadable JSON package with the spec, generated outputs, rule findings, mapping, provenance, and reviewer notes.',
    before: [
      'Complete the import, raw generation, and SDTM mapping stages for the most complete package.',
      'Add reviewer notes if there are assumptions, deviations, or sign-off comments.',
    ],
    doThis: [
      'Check run completeness.',
      'Review the handoff JSON panels.',
      'Review the golden-rule summary.',
      'Add reviewer notes.',
      'Download the audit package JSON.',
    ],
    doneWhen: [
      'All completeness checks needed for your review are green.',
      'The audit package downloads successfully.',
    ],
  },
];

export default function SyntheticDataInstructionsPage() {
  return (
    <div className="max-w-7xl mx-auto py-6 md:py-10 space-y-8 px-4">
      <section className="rounded-lg overflow-hidden" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)', borderLeft: '3px solid #7c3aed' }}>
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_0.75fr]">
          <div className="p-6 md:p-8 space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider" style={{ background: 'var(--accent-muted)', color: 'var(--accent-text)', border: '1px solid var(--accent-border)' }}>
              <BookOpen size={13} /> Instructions
            </div>
            <div>
              <h1 className="text-3xl md:text-5xl font-black" style={{ color: 'var(--text-primary)' }}>Synthetic Data Generator Instructions</h1>
              <p className="mt-3 max-w-3xl text-sm md:text-base leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                Use this page as the operating guide for the synthetic-data workbench: import an eCRF specification,
                review the generated JSON contract, create five linked raw-subject scenarios, map raw data to SDTM,
                and export an auditable package.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href="/ecrf-import" className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-black" style={{ background: '#7c3aed', color: '#fff' }}>
                Start import <ArrowRight size={15} />
              </Link>
              <a href="/documents/ecrf_spec_example.xlsx" download className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold" style={{ background: 'var(--surface-3)', color: 'var(--text-muted)', border: '1px solid var(--inner-border)' }}>
                Download sample eCRF spec <Download size={15} />
              </a>
            </div>
          </div>
          <div className="p-6 md:p-8 space-y-3" style={{ background: 'var(--surface-1)', borderLeft: '1px solid var(--card-border)' }}>
            <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Quick links</div>
            <div className="grid gap-2">
              {sections.map(section => (
                <a key={section.id} href={`#${section.id}`} className="flex items-center gap-2 rounded-lg p-2.5 text-sm font-bold" style={{ background: 'var(--surface-2)', border: '1px solid var(--accent-border)', color: 'var(--text-primary)' }}>
                  <section.icon size={15} style={{ color: section.accent }} />
                  <span className="flex-1">{section.step}. {section.title}</span>
                </a>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section id="sample-ecrf" className="rounded-lg p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)' }}>
        <div>
          <h2 className="text-lg font-black" style={{ color: 'var(--text-primary)' }}>Sample eCRF workbook</h2>
          <p className="mt-1 text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Use the example workbook to test import, designer review, raw generation, SDTM mapping, and audit packaging without preparing your own spec first.
          </p>
        </div>
        <a href="/documents/ecrf_spec_example.xlsx" download className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-black shrink-0" style={{ background: '#7c3aed', color: '#fff' }}>
          <Download size={15} /> Download eCRF spec
        </a>
      </section>

      <section className="grid grid-cols-1 gap-4">
        {sections.map(section => (
          <article key={section.id} id={section.id} className="scroll-mt-24 rounded-lg p-5 md:p-6" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)', borderLeft: `3px solid ${section.accent}` }}>
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
                  <section.icon size={19} style={{ color: section.accent }} />
                </div>
                <div>
                  <div className="text-xs font-black uppercase tracking-wider" style={{ color: section.accent }}>Step {section.step}</div>
                  <h2 className="text-xl md:text-2xl font-black" style={{ color: 'var(--text-primary)' }}>{section.title}</h2>
                  <p className="mt-1 text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>{section.goal}</p>
                </div>
              </div>
              <Link href={section.route} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-bold" style={{ background: 'var(--surface-3)', color: 'var(--text-muted)', border: '1px solid var(--inner-border)' }}>
                Open stage <ArrowRight size={15} />
              </Link>
            </div>

            <div className="mt-5 grid grid-cols-1 lg:grid-cols-3 gap-3">
              {[
                ['Before you start', section.before],
                ['Do this', section.doThis],
                ['Done when', section.doneWhen],
              ].map(([title, items]) => (
                <div key={title as string} className="rounded-lg p-4" style={{ background: 'var(--surface-3)', border: '1px solid var(--inner-border)' }}>
                  <h3 className="text-xs font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>{title as string}</h3>
                  <ul className="mt-3 space-y-2">
                    {(items as string[]).map(item => (
                      <li key={item} className="flex items-start gap-2 text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                        <span className="mt-1.5 h-1.5 w-1.5 rounded-full shrink-0" style={{ background: section.accent }} />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
