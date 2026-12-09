import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Loader2, Upload, Wand2, X } from 'lucide-react';
import { CodeBlock } from './CodeBlock';
import { SubscribePrompt } from './SubscribePrompt';
import { ensureSpaceApiKey, paywallFromResponse, type Paywall } from '../lib/paywall';
import { AUTH_EVENT } from '../lib/api';
import { prepareUploadFile } from '../lib/imageUpload';
import { normalizeUploadedAssetUrl } from '../lib/uploadUrls';
import { Field, apiError, inputCls, pollVideoJob, responseJSON, selectCls, snippetFor } from './VideoSpacePanel';
import {
  HAPPY_WAN_ASPECTS,
  HAPPY_WAN_EXAMPLES,
  HAPPY_WAN_MAX_SECONDS,
  HAPPY_WAN_MIN_SECONDS,
  HAPPY_WAN_MODEL_ID,
  HAPPY_WAN_RATES,
  type HappyWanMode,
} from '../data/happyWanExamples';

type Lang = 'python' | 'javascript' | 'curl';

const MODES: { id: HappyWanMode; label: string }[] = [
  { id: 'text', label: 'Text' },
  { id: 'image', label: 'Image' },
  { id: 'reference', label: 'Reference' },
  { id: 'edit', label: 'Edit' },
  { id: 'extend', label: 'Extend' },
];

function storedAPIKey() {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem('op_api_key') || '';
}

export function HappyWanSpacePanel({ modelName, priceLabel }: { modelName: string; priceLabel?: string }) {
  const [mode, setMode] = useState<HappyWanMode>('text');
  const [prompt, setPrompt] = useState(HAPPY_WAN_EXAMPLES.text.prompt);
  const [startUrl, setStartUrl] = useState('');
  const [endUrl, setEndUrl] = useState('');
  const [refImageUrl, setRefImageUrl] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [duration, setDuration] = useState(5);
  const [resolution, setResolution] = useState<keyof typeof HAPPY_WAN_RATES>('720p');
  const [aspect, setAspect] = useState<(typeof HAPPY_WAN_ASPECTS)[number]>('16:9');
  const [audio, setAudio] = useState(true);
  const [outputUrl, setOutputUrl] = useState(HAPPY_WAN_EXAMPLES.text.outputUrl);
  const [posterUrl, setPosterUrl] = useState<string | undefined>(HAPPY_WAN_EXAMPLES.text.posterUrl);
  const [generated, setGenerated] = useState(false);
  const [lang, setLang] = useState<Lang>('python');
  const [copied, setCopied] = useState(false);
  const [apiKey, setApiKey] = useState(storedAPIKey);
  const [loading, setLoading] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [paywall, setPaywall] = useState<Paywall | null>(null);

  const priceUSD = HAPPY_WAN_RATES[resolution] * duration;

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

  const showExample = (next: 'text' | 'image') => {
    const ex = HAPPY_WAN_EXAMPLES[next];
    setMode(next);
    setPrompt(ex.prompt);
    setStartUrl(ex.startImageUrl || '');
    setEndUrl('');
    setDuration(ex.duration);
    setOutputUrl(ex.outputUrl);
    setPosterUrl(ex.posterUrl);
    setGenerated(false);
    setError('');
  };

  const payload = useMemo(() => {
    const body: Record<string, unknown> = {
      model: HAPPY_WAN_MODEL_ID,
      prompt,
      resolution,
      audio,
    };
    if (mode !== 'edit') {
      body.duration = duration;
    }
    if (mode === 'text' || mode === 'image' || mode === 'reference') {
      body.aspect_ratio = aspect;
    }
    if (mode === 'image') {
      body.start_image_url = startUrl.trim() || 'https://example.com/start-frame.jpg';
      if (endUrl.trim()) body.end_image_url = endUrl.trim();
    }
    if (mode === 'reference') {
      body.reference_image_urls = [refImageUrl.trim() || 'https://example.com/reference.jpg'];
    }
    if (mode === 'edit') {
      body.video_url = videoUrl.trim() || 'https://example.com/source.mp4';
    }
    if (mode === 'extend') {
      body.video_url = videoUrl.trim() || 'https://example.com/source.mp4';
      body.operation = 'extend';
    }
    return body;
  }, [mode, prompt, duration, resolution, aspect, audio, startUrl, endUrl, refImageUrl, videoUrl]);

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
    if (!prompt.trim()) { setError('Enter a prompt before generating.'); return; }
    if (mode === 'image' && !startUrl.trim() && !endUrl.trim()) { setError('Add a start or end frame image.'); return; }
    if (mode === 'reference' && !refImageUrl.trim()) { setError('Add a reference image URL.'); return; }
    if ((mode === 'edit' || mode === 'extend') && !videoUrl.trim()) { setError('Add a source video URL.'); return; }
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
      if (!resp.ok) throw new Error(apiError(data, `Video generation failed (${resp.status})`));
      if (data?.status === 'failed') throw new Error(apiError(data, 'Video generation failed'));
      if (data?.id && data?.status !== 'completed') data = await pollVideoJob(key, data.id);
      const result = data?.result || data;
      if (!result?.video_url) throw new Error('The API completed without returning a video URL.');
      setOutputUrl(result.video_url);
      setPosterUrl(undefined);
      setGenerated(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Video generation failed');
    } finally {
      setLoading(false);
    }
  };

  const busy = loading || uploadingSlot !== null;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-0 lg:grid-cols-[minmax(0,1fr)_minmax(360px,440px)]" data-testid="happy-wan-space-panel">
      <div className="relative border-b border-white/20 bg-black lg:border-b-0 lg:border-r">
        <video
          key={outputUrl}
          src={outputUrl}
          poster={posterUrl}
          controls
          playsInline
          preload="metadata"
          className="mx-auto aspect-video w-full bg-black object-contain lg:max-h-[calc(100vh-8.5rem)] lg:min-h-[320px]"
          data-testid="happy-wan-output"
        />
        <div className="absolute left-3 top-3 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-white/70">
          <span className="rounded border border-white/15 bg-black/75 px-2 py-1 backdrop-blur">{generated ? 'Generated output' : 'Real example output · native audio'}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-white/15 px-3 py-2.5">
          <span className="font-mono text-[10px] uppercase tracking-wider text-white/45">Load example</span>
          <button type="button" onClick={() => showExample('text')} disabled={busy}
            className="rounded border border-white/20 px-2.5 py-1 font-mono text-[11px] text-white/65 transition-colors hover:border-white/50 hover:text-white disabled:opacity-50"
            data-testid="happy-wan-example-text">
            Text → Video
          </button>
          <button type="button" onClick={() => showExample('image')} disabled={busy}
            className="rounded border border-white/20 px-2.5 py-1 font-mono text-[11px] text-white/65 transition-colors hover:border-white/50 hover:text-white disabled:opacity-50"
            data-testid="happy-wan-example-image">
            Image → Video
          </button>
        </div>
      </div>

      <div className="p-4">
        <div className="mb-3 grid grid-cols-5 gap-1 rounded border border-white/20 bg-black p-1" role="tablist">
          {MODES.map(({ id, label }) => (
            <button key={id} type="button" role="tab" aria-selected={mode === id} disabled={busy}
              onClick={() => { setMode(id); setError(''); }}
              className={`rounded px-1.5 py-1.5 font-mono text-[11px] transition-colors ${mode === id ? 'bg-white font-bold text-black' : 'text-white/55 hover:text-white'}`}
              data-testid={`happy-wan-mode-${id}`}>
              {label}
            </button>
          ))}
        </div>

        <Field label={mode === 'edit' ? 'Edit instructions' : mode === 'extend' ? 'Continuation prompt' : 'Prompt'}>
          <textarea value={prompt} onChange={e => setPrompt(e.target.value)} rows={5} className={`${inputCls} resize-y text-sm leading-relaxed`} data-testid="happy-wan-prompt" />
        </Field>

        {mode === 'image' && (
          <div className="mt-3 space-y-2">
            <Field label="Start frame">
              <div className="flex gap-1.5">
                <input value={startUrl} disabled={busy} onChange={e => setStartUrl(e.target.value)} placeholder="https://example.com/start.jpg" className={inputCls} />
                <label className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded border border-white/15 px-2.5 text-white/60 hover:border-white/50 hover:text-white">
                  {uploadingSlot === 'start' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                  <input type="file" accept="image/*" disabled={busy} className="sr-only" onChange={e => { void uploadMedia('start', e.target.files?.[0], true, setStartUrl); e.target.value = ''; }} />
                </label>
                {startUrl && <button type="button" onClick={() => setStartUrl('')} className="rounded border border-white/15 px-2 text-white/50 hover:text-white"><X className="h-3.5 w-3.5" /></button>}
              </div>
            </Field>
            <Field label="End frame (optional)">
              <div className="flex gap-1.5">
                <input value={endUrl} disabled={busy} onChange={e => setEndUrl(e.target.value)} placeholder="https://example.com/end.jpg" className={inputCls} />
                <label className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded border border-white/15 px-2.5 text-white/60 hover:border-white/50 hover:text-white">
                  {uploadingSlot === 'end' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                  <input type="file" accept="image/*" disabled={busy} className="sr-only" onChange={e => { void uploadMedia('end', e.target.files?.[0], true, setEndUrl); e.target.value = ''; }} />
                </label>
              </div>
            </Field>
          </div>
        )}

        {mode === 'reference' && (
          <div className="mt-3">
            <Field label="Reference image">
              <div className="flex gap-1.5">
                <input value={refImageUrl} disabled={busy} onChange={e => setRefImageUrl(e.target.value)} placeholder="https://example.com/character.jpg" className={inputCls} />
                <label className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded border border-white/15 px-2.5 text-white/60 hover:border-white/50 hover:text-white">
                  {uploadingSlot === 'ref' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                  <input type="file" accept="image/*" disabled={busy} className="sr-only" onChange={e => { void uploadMedia('ref', e.target.files?.[0], true, setRefImageUrl); e.target.value = ''; }} />
                </label>
              </div>
            </Field>
          </div>
        )}

        {(mode === 'edit' || mode === 'extend') && (
          <div className="mt-3">
            <Field label="Source video (MP4)">
              <div className="flex gap-1.5">
                <input value={videoUrl} disabled={busy} onChange={e => setVideoUrl(e.target.value)} placeholder="https://example.com/clip.mp4" className={inputCls} />
                <label className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded border border-white/15 px-2.5 text-white/60 hover:border-white/50 hover:text-white">
                  {uploadingSlot === 'video' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                  <input type="file" accept="video/*" disabled={busy} className="sr-only" onChange={e => { void uploadMedia('video', e.target.files?.[0], false, setVideoUrl); e.target.value = ''; }} />
                </label>
              </div>
            </Field>
          </div>
        )}

        {mode !== 'edit' && (
          <div className="mt-3">
            <Field label={`Duration · ${duration} seconds (up to ${HAPPY_WAN_MAX_SECONDS}s single-pass)`}>
              <input type="range" min={HAPPY_WAN_MIN_SECONDS} max={HAPPY_WAN_MAX_SECONDS} step={1} value={duration} disabled={busy} onChange={e => setDuration(Number(e.target.value))} className="w-full accent-white" data-testid="happy-wan-duration" />
            </Field>
          </div>
        )}

        <div className="my-3 grid grid-cols-3 gap-2.5">
          <Field label="Resolution">
            <select value={resolution} onChange={e => setResolution(e.target.value as keyof typeof HAPPY_WAN_RATES)} className={selectCls} data-testid="happy-wan-resolution">
              {(Object.keys(HAPPY_WAN_RATES) as (keyof typeof HAPPY_WAN_RATES)[]).map(v => <option key={v} value={v} className="bg-black">{v}</option>)}
            </select>
          </Field>
          <Field label="Aspect">
            <select value={aspect} onChange={e => setAspect(e.target.value as (typeof HAPPY_WAN_ASPECTS)[number])} disabled={mode === 'edit' || mode === 'extend'} className={selectCls}>
              {HAPPY_WAN_ASPECTS.map(v => <option key={v} value={v} className="bg-black">{v}</option>)}
            </select>
          </Field>
          <Field label="Native audio">
            <button type="button" onClick={() => setAudio(v => !v)}
              className={`w-full rounded border px-3 py-2 font-mono text-xs transition-colors ${audio ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200' : 'border-white/20 bg-black text-white/50'}`}>
              {audio ? 'on' : 'off'}
            </button>
          </Field>
        </div>

        <p className="mt-2 font-mono text-xs text-white/60" data-testid="happy-wan-price">
          {mode === 'edit'
            ? `$${HAPPY_WAN_RATES[resolution].toFixed(3)}/s at ${resolution} (billed by output length)`
            : `$${priceUSD.toFixed(2)} for this clip · ${duration} s × $${HAPPY_WAN_RATES[resolution].toFixed(3)}/s at ${resolution}`}
        </p>

        <button type="button" onClick={generate} disabled={busy}
          className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded border border-white bg-white px-4 py-2.5 font-mono text-sm font-bold text-black transition-colors hover:bg-white/90 disabled:opacity-60"
          data-testid="happy-wan-generate">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
          {loading ? 'Generating video…' : 'Generate with HappyWan'}
        </button>

        {paywall && <SubscribePrompt paywall={paywall} modelName={modelName} priceLabel={priceLabel} onDismiss={() => setPaywall(null)} />}
        {error && <p className="mt-3 rounded border border-red-400/20 bg-red-400/10 px-3 py-2 text-xs font-mono text-red-200" role="alert">{error}</p>}
      </div>

      <div className="border-t border-white/20 p-4 lg:col-span-2">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-white/65">HappyWan API example</h3>
            <p className="mt-1 text-xs text-white/50">One model ID for text, image, multimodal references, edit, and extend up to 45 seconds with native audio.</p>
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
