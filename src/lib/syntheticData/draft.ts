'use client';
// ============================================================
// SYNTHETIC DATA GENERATOR — LOCAL DRAFT PERSISTENCE
// ------------------------------------------------------------
// Browser-local (IndexedDB) draft so the pipeline carries state
// between pages: imported spec -> designer edits -> generation
// output -> golden-rule report -> SDTM mapping -> audit package.
// Mirrors the ARS-CORE draft pattern but stays purely local
// (no server tables) to keep the new tool self-contained.
// ============================================================
import type { EcrfSpec } from './types';
import type { GoldenRuleReport } from './goldenRules';

const DB_NAME = 'synthetic-data-drafts';
const DB_VERSION = 1;
const STORE = 'drafts';
const SESSION_ID = 'local-synthetic-session';

export interface SynthDraft {
  sessionId: string;
  updatedAt: string;
  studyName?: string;
  spec?: EcrfSpec;
  rawGenerated?: {
    sas?: string;
    domainCount?: number;
    recordCount?: number;
    report?: GoldenRuleReport;
    engine?: 'deterministic' | 'ai-assisted';
    compilerRequest?: unknown;
    generatedCode?: unknown;
    generatedAt?: string;
  };
  sdtm?: {
    mappingText?: string;
    designerState?: unknown;
    compilerRequest?: unknown;
    generatedCode?: unknown;
    code?: string;
    targetDomains?: string[];
    report?: GoldenRuleReport;
    generatedAt?: string;
  };
  audit?: {
    notes?: string;
  };
}

function isBrowser() { return typeof window !== 'undefined'; }

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'sessionId' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadSynthDraft(): Promise<SynthDraft | null> {
  if (!isBrowser()) return null;
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const r = tx.objectStore(STORE).get(SESSION_ID);
      r.onsuccess = () => resolve((r.result as SynthDraft | undefined) || null);
      r.onerror = () => reject(r.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function updateSynthDraft(patch: Partial<Omit<SynthDraft, 'sessionId' | 'updatedAt'>>): Promise<void> {
  if (!isBrowser()) return;
  try {
    const current = await loadSynthDraft();
    const next: SynthDraft = {
      sessionId: SESSION_ID,
      ...current,
      ...patch,
      rawGenerated: { ...current?.rawGenerated, ...patch.rawGenerated },
      sdtm: { ...current?.sdtm, ...patch.sdtm },
      audit: { ...current?.audit, ...patch.audit },
      updatedAt: new Date().toISOString(),
    };
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(next);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
    window.dispatchEvent(new CustomEvent('synthetic-data-draft-saved', { detail: next }));
  } catch {
    // local convenience only
  }
}

export async function clearSynthDraft(): Promise<void> {
  if (!isBrowser()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(SESSION_ID);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
    window.dispatchEvent(new CustomEvent('synthetic-data-draft-saved'));
  } catch {
    // ignore
  }
}
