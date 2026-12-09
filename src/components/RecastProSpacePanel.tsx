import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Loader2, Plus, Trash2, Upload, Wand2 } from 'lucide-react';
import { CodeBlock } from './CodeBlock';
import { SubscribePrompt } from './SubscribePrompt';
import { ensureSpaceApiKey, paywallFromResponse, type Paywall } from '../lib/paywall';
import { AUTH_EVENT } from '../lib/api';
import { prepareUploadFile } from '../lib/imageUpload';
import { normalizeUploadedAssetUrl } from '../lib/uploadUrls';
import { Field, apiError, inputCls, pollVideoJob, responseJSON, selectCls, snippetFor } from './VideoSpacePanel';
import { RECAST_PRO_EXAMPLE, RECAST_PRO_MODEL_ID, RECAST_PRO_RATES } from '../data/recastProExamples';

type Lang = 'python' | 'javascript' | 'curl';

function storedAPIKey() {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem('op_api_key') || '';
}

export function RecastProSpacePanel({ modelName, priceLabel }: { modelName: string; priceLabel?: string }) {
  const [videoUrl, setVideoUrl] = useState(RECAST_PRO_EXAMPLE.sourceVideoUrl);
  const [refUrls, setRefUrls] = useState<string[]>([RECAST_PRO_EXAMPLE.referenceImageUrl]);
  const [resolution, setResolution] = useState<keyof typeof RECAST_PRO_RATES>(RECAST_PRO_EXAMPLE.resolution);
  const [keepOutfit, setKeepOutfit] = useState(RECAST_PRO_EXAMPLE.keepOriginalOutfit);
  const [prompt, setPrompt] = useState('');
  const [outputUrl, setOutputUrl] = useState(RECAST_PRO_EXAMPLE.outputVideoUrl);
  const [posterUrl, setPosterUrl] = useState<string | undefined>(RECAST_PRO_EXAMPLE.outputPosterUrl);
  const [viewMode, setViewMode] = useState<'output' | 'compare'>('compare');
  const [generated, setGenerated] = useState(false);
  const [lang, setLang] = useState<Lang>('python');
  const [copied, setCopied] = useState(false);
  const [apiKey, setApiKey] = useState(storedAPIKey);
  const [loading, setLoading] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [paywall, setPaywall] = useState<Paywall | null>(null);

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

  const cleanRefs = useMemo(() => refUrls.map(u => u.trim()).filter(Boolean), [refUrls]);

  const payload = useMemo(() => {
    const body: Record<string, unknown> = {
      model: RECAST_PRO_MODEL_ID,
      video_url: videoUrl.trim() || 'https://example.com/source-video.mp4',
      reference_image_urls: cleanRefs.length > 0 ? cleanRefs : ['https://example.com/person.jpg'],
      resolution,
      keep_original_outfit: keepOutfit,
    };
    if (prompt.trim()) body.prompt = prompt.trim();
    return body;
  }, [videoUrl, cleanRefs, resolution, keepOutfit, prompt]);

  const snippet = useMemo(() => snippetFor(payload, lang, apiKey), [payload, lang, apiKey]);

  const copy = async () => {
    await navigator.clipboard.writeText(snippet);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const uploadMedia = async (slot: string, file: File | undefined, isImage: boolean, apply: (url: string) => void) => {
    if (!file) return;
    const key = await resolveKey();
    if (!key) return;
    setUploadingSlot(slot);
    setError('');
    setPaywall(null);
    try {
      const form = new FormData();
      form.append('file', isImage ? await prepareUploadFile(file) : file);
      const resp = await fetch('/v1/files/upload', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
      const data = await responseJSON(resp);
      const gate = paywallFromResponse(resp, data);
      if (gate) { setPaywall(gate); return; }
      if (!resp.ok || !data?.url) throw new Error(apiError(data, 'Upload failed'));
      apply(normalizeUploadedAssetUrl(data.url));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadingSlot(null);
    }
  };

  const generate = async () => {
    if (!videoUrl.trim()) { setError('Upload or paste a 5–30s source video.'); return; }
    if (cleanRefs.length < 1 || cleanRefs.length > 2) { setError('Add 1 or 2 reference person photos.'); return; }
    const key = await resolveKey();
    if (!key) return;
    setLoading(true);
    setError('');
    setPaywall(null);
    try {
      const resp = await fetch('/v1/videos/generations?async=true', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      let data = await responseJSON(resp);
      const gate = paywallFromResponse(resp, data);
      if (gate) { setPaywall(gate); return; }
      if (!resp.ok) throw new Error(apiError(data, `Recast Pro failed (${resp.status})`));
      if (data?.status === 'failed') throw new Error(apiError(data, 'Recast Pro failed'));
      if (data?.id && data?.status !== 'completed') data = await pollVideoJob(key, data.id);
      const result = data?.result || data;
      if (!result?.video_url) throw new Error('The API completed without returning a video URL.');
      setOutputUrl(result.video_url);
      setPosterUrl(undefined);
      setGenerated(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recast Pro failed');
    } finally {
      setLoading(false);
    }
  };

  const busy = loading || uploadingSlot !== null;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-0 lg:grid-cols-[minmax(0,1fr)_minmax(360px,440px)]" data-testid="recast-pro-space-panel">
      <div className="relative flex flex-col border-b border-white/20 bg-black lg:border-b-0 lg:border-r">
        <div className="flex-1 p-4">
          {viewMode === 'compare' ? (
            <div className="space-y-3">
              <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_160px]">
                <figure className="overflow-hidden rounded border border-white/15 bg-white/[0.03]">
                  <video src={videoUrl} poster={videoUrl === RECAST_PRO_EXAMPLE.sourceVideoUrl ? RECAST_PRO_EXAMPLE.sourcePosterUrl : undefined} controls playsInline preload="metadata" className="aspect-video w-full bg-black object-contain" />
                  <figcaption className="border-t border-white/10 px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-wider text-white/55">Source video</figcaption>
                </figure>
                <figure className="flex flex-col overflow-hidden rounded border border-white/15 bg-white/[0.03]">
                  <img src={cleanRefs[0] || RECAST_PRO_EXAMPLE.referenceImageUrl} alt="Reference person" className="aspect-square w-full flex-1 object-cover bg-black" />
                  <figcaption className="border-t border-white/10 px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-wider text-white/55">Reference face</figcaption>
                </figure>
              </div>
              <figure className="overflow-hidden rounded border border-emerald-400/30 bg-white/[0.03]">
                <video key={outputUrl} src={outputUrl} poster={posterUrl} controls playsInline preload="metadata" className="aspect-video w-full bg-black object-contain" data-testid="recast-pro-output" />
                <figcaption className="border-t border-white/10 px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-wider text-emerald-300">
                  {generated ? 'Recast Pro output' : 'Real example output · motion, camera & original sound preserved'}
                </figcaption>
              </figure>
            </div>
          ) : (
            <video key={outputUrl} src={outputUrl} poster={posterUrl} controls playsInline preload="metadata" className="mx-auto aspect-video w-full bg-black object-contain" data-testid="recast-pro-output" />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-white/15 px-3 py-2.5">
          <span className="font-mono text-[10px] uppercase tracking-wider text-white/45">View</span>
          <button type="button" onClick={() => setViewMode('compare')} className={`rounded border px-2.5 py-1 font-mono text-[11px] ${viewMode === 'compare' ? 'border-white bg-white text-black font-bold' : 'border-white/20 text-white/65'}`}>
            Inputs + Output
          </button>
          <button type="button" onClick={() => setViewMode('output')} className={`rounded border px-2.5 py-1 font-mono text-[11px] ${viewMode === 'output' ? 'border-white bg-white text-black font-bold' : 'border-white/20 text-white/65'}`}>
            Output only
          </button>
        </div>
      </div>

      <div className="p-4">
        <Field label="Source video (5–30 seconds)">
          <div className="flex gap-1.5">
            <input value={videoUrl} disabled={busy} onChange={e => setVideoUrl(e.target.value)} placeholder="https://example.com/clip.mp4" className={inputCls} data-testid="recast-pro-video-url" />
            <label className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded border border-white/15 px-2.5 text-white/60 hover:border-white/50 hover:text-white">
              {uploadingSlot === 'video' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              <input type="file" accept="video/*" disabled={busy} className="sr-only" onChange={e => { void uploadMedia('video', e.target.files?.[0], false, setVideoUrl); e.target.value = ''; }} />
            </label>
          </div>
        </Field>

        <div className="mt-3 space-y-2">
          <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-white/55">
            <span>Reference people ({refUrls.length}/2)</span>
            {refUrls.length < 2 && (
              <button type="button" disabled={busy} onClick={() => setRefUrls(prev => [...prev, ''])} className="inline-flex items-center gap-1 text-white/60 hover:text-white">
                <Plus className="h-3 w-3" /> Add 2nd person
              </button>
            )}
          </div>
          {refUrls.map((url, idx) => (
            <div key={idx} className="flex gap-1.5">
              <input value={url} disabled={busy} onChange={e => setRefUrls(prev => prev.map((v, i) => (i === idx ? e.target.value : v)))} placeholder="https://example.com/person.jpg" className={inputCls} />
              <label className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded border border-white/15 px-2.5 text-white/60 hover:border-white/50 hover:text-white">
                {uploadingSlot === `ref-${idx}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                <input type="file" accept="image/*" disabled={busy} className="sr-only" onChange={e => { void uploadMedia(`ref-${idx}`, e.target.files?.[0], true, u => setRefUrls(prev => prev.map((v, i) => (i === idx ? u : v)))); e.target.value = ''; }} />
              </label>
              {refUrls.length > 1 && (
                <button type="button" disabled={busy} onClick={() => setRefUrls(prev => prev.filter((_, i) => i !== idx))} className="rounded border border-white/15 px-2 text-white/50 hover:text-white">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="my-3 grid grid-cols-2 gap-2.5">
          <Field label="Resolution">
            <select value={resolution} onChange={e => setResolution(e.target.value as keyof typeof RECAST_PRO_RATES)} className={selectCls} data-testid="recast-pro-resolution">
              {(Object.keys(RECAST_PRO_RATES) as (keyof typeof RECAST_PRO_RATES)[]).map(r => <option key={r} value={r} className="bg-black">{r}</option>)}
            </select>
          </Field>
          <Field label="Keep original outfit">
            <button type="button" onClick={() => setKeepOutfit(v => !v)}
              className={`w-full rounded border px-3 py-2 font-mono text-xs transition-colors ${keepOutfit ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200' : 'border-white/20 bg-black text-white/50'}`}>
              {keepOutfit ? 'yes' : 'no'}
            </button>
          </Field>
        </div>

        <Field label="Optional guidance prompt">
          <textarea value={prompt} onChange={e => setPrompt(e.target.value)} rows={2} placeholder="Optional styling or lighting guidance..." className={`${inputCls} resize-y text-sm`} />
        </Field>

        <p className="mt-3 font-mono text-xs text-white/60" data-testid="recast-pro-price">
          ${RECAST_PRO_RATES[resolution].toFixed(2)}/s at {resolution} · billed by output video duration
        </p>

        <button type="button" onClick={generate} disabled={busy}
          className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded border border-white bg-white px-4 py-2.5 font-mono text-sm font-bold text-black transition-colors hover:bg-white/90 disabled:opacity-60"
          data-testid="recast-pro-generate">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
          {loading ? 'Recasting video…' : 'Swap person in video'}
        </button>

        {paywall && <SubscribePrompt paywall={paywall} modelName={modelName} priceLabel={priceLabel} onDismiss={() => setPaywall(null)} />}
        {error && <p className="mt-3 rounded border border-red-400/20 bg-red-400/10 px-3 py-2 text-xs font-mono text-red-200" role="alert">{error}</p>}
      </div>

      <div className="border-t border-white/20 p-4 lg:col-span-2">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-white/65">Recast Pro API example</h3>
            <p className="mt-1 text-xs text-white/50">Replace one or two people in a 5–30s clip while keeping original motion, camera angles, cuts, and sound.</p>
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
