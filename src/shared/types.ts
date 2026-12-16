// Types shared between the main process and the renderer.

export type EchoKind =
  | 'quotation'
  | 'resonance'
  | 'association'
  | 'refraction'
  | 'counterpoint'
  | 'inquiry'
  | 'recollection';

export interface Perspective {
  id: string;
  name: string;
  lens: string;
}

export interface Citation {
  book: number;
  title: string;
  author: string;
  translator?: string;
  context: string;
}

export interface Echo {
  citation?: Citation;
  perspective?: Pick<Perspective, 'id' | 'name'>;
  id: string;
  docId: string;
  createdAt: number;
  kind: EchoKind;
  text: string;
  /** A short verbatim quote from the human's writing the echo grew out of. */
  anchor: string;
  /** Character offset of the anchor at the time the echo was made (hint only). */
  anchorOffset: number;
  earlier?: { anchor: string; offset: number };
  dismissedAt?: number;
  keptAt?: number;
  /** The whole paragraph the anchor sat in when the echo was made. */
  anchorPara?: string;
  /** Made (experimentally) from the paragraph that was still being written. */
  forming?: boolean;
  /** Set when the person hovers/clicks to keep it from fading. */
  kept?: boolean;
  provider: string;
}

/** How present the other stream of thought is. */
export type Presence = 'sparse' | 'present' | 'lively';

import type { KeyProviderId } from './providers';
export type ProviderId = 'mock' | 'chatgpt' | KeyProviderId;

export interface Settings {
  mode: 'natural' | 'custom';
  customRoles: Perspective[];
  disabledRoles: string[];
  showRoles: boolean;
  revisit: boolean;
  delayedReveal: boolean;
  onlineQuotes: boolean;
  observing: boolean;
  provider: ProviderId;
  /** Endpoint overrides for OpenAI-compatible sources (empty = the source's official default). */
  endpoints: Partial<Record<string, string>>;
  /** When the person agreed that Echo may use their ChatGPT plan in the background (0 = not yet). */
  chatgptConsentAt: number;
  presence: Presence;
  model: string; // empty = provider default / first listed
  language: 'system' | 'zh' | 'en';
  theme: 'system' | 'light' | 'dark';
  /** Seconds before an un-kept echo has faded out completely. */
  fadeSeconds: number;
  /** Experimental: react to the paragraph being written after a pause. */
  formingEcho: boolean;
  /** The voice of the margin thoughts. */
  echoStyle: EchoStyle;
  /** Optional voice guidance the person wrote themselves; added to, never replacing, the core rules. */
  customVoice: string;
  /** Page zoom (Chromium zoom level, 0 = 100%); changed with Ctrl + mouse wheel. */
  zoomLevel: number;
  writingFont: string;
  writingSize: number;
}

export type EchoStyle = 'default' | 'quieter' | 'poetic' | 'sharper';

export const DEFAULT_SETTINGS: Settings = {
  mode: 'natural',
  customRoles: [],
  disabledRoles: [],
  showRoles: false,
  revisit: false,
  delayedReveal: false,
  onlineQuotes: false,
  observing: true,
  provider: 'mock',
  endpoints: {},
  chatgptConsentAt: 0,
  presence: 'sparse',
  model: '',
  language: 'system',
  theme: 'system',
  fadeSeconds: 600,
  formingEcho: false,
  echoStyle: 'default',
  customVoice: '',
  zoomLevel: 0,
  writingFont: 'hand',
  writingSize: 22,
};

export interface DocMeta {
  id: string;
  title: string;
  updatedAt: number;
  /** A few lines after the title, for the home page. */
  excerpt?: string;
  /** The group the person put this page in, if any. */
  groupId?: string;
}

/** A group of pages the person made by hand on the home page. */
export interface Group {
  id: string;
  name: string;
}

export interface DocSnapshot {
  docId: string;
  text: string;
  cursor: number;
  /** ms timestamp of the last keystroke */
  lastInputAt: number;
}

/** What the most recent consideration actually sent and decided (shown on request). */
export type QuoteStatus = 'catalog-error' | 'title-missing' | 'book-error' | 'passage-missing' |
  'timeout' | 'verified' | 'cancelled' | 'disabled' | 'invalid';
export type Report = Record<string, Record<string, number>>;
export type Interaction = 'kept' | 'released' | 'dismissed' | 'faded' | 'rewritten';
export interface ConsiderationRecord {
  trigger: 'fresh' | 'forming' | 'revisit' | 'linger';
  role?: string;
  kind?: EchoKind;
  quote?: QuoteStatus;
  modelMs?: number;
  verifyMs?: number;
  revealMs?: number;
  totalMs?: number;
  at: number;
  provider: ProviderId;
  sentChars: number;
  sentPreview: string; // the full text that left the machine (for non-mock providers)
  outcome: 'filtered' | 'silence' | 'echo' | 'error' | 'skipped';
  detail?: string;
}

export interface ProviderStatus {
  id: ProviderId;
  ready: boolean;
  label: string;
  detail?: string;
  account?: string;
}

export interface EchoAPI {
  openSource(docId: string, echoId: string): Promise<void>;
  listDocs(): Promise<DocMeta[]>;
  listGroups(): Promise<Group[]>;
  createGroup(name: string): Promise<Group>;
  renameGroup(id: string, name: string): Promise<void>;
  /** Deleting a group keeps its pages; they become ungrouped. */
  deleteGroup(id: string): Promise<void>;
  setDocGroup(docId: string, groupId: string | null): Promise<void>;
  openDoc(id: string): Promise<{ meta: DocMeta; text: string; echoes: Echo[] }>;
  /** Leaving a page: observation stops, and an empty page is discarded. */
  leaveDoc(id: string): Promise<void>;
  trashDoc(id: string): Promise<void>;
  restoreDoc(id: string): Promise<void>;
  newDoc(): Promise<{ meta: DocMeta; text: string; echoes: Echo[] }>;
  saveBeforeClose(id: string, text: string): boolean;
  saveDoc(id: string, text: string): Promise<void>;
  snapshot(s: DocSnapshot): void;
  keepEcho(docId: string, echoId: string, kept: boolean, dismiss?: boolean): Promise<void>;
  systemLanguage(): Promise<string>;
  getSettings(): Promise<Settings>;
  setSettings(patch: Partial<Settings>): Promise<Settings>;
  providerStatus(): Promise<ProviderStatus[]>;
  listModels(provider: ProviderId): Promise<{ id: string; label: string }[]>;
  chatgptSignIn(approved: boolean): Promise<{ ok: boolean; status: ProviderStatus }>;
  chatgptSignOut(): Promise<void>;
  setApiKey(key: string, provider?: ProviderId, base?: string): Promise<ProviderStatus>;
  diagnosticReport(): Promise<Report>;
  faded(rewritten: boolean): void;
  lastConsiderations(): Promise<ConsiderationRecord[]>;
  revealDocsFolder(): Promise<void>;
  onEcho(cb: (e: Echo) => void): () => void;
  onState(cb: (s: { thinking: boolean }) => void): () => void;
}

declare global {
  interface Window {
    echo: EchoAPI;
  }
}
