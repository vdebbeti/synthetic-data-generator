'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ArrowRightLeft,
  BookOpen,
  Database,
  FileArchive,
  FileSpreadsheet,
  FlaskConical,
  MonitorCheck,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';

const STAGES = [
  { href: '/', label: 'Overview', icon: FlaskConical, exact: true },
  { href: '/ecrf-import', label: 'eCRF Import', icon: FileSpreadsheet },
  { href: '/designer', label: 'Raw Designer', icon: SlidersHorizontal },
  { href: '/generate', label: 'Generate Raw', icon: Database },
  { href: '/sdtm-mapping', label: 'SDTM Designer', icon: ArrowRightLeft },
  { href: '/generate-sdtm', label: 'Generate SDTM', icon: Database },
  { href: '/core-validation', label: 'CORE Validation', icon: MonitorCheck },
  { href: '/package-audit', label: 'Package + Audit', icon: FileArchive },
];

function isActivePath(pathname: string, href: string, exact?: boolean) {
  if (exact) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function SynthHeader() {
  const pathname = usePathname() || '';
  return (
    <div
      className="sticky top-0 z-40 border-b"
      style={{
        top: 'var(--ch-topbar-height, 0px)',
        background: 'color-mix(in srgb, var(--surface-1) 55%, transparent)',
        backdropFilter: 'blur(28px) saturate(200%)',
        WebkitBackdropFilter: 'blur(28px) saturate(200%)',
        borderColor: 'rgba(255,255,255,0.14)',
        boxShadow: '0 8px 32px rgba(0,0,0,0.12), inset 0 1px 0 rgba(255,255,255,0.10)',
        isolation: 'isolate',
      }}
    >
      <div className="mx-auto max-w-[1600px] px-3 sm:px-4">
        <div className="flex items-center gap-3 pt-3 pb-2">
          <div className="flex items-center gap-2 pr-3 shrink-0" style={{ borderRight: '1px solid var(--divider)' }}>
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center"
              style={{ background: 'var(--accent)', boxShadow: '0 8px 18px rgba(15,118,110,0.18)' }}
            >
              <FlaskConical size={17} style={{ color: '#fff' }} />
            </div>
            <div className="leading-tight">
              <div className="text-sm font-black" style={{ color: 'var(--text-primary)' }}>Synthetic Data Generator</div>
              <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Test-data automation</div>
            </div>
          </div>
          <nav className="flex items-center gap-1 overflow-x-auto no-scrollbar flex-1">
            {STAGES.map(stage => {
              const active = isActivePath(pathname, stage.href, stage.exact);
              const Icon = stage.icon;
              return (
                <Link
                  key={stage.href}
                  href={stage.href}
                  className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-bold whitespace-nowrap transition"
                  style={active
                    ? { background: 'var(--accent)', color: '#fff', border: '1px solid var(--accent)', boxShadow: '0 8px 18px rgba(15,118,110,0.18)' }
                    : { background: 'var(--surface-1)', color: 'var(--text-primary)', border: '1px solid var(--accent-border)' }}
                >
                  <Icon size={13} /> {stage.label}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="flex items-center justify-between gap-3 pb-3">
          <div className="hidden sm:block text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>
            Setup, generation, validation, and audit support materials
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <Link
              href="/instructions"
              className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-bold whitespace-nowrap"
              style={{ background: 'var(--surface-1)', color: 'var(--text-primary)', border: '1px solid var(--accent-border)' }}
            >
              <BookOpen size={13} /> Instructions
            </Link>
            <Link
              href="/golden-rules"
              className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-bold whitespace-nowrap"
              style={{ background: 'var(--surface-1)', color: 'var(--text-primary)', border: '1px solid var(--accent-border)' }}
            >
              <ShieldCheck size={13} /> Golden Rules
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
