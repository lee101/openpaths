import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, Loader2, Plus, Trash2, Upload, Wand2, X } from 'lucide-react';
import { CodeBlock } from './CodeBlock';
import { SubscribePrompt } from './SubscribePrompt';
import { ensureSpaceApiKey, paywallFromResponse, type Paywall } from '../lib/paywall';
import { AUTH_EVENT } from '../lib/api';
import { prepareUploadFile } from '../lib/imageUpload';
import { normalizeUploadedAssetUrl } from '../lib/uploadUrls';
import { Field, apiError, inputCls, responseJSON, selectCls } from './VideoSpacePanel';
import {
  FLUX31_ASPECTS,
  FLUX31_EXAMPLES,
  FLUX31_RATES,
  FLUX31_RESOLUTIONS,
  type Flux31Mode,
  type Flux31Resolution,
} from '../data/flux31Examples';

type Lang = 'python' | 'javascript' | 'curl';

function storedAPIKey() {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem('op_api_key') || '';
}

function imageSnippetFor(payload: Record<string, unknown>, lang: Lang, apiKey: string): string {
  const key = apiKey.trim() || 'YOUR_API_KEY';
  const json = JSON.stringify(payload, null, 2);
  if (lang === 'python') {
    return `import requests\n\nresp = requests.post(\n    "https://openpaths.io/v1/images/generations",\n    headers={"Authorization": "Bearer ${key}"},\n    json=${json.replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False').replace(/\bnull\b/g, 'None')},\n)\nprint(resp.json()["data"][0]["url"])`;
  }
  if (lang === 'javascript') {
    return `const resp = await fetch("https://openpaths.io/v1/images/generations", {\n  method: "POST",\n  headers: {\n    "Authorization": "Bearer ${key}",\n    "Content-Type": "application/json",\n  },\n  body: JSON.stringify(${json}),\n});\nconst data = await resp.json();\nconsole.log(data.data[0].url);`;
  }
  return `curl https://openpaths.io/v1/images/generations \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(payload)}'`;
}

export function Flux31SpacePanel({ modelId, modelName, priceLabel }: { modelId: string; modelName: string; priceLabel?: string }) {
  const examples = FLUX31_EXAMPLES[modelId] || FLUX31_EXAMPLES['flux-3.1-image'];
  const rates = FLUX31_RATES[modelId] || FLUX31_RATES['flux-3.1-image'];

  const [mode, setMode] = useState<Flux31Mode>('text');
  const [prompt, setPrompt] = useState(examples.text.prompt);
  const [refUrls, setRefUrls] = useState<string[]>(['']);
  const [resolution, setResolution] = useState<Flux31Resolution>('1k');
  const [aspect, setAspect] = useState<(typeof FLUX31_ASPECTS)[number]>('16:9');
  const [outputFormat, setOutputFormat] = useState<'jpeg' | 'png'>('jpeg');
  const [expandPrompt, setExpandPrompt] = useState(false);
  const [outputUrl, setOutputUrl] = useState(examples.text.outputUrl);
  const [beforeUrl, setBeforeUrl] = useState<string | null>(null);
  const [generated, setGenerated] = useState(false);
  const [lang, setLang] = useState<Lang>('python');
  const [copied, setCopied] = useState(false);
  const [apiKey, setApiKey] = useState(storedAPIKey);
  const [loading, setLoading] = useState(false);
  const [uploadingIdx, setUploadingIdx] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [paywall, setPaywall] = useState<Paywall | null>(null);

  useEffect(() => {
    setMode('text');
    setPrompt(examples.text.prompt);
    setRefUrls(['']);
    setResolution(examples.text.resolution);
    setAspect(examples.text.aspectRatio);
    setOutputUrl(examples.text.outputUrl);
    setBeforeUrl(null);
    setGenerated(false);
    setError('');
  }, [modelId]);

  useEffect(() => {
    if (apiKey.trim()) localStorage.setItem('op_api_key', apiKey.trim());
  }, [apiKey]);

  useEffect(() => {
    const sync = () => {
      const key = storedAPIKey();
      if (key) setApiKey(key);
      setPaywall(current => (current?.kind === 'login' ? null : current));
    };
    window.addEventListener('auth-change', sync);
    window.addEventListener(AUTH_EVENT, sync);
    return () => {
      window.removeEventListener('auth-change', sync);
      window.removeEventListener(AUTH_EVENT, sync);
    };
  }, []);

  const resolveKey = async () => {
    const key = apiKey.trim() || await ensureSpaceApiKey();
    if (key && key !== apiKey) setApiKey(key);
    if (!key) setPaywall({ kind: 'login', message: 'Sign in to run this model.', subscribeUrl: '/pricing' });
    return key;
  };

  const showExample = (next: Flux31Mode) => {
    const ex = examples[next];
    setMode(next);
    setPrompt(ex.prompt);
    setRefUrls(ex.inputUrls?.length ? [...ex.inputUrls] : ['']);
    setResolution(ex.resolution);
    setAspect(ex.aspectRatio);
    setOutputUrl(ex.outputUrl);
    setBeforeUrl(ex.inputUrls?.[0] || null);
    setGenerated(false);
    setError('');
  };

  const cleanRefs = useMemo(() => refUrls.map(u => u.trim()).filter(Boolean), [refUrls]);
  const priceUSD = rates[resolution];

  const payload = useMemo(() => {
    const body: Record<string, unknown> = {
      model: modelId,
      prompt,
      resolution,
      aspect_ratio: aspect,
      output_format: outputFormat,
    };
    if (expandPrompt) body.enable_prompt_expansion = true;
    if (mode === 'edit') {
      body.image_urls = cleanRefs.length > 0 ? cleanRefs : ['https://example.com/source.jpg'];
    }
    return body;
  }, [modelId, prompt, resolution, aspect, outputFormat, expandPrompt, mode, cleanRefs]);

  const snippet = useMemo(() => imageSnippetFor(payload, lang, apiKey), [payload, lang, apiKey]);

  const copy = async () => {
    await navigator.clipboard.writeText(snippet);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const uploadImage = async (index: number, file: File | undefined) => {
    if (!file) return;
    const key = await resolveKey();
    if (!key) return;
    setUploadingIdx(index);
    setError('');
    setPaywall(null);
    try {
      const form = new FormData();
      form.append('file', await prepareUploadFile(file));
      const resp = await fetch('/v1/files/upload', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
      const data = await responseJSON(resp);
      const gate = paywallFromResponse(resp, data);
      if (gate) { setPaywall(gate); return; }
      if (!resp.ok || !data?.url) throw new Error(apiError(data, 'Image upload failed'));
      const url = normalizeUploadedAssetUrl(data.url);
      setRefUrls(prev => prev.map((v, i) => (i === index ? url : v)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed');
    } finally {
      setUploadingIdx(null);
    }
  };

  const generate = async () => {
    if (!prompt.trim()) { setError('Enter a prompt before generating.'); return; }
    if (mode === 'edit' && cleanRefs.length === 0) { setError('Add at least one reference image to edit.'); return; }
    const key = await resolveKey();
    if (!key) return;
    setLoading(true);
    setError('');
    setPaywall(null);
    try {
      const resp = await fetch('/v1/images/generations', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await responseJSON(resp);
      const gate = paywallFromResponse(resp, data);
      if (gate) { setPaywall(gate); return; }
      if (!resp.ok) throw new Error(apiError(data, `Image generation failed (${resp.status})`));
      const first = data?.data?.[0];
      const url = first?.url || (first?.b64_json ? `data:image/${outputFormat};base64,${first.b64_json}` : '');
      if (!url) throw new Error('The API completed without returning an image.');
      setBeforeUrl(mode === 'edit' ? cleanRefs[0] : null);
      setOutputUrl(url);
      setGenerated(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image generation failed');
    } finally {
      setLoading(false);
    }
  };

  const busy = loading || uploadingIdx !== null;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-0 lg:grid-cols-[minmax(0,1fr)_minmax(360px,440px)]" data-testid="flux31-space-panel">
      <div className="relative flex flex-col border-b border-white/20 bg-black lg:border-b-0 lg:border-r">
        <div className="relative flex flex-1 items-center justify-center bg-black p-4">
          {beforeUrl ? (
            <div className="grid w-full gap-3 sm:grid-cols-2">
              <figure className="overflow-hidden rounded border border-white/15 bg-white/[0.03]">
                <img src={beforeUrl} alt="Reference input" className="aspect-video w-full object-contain bg-black" />
                <figcaption className="border-t border-white/10 px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-wider text-white/55">Input reference</figcaption>
              </figure>
              <figure className="overflow-hidden rounded border border-white/25 bg-white/[0.03]">
                <img src={outputUrl} alt="Edited output" className="aspect-video w-full object-contain bg-black" data-testid="flux31-output" />
                <figcaption className="border-t border-white/10 px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-wider text-emerald-300">{generated ? 'Edited output' : 'Example edit'}</figcaption>
              </figure>
            </div>
          ) : (
            <img
              src={outputUrl}
              alt={`${modelName} output`}
              className="mx-auto max-h-[540px] w-full rounded bg-black object-contain"
              data-testid="flux31-output"
            />
          )}
          <div className="absolute left-3 top-3 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-white/70">
            <span className="rounded border border-white/15 bg-black/75 px-2 py-1 backdrop-blur">{generated ? 'Generated output' : 'Real example output'}</span>
          </div>
          {outputUrl && (
            <a href={outputUrl} download target="_blank" rel="noreferrer" className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded border border-white/20 bg-black/75 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-white/75 backdrop-blur hover:border-white/50 hover:text-white">
              <Download className="h-3 w-3" /> Open
            </a>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-white/15 px-3 py-2.5">
          <span className="font-mono text-[10px] uppercase tracking-wider text-white/45">Load example</span>
          {(['text', 'edit'] as const).map(id => (
            <button key={id} type="button" onClick={() => showExample(id)} disabled={busy}
              className="rounded border border-white/20 px-2.5 py-1 font-mono text-[11px] text-white/65 transition-colors hover:border-white/50 hover:text-white disabled:opacity-50"
              data-testid={`flux31-example-${id}`}>
              {examples[id].label}
            </button>
          ))}
        </div>
      </div>

      <div className="p-4">
        <div className="mb-3 grid grid-cols-2 gap-1 rounded border border-white/20 bg-black p-1" role="tablist">
          {(['text', 'edit'] as const).map(id => (
            <button key={id} type="button" role="tab" aria-selected={mode === id} disabled={busy}
              onClick={() => { setMode(id); setError(''); }}
              className={`rounded px-2 py-1.5 font-mono text-[11px] transition-colors ${mode === id ? 'bg-white font-bold text-black' : 'text-white/55 hover:text-white'}`}
              data-testid={`flux31-mode-${id}`}>
              {id === 'text' ? 'Text → Image' : 'Edit Image (up to 10 refs)'}
            </button>
          ))}
        </div>

        <Field label={mode === 'text' ? 'Prompt' : 'Edit instruction'}>
          <textarea value={prompt} onChange={e => setPrompt(e.target.value)} rows={5} className={`${inputCls} resize-y text-sm leading-relaxed`} data-testid="flux31-prompt" />
        </Field>

        {mode === 'edit' && (
          <div className="mt-3 space-y-2">
            <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-white/55">
              <span>Reference images ({refUrls.length}/10)</span>
              {refUrls.length < 10 && (
                <button type="button" disabled={busy} onClick={() => setRefUrls(prev => [...prev, ''])} className="inline-flex items-center gap-1 text-white/60 hover:text-white">
                  <Plus className="h-3 w-3" /> Add image
                </button>
              )}
            </div>
            {refUrls.map((url, idx) => (
              <div key={idx} className="flex gap-1.5">
                <input value={url} disabled={busy} onChange={e => setRefUrls(prev => prev.map((v, i) => (i === idx ? e.target.value : v)))}
                  placeholder="https://example.com/photo.jpg" className={inputCls} />
                <label className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded border border-white/15 px-2.5 text-white/60 hover:border-white/50 hover:text-white">
                  {uploadingIdx === idx ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                  <input type="file" accept="image/*" disabled={busy} className="sr-only" onChange={e => { void uploadImage(idx, e.target.files?.[0]); e.target.value = ''; }} />
                </label>
                {refUrls.length > 1 && (
                  <button type="button" disabled={busy} onClick={() => setRefUrls(prev => prev.filter((_, i) => i !== idx))} className="rounded border border-white/15 px-2 text-white/50 hover:text-white">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="my-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <Field label="Resolution">
            <select value={resolution} onChange={e => setResolution(e.target.value as Flux31Resolution)} className={selectCls} data-testid="flux31-resolution">
              {FLUX31_RESOLUTIONS.map(r => <option key={r} value={r} className="bg-black">{r.toUpperCase()}</option>)}
            </select>
          </Field>
          <Field label="Aspect">
            <select value={aspect} onChange={e => setAspect(e.target.value as (typeof FLUX31_ASPECTS)[number])} className={selectCls} data-testid="flux31-aspect">
              {FLUX31_ASPECTS.map(r => <option key={r} value={r} className="bg-black">{r}</option>)}
            </select>
          </Field>
          <Field label="Format">
            <select value={outputFormat} onChange={e => setOutputFormat(e.target.value as 'jpeg' | 'png')} className={selectCls}>
              <option value="jpeg" className="bg-black">JPEG</option>
              <option value="png" className="bg-black">PNG</option>
            </select>
          </Field>
          <Field label="Expand">
            <button type="button" onClick={() => setExpandPrompt(v => !v)}
              className={`w-full rounded border px-2 py-2 font-mono text-xs transition-colors ${expandPrompt ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200' : 'border-white/20 bg-black text-white/50'}`}>
              {expandPrompt ? 'on' : 'off'}
            </button>
          </Field>
        </div>

        <p className="mt-2 font-mono text-xs text-white/60" data-testid="flux31-price">
          ${priceUSD.toFixed(3)} per image at {resolution.toUpperCase()} · {mode === 'edit' ? 'edit-image' : 'text-to-image'}
        </p>

        <button type="button" onClick={generate} disabled={busy}
          className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded border border-white bg-white px-4 py-2.5 font-mono text-sm font-bold text-black transition-colors hover:bg-white/90 disabled:opacity-60"
          data-testid="flux31-generate">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
          {loading ? 'Generating image…' : mode === 'edit' ? 'Edit image here' : 'Generate image here'}
        </button>

        {paywall && <SubscribePrompt paywall={paywall} modelName={modelName} priceLabel={priceLabel} onDismiss={() => setPaywall(null)} />}
        {error && <p className="mt-3 rounded border border-red-400/20 bg-red-400/10 px-3 py-2 text-xs font-mono text-red-200" role="alert">{error}</p>}
      </div>

      <div className="border-t border-white/20 p-4 lg:col-span-2">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-white/65">Image API example</h3>
            <p className="mt-1 text-xs text-white/50">One model ID for both text-to-image and multi-reference editing. Passing image_urls automatically selects edit-image.</p>
          </div>
          <div className="w-full sm:ml-auto sm:w-64">
            <Field label="OpenPaths API key">
              <input type="password" value={apiKey} onChange={e => setApiKey(e.target.value)} placeholder="op-..." autoComplete="off" className={inputCls} />
            </Field>
          </div>
          <button type="button" onClick={copy} className="inline-flex items-center gap-2 rounded border border-white/12 px-3 py-2 font-mono text-xs text-white/60 transition-colors hover:border-white/50 hover:text-white">
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy request'}
          </button>
        </div>
        <div className="mb-3 flex flex-wrap gap-2">
          {(['python', 'javascript', 'curl'] as const).map(l => (
            <button key={l} type="button" onClick={() => setLang(l)}
              className={`rounded px-3 py-1.5 font-mono text-xs transition-colors ${lang === l ? 'bg-white text-black' : 'border border-white/20 text-white/45 hover:text-white'}`}>
              {l === 'javascript' ? 'JavaScript' : l === 'python' ? 'Python' : 'cURL'}
            </button>
          ))}
        </div>
        <CodeBlock code={snippet} language={lang === 'curl' ? 'bash' : lang} containerClassName="overflow-hidden rounded-lg border border-white/20 bg-black/60" preClassName="max-h-[420px] text-xs" />
      </div>
    </div>
  );
}
