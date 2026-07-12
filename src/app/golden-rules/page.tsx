'use client';

import { useState } from 'react';
import { ShieldCheck, AlertTriangle, Info, Filter } from 'lucide-react';
import { RULES, RULE_CATEGORIES, type RuleCategory, type RuleSeverity } from '@/lib/syntheticData/goldenRules';

const SEV_STYLE: Record<RuleSeverity, { bg: string; border: string; color: string; label: string; Icon: typeof AlertTriangle }> = {
  error: { bg: 'rgba(239,68,68,0.10)', border: 'rgba(239,68,68,0.35)', color: '#dc2626', label: 'Blocking', Icon: AlertTriangle },
  warning: { bg: 'var(--warning-bg)', border: 'var(--warning-border)', color: 'var(--warning-text)', label: 'Warning', Icon: AlertTriangle },
  info: { bg: 'rgba(37,99,235,0.08)', border: 'rgba(37,99,235,0.25)', color: '#1d4ed8', label: 'Info', Icon: Info },
};

export default function GoldenRulesPage() {
  const [filter, setFilter] = useState<RuleCategory | 'all'>('all');
  const visible = filter === 'all' ? RULES : RULES.filter(r => r.category === filter);
  const errorCount = RULES.filter(r => r.severity === 'error').length;

  return (
    <div className="max-w-6xl mx-auto py-6 md:py-10 space-y-6 px-4">
      <div className="space-y-2">
        <div className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider" style={{ background: 'var(--accent-muted)', color: 'var(--accent-text)', border: '1px solid var(--accent-border)' }}>
          <ShieldCheck size={13} /> Rule book
        </div>
        <h1 className="text-3xl md:text-4xl font-black" style={{ color: 'var(--text-primary)' }}>Clinical Trial Golden Rules</h1>
        <p className="max-w-3xl text-sm md:text-base leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          General laws that hold for almost any clinical study. Every generation pass — the deterministic engine and any
          AI-assisted request — is checked against these {RULES.length} rules <strong>first</strong>. {errorCount} are blocking:
          a generated dataset that violates one is rejected before you ever see it.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--text-faint)' }}><Filter size={13} /> Filter:</span>
        <button onClick={() => setFilter('all')} className="rounded-full px-3 py-1 text-xs font-bold"
          style={filter === 'all' ? { background: 'var(--accent)', color: '#fff' } : { background: 'var(--surface-3)', color: 'var(--text-muted)', border: '1px solid var(--inner-border)' }}>
          All ({RULES.length})
        </button>
        {RULE_CATEGORIES.map(c => {
          const n = RULES.filter(r => r.category === c.id).length;
          return (
            <button key={c.id} onClick={() => setFilter(c.id)} className="rounded-full px-3 py-1 text-xs font-bold"
              style={filter === c.id ? { background: 'var(--accent)', color: '#fff' } : { background: 'var(--surface-3)', color: 'var(--text-muted)', border: '1px solid var(--inner-border)' }}>
              {c.label} ({n})
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-3">
        {visible.map(rule => {
          const sev = SEV_STYLE[rule.severity];
          return (
            <div key={rule.id} className="rounded-lg p-5" style={{ background: 'var(--surface-2)', border: '1px solid var(--card-border)', borderLeft: `3px solid ${sev.color}` }}>
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold rounded px-1.5 py-0.5" style={{ background: 'var(--surface-3)', color: 'var(--text-muted)', border: '1px solid var(--inner-border)' }}>{rule.id}</span>
                  <h3 className="text-base font-black" style={{ color: 'var(--text-primary)' }}>{rule.title}</h3>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold" style={{ background: sev.bg, border: `1px solid ${sev.border}`, color: sev.color }}>
                  <sev.Icon size={12} /> {sev.label}
                </span>
              </div>
              <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-primary)' }}>{rule.statement}</p>
              <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <div className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Why it matters</div>
                  <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{rule.rationale}</div>
                </div>
                <div>
                  <div className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>Applies to</div>
                  <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{rule.appliesTo}</div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
