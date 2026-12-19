import React, { useEffect, useState } from 'react';

const DEFAULT_INGEST_URL = 'http://localhost:4000/api/v1/ingest/batch';

interface Config {
  apiKey: string;
  ingestUrl: string;
  enabled: boolean;
}

// jinAi design system, dark theme (the default). Values mirror the dashboard's
// --th-* tokens in dashboard/src/index.css.
const T = {
  bg: '#09090b',        // th-bg
  surface2: '#18181b',  // th-surface-2 / th-input-bg
  surface3: '#27272a',  // th-surface-3
  border: '#27272a',    // th-border / th-input-border
  text: '#fafafa',      // th-text
  text2: '#a1a1aa',     // th-text-2
  text3: '#71717a',     // th-text-3
  inputText: '#f4f4f5', // th-input-text
  accent: '#6366f1',    // th-accent
  success: '#22c55e',   // th-success
  wordmark: 'linear-gradient(90deg, #f472b6 0%, #c084fc 45%, #818cf8 100%)', // wordmark-pink → purple → indigo
  wordmarkSlate: '#8892b0',
  fontSans: '"Inter var", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  fontMono: '"JetBrains Mono", "Fira Code", "Cascadia Code", ui-monospace, monospace',
  fontWordmark: '"Segoe UI", "Helvetica Neue", Arial, sans-serif',
};

const wrap: React.CSSProperties = { padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px', fontFamily: T.fontSans };
const header: React.CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between' };
const brand: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '8px' };
const wordmark: React.CSSProperties = {
  fontFamily: T.fontWordmark, fontWeight: 800, fontSize: '18px', letterSpacing: '1px', lineHeight: 1.1,
  background: T.wordmark, WebkitBackgroundClip: 'text', backgroundClip: 'text', WebkitTextFillColor: 'transparent',
};
const tagline: React.CSSProperties = {
  fontFamily: T.fontWordmark, fontWeight: 800, fontSize: '7px', letterSpacing: '0.6px', color: T.wordmarkSlate,
};
const label: React.CSSProperties = { fontSize: '12px', color: T.text2, marginBottom: '4px' };
const input: React.CSSProperties = {
  width: '100%', padding: '7px 10px', fontSize: '12px', fontFamily: T.fontMono,
  background: T.surface2, border: `1px solid ${T.border}`, borderRadius: '6px', color: T.inputText, outline: 'none',
};
const footer: React.CSSProperties = { fontSize: '11px', color: T.text3, textAlign: 'center' };
const saved: React.CSSProperties = { fontSize: '12px', color: T.success, textAlign: 'center' };

function badge(on: boolean): React.CSSProperties {
  return {
    fontSize: '10px', fontWeight: 600, letterSpacing: '0.025em', textTransform: 'uppercase',
    padding: '2px 8px', borderRadius: '999px',
    background: on ? 'rgba(34,197,94,0.10)' : T.surface3,
    border: `1px solid ${on ? 'rgba(34,197,94,0.25)' : T.border}`,
    color: on ? T.success : T.text2,
  };
}

function toggle(on: boolean): React.CSSProperties {
  return {
    width: '100%', padding: '8px', fontSize: '13px', fontWeight: 600, fontFamily: T.fontSans,
    borderRadius: '6px', cursor: 'pointer', transition: 'background 0.15s',
    // Start = primary action (th-accent); Pause = secondary (surface).
    background: on ? T.surface2 : T.accent,
    border: `1px solid ${on ? T.border : T.accent}`,
    color: on ? T.text : '#fff',
  };
}

export default function App() {
  const [config, setConfig] = useState<Config>({ apiKey: '', ingestUrl: DEFAULT_INGEST_URL, enabled: false });
  const [isSaved, setIsSaved] = useState(false);

  useEffect(() => {
    chrome.storage.local.get(['apiKey', 'ingestUrl', 'enabled'], (r) => {
      setConfig({
        apiKey: (r['apiKey'] as string | undefined) ?? '',
        ingestUrl: (r['ingestUrl'] as string | undefined) ?? DEFAULT_INGEST_URL,
        enabled: (r['enabled'] as boolean | undefined) ?? false,
      });
    });
  }, []);

  function save(partial: Partial<Config>) {
    const next = { ...config, ...partial };
    setConfig(next);
    chrome.storage.local.set({ apiKey: next.apiKey, ingestUrl: next.ingestUrl, enabled: next.enabled }, () => {
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 1500);
    });
  }

  async function toggleCapture() {
    const nextEnabled = !config.enabled;
    if (nextEnabled) {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const captureTabId = tab?.id ?? null;
      chrome.storage.local.set({ enabled: true, captureTabId }, () => {
        setConfig(prev => ({ ...prev, enabled: true }));
        setIsSaved(true);
        setTimeout(() => setIsSaved(false), 1500);
      });
    } else {
      chrome.storage.local.set({ enabled: false, captureTabId: null }, () => {
        setConfig(prev => ({ ...prev, enabled: false }));
        setIsSaved(true);
        setTimeout(() => setIsSaved(false), 1500);
      });
    }
  }

  return (
    <div style={wrap}>
      <div style={header}>
        <div style={brand}>
          <img src="/icons/jinai-lamp-icon.webp" alt="" width={32} height={32} />
          <div>
            <div style={wordmark}>jinAi</div>
            <div style={tagline}>BUG INTELLIGENCE</div>
          </div>
        </div>
        <span style={badge(config.enabled)}>{config.enabled ? 'Active' : 'Paused'}</span>
      </div>

      <div>
        <div style={label}>Project API Key</div>
        <input
          style={input} type="password" placeholder="bi_live_••••••••"
          value={config.apiKey}
          onChange={(e) => setConfig((c) => ({ ...c, apiKey: e.target.value }))}
          onBlur={() => save({ apiKey: config.apiKey })}
        />
      </div>

      <div>
        <div style={label}>Ingest URL</div>
        <input
          style={input} type="text"
          value={config.ingestUrl}
          onChange={(e) => setConfig((c) => ({ ...c, ingestUrl: e.target.value }))}
          onBlur={() => save({ ingestUrl: config.ingestUrl })}
        />
      </div>

      <button style={toggle(config.enabled)} onClick={toggleCapture}>
        {config.enabled ? 'Pause Capture' : 'Start Capture'}
      </button>

      {isSaved && <div style={saved}>Saved</div>}
      <div style={footer}>Events flush every 5 s · max 20 per batch</div>
    </div>
  );
}
