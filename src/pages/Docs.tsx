import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Copy, Check, KeyRound, Play, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getAPIBaseURL, getStoredAPIKey } from '../lib/session';
import { CodeBlock } from '../components/CodeBlock';
import { Seo } from '../components/Seo';
import { providers, FALLBACK_LOGO } from '../data/providers';

const ENDPOINTS = [
  { method: 'POST', path: '/v1/chat/completions', scope: 'chat.completions', description: 'OpenAI-compatible chat completions (streaming + tools).' },
  { method: 'POST', path: '/v1/messages', scope: 'chat.completions', description: 'Anthropic-compatible Messages API for Claude SDKs and agent SDKs.' },
  { method: 'GET', path: '/v1/models', scope: 'models:read', description: 'List all available models and capabilities.' },
  { method: 'POST', path: '/v1/images/generations', scope: 'images', description: 'Generate images (Gemini Nano Banana, GPT Image 2, Flux, RA1, Klein, and more). See /docs/image-generation.' },
  { method: 'POST', path: '/v1/images/edits', scope: 'images', description: 'Edit images and image-to-image workflows (GPT Image 2, Grok Imagine Image).' },
  { method: 'POST', path: '/v1/3d/generations', scope: '3d', description: 'Generate textured GLB models from image URLs with Pixal3D.' },
  { method: 'POST', path: '/v1/3d/text-generations', scope: '3d', description: 'Generate a GLB straight from a text prompt (auto image then Pixal3D).' },
  { method: 'POST', path: '/v1/3d/rigging', scope: '3d', description: 'Auto-rig a humanoid GLB into a rigged character (GLB + FBX) with Meshy.' },
  { method: 'POST', path: '/v1/3d/generations', scope: '3d', description: 'Also retextures a mesh: pass model trellis-2-retexture with mesh_url + image_url.' },
  { method: 'POST', path: '/v1/videos/generations', scope: 'video', description: 'Generate videos (Wan 3.0, FLUX 3 Max, MiniMax H3, Sora 2, Grok Imagine, Hailuo, LTX).' },
  { method: 'POST', path: '/v1/videos/edits', scope: 'video', description: 'Edit an existing video with Grok Imagine Video.' },
  { method: 'POST', path: '/v1/videos/extensions', scope: 'video', description: 'Extend an existing video from its last frame with Grok Imagine Video.' },
  { method: 'POST', path: '/v1/audio/transcriptions', scope: 'audio', description: 'Transcribe speech to text (Whisper, GPT-4o Transcribe).' },
  { method: 'POST', path: '/v1/audio/speech', scope: 'audio', description: 'Text-to-speech (xAI TTS, MiniMax Speech 2.8 HD).' },
  { method: 'POST', path: '/v1/stt', scope: 'audio', description: 'xAI Speech to Text shortcut; defaults to xai-stt.' },
  { method: 'POST', path: '/v1/tts', scope: 'audio', description: 'xAI Text to Speech shortcut; defaults to xai-tts.' },
  { method: 'POST', path: '/v1/systemone', scope: 'embeddings', description: 'Typed decisions (yes/no, choice, score) with probabilities; TypeSafe SDK compatible. Models decision-model-preview and openpaths-decision (first-party gobed, $0.002/M).' },
  { method: 'POST', path: '/v1/embeddings', scope: 'embeddings', description: 'Generate vector embeddings (OpenPaths, Google Gemini, Mistral, Nemotron).' },
  { method: 'GET', path: '/v1/artifacts/{id}', description: 'Retrieve an artifact and all its files (free).' },
  { method: 'GET', path: '/v1/artifacts/search', scope: 'artifacts', description: 'Search public artifacts by title, description, or tag ($1 per 1,000 searches).' },
  { method: 'POST', path: '/v1/artifacts', scope: 'artifacts', description: 'Create an artifact (multi-file web app) from the API.' },
  { method: 'GET', path: '/v1/keys/scopes', description: 'Public scope catalog for API keys.' },
  { method: 'GET', path: '/v1/keys/me', description: 'Scopes, expiry and is_management for the calling key.' },
  { method: 'GET', path: '/v1/keys', scope: 'keys:manage', description: 'List API keys (no secrets). Management key or dashboard session only.' },
  { method: 'POST', path: '/v1/keys', scope: 'keys:manage', description: 'Create a key with {name, scopes[], expires_in_days?}; the secret is returned once.' },
  { method: 'POST', path: '/v1/keys/{id}/rotate', scope: 'keys:manage', description: 'Rotate a key with {grace_seconds?} (0-86400, default 0); the old key is revoked after the grace period.' },
  { method: 'DELETE', path: '/v1/keys/{id}', scope: 'keys:manage', description: 'Revoke a key immediately.' },
];

type Tab = 'chat' | 'fusion' | 'images' | '3d' | 'text-to-3d' | 'videos' | 'transcription';

const TAB_LABELS: Record<Tab, string> = {
  chat: 'Chat',
  fusion: 'Fusion',
  images: 'Images',
  '3d': '3D',
  'text-to-3d': 'Text to 3D',
  videos: 'Videos',
  transcription: 'Transcription',
};

export function Docs() {
  const [apiKey, setApiKey] = useState(() => getStoredAPIKey());
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState<Tab>('chat');
  const apiBase = getAPIBaseURL();
  const exampleKey = apiKey || 'sk-op-...';
  const [lang, setLang] = useState<'Python' | 'JavaScript' | 'Go' | 'cURL'>('Python');
  const [qsCopied, setQsCopied] = useState(false);
  const quickstart = `curl ${apiBase}/chat/completions \\
  -H "Authorization: Bearer ${apiKey || '$OPENPATHS_API_KEY'}" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"openpaths/free","messages":[{"role":"user","content":"Say hello in five words"}]}'`;
  const copyQuickstart = async () => {
    await navigator.clipboard.writeText(quickstart);
    setQsCopied(true);
    window.setTimeout(() => setQsCopied(false), 1500);
  };

  useEffect(() => {
    const sync = () => setApiKey(getStoredAPIKey());
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  const samples = useMemo(() => buildSamples(apiBase, exampleKey), [apiBase, exampleKey]);
  const active = samples[tab];

  const copyExample = async () => {
    await navigator.clipboard.writeText(active.curl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <>
      <Seo
        title="OpenPaths API Docs | OpenAI-Compatible AI Gateway"
        description="OpenPaths API docs for chat completions, images, videos, speech, transcription, embeddings, provider routing, and OpenAI-compatible SDK setup."
        path="/docs"
      />

      <section className="max-w-6xl mx-auto px-6 py-16">
      <div className="mb-12">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-white/20 bg-white/[0.07] text-xs font-mono text-white/60 mb-6">
          <BookOpen className="w-3.5 h-3.5" />
          API Docs
        </div>
        <h1 className="text-4xl md:text-5xl font-bold tracking-tight mb-4">OpenAI And Anthropic SDK Compatible Docs</h1>
        <p className="text-white/60 max-w-3xl font-light leading-relaxed mb-6">
          Use the same base URL pattern for chat, images, video, music, speech, and models from either SDK. If you are signed in on this device,
          your API key is injected into the examples automatically. For framework-specific setup, see the <Link to="/integrations" className="text-white underline underline-offset-4">integrations guide</Link>. Generating images? Read the <Link to="/docs/image-generation" className="text-white underline underline-offset-4">image generation API docs</Link> for Gemini Nano Banana, GPT Image, and Flux.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            to="/playground"
            className="inline-flex items-center gap-2 bg-white text-black px-4 py-2.5 rounded-lg text-sm font-mono font-bold hover:bg-white/90 transition-colors"
            data-testid="docs-open-playground"
          >
            <Play className="w-4 h-4" /> Try it in the Playground
          </Link>
          {!apiKey && (
            <Link
              to="/account?signup=1"
              className="inline-flex items-center gap-2 border border-white/15 px-4 py-2.5 rounded-lg text-sm font-mono text-white/80 hover:text-white hover:border-white/50 transition-colors"
              data-testid="docs-get-key"
            >
              <KeyRound className="w-4 h-4" /> Sign up for a free API key
            </Link>
          )}
          <Link
            to="/models"
            className="inline-flex items-center gap-2 text-sm font-mono text-white/60 hover:text-white transition-colors"
          >
            Browse all models <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>

      <div className="border border-white/20 bg-white/[0.05] rounded-2xl p-5 sm:p-6 mb-8" data-testid="docs-quickstart">
        <h2 className="text-xl font-bold tracking-tight mb-1">Quickstart: first call in under 2 minutes</h2>
        <p className="text-sm text-white/60 mb-5">No card needed for step 2: <code>openpaths/free</code> costs $0 and works on a new account with no balance.</p>
        <ol className="grid gap-4 md:grid-cols-3 mb-5 text-sm">
          <li className="rounded-xl border border-white/15 bg-black/40 p-4">
            <div className="text-xs font-mono text-white/55 mb-1">1. Get a key</div>
            {apiKey ? (
              <p className="text-white/70">Signed in: your key is already filled into every example on this page.</p>
            ) : (
              <p className="text-white/70"><Link to="/account?signup=1" className="text-white underline underline-offset-4">Create an account</Link> with an email and password. A <code>sk-op-</code> key is generated instantly.</p>
            )}
          </li>
          <li className="rounded-xl border border-white/15 bg-black/40 p-4">
            <div className="text-xs font-mono text-white/55 mb-1">2. Make a free call</div>
            <p className="text-white/70">Run the cURL below, or point any OpenAI SDK at <code>{apiBase}</code>.</p>
          </li>
          <li className="rounded-xl border border-white/15 bg-black/40 p-4">
            <div className="text-xs font-mono text-white/55 mb-1">3. Pick any model</div>
            <p className="text-white/70">Add credits on the <Link to="/account" className="text-white underline underline-offset-4">account page</Link> to use paid models at the <Link to="/pricing" className="text-white underline underline-offset-4">listed per-token prices</Link>. Change only the <code>model</code> field.</p>
          </li>
        </ol>
        <div className="relative min-w-0">
          <button
            onClick={copyQuickstart}
            className="absolute right-2 top-2 z-10 inline-flex items-center gap-1.5 border border-white/20 bg-black/80 px-2.5 py-1.5 rounded-lg text-xs font-mono text-white/70 hover:text-white"
            data-testid="docs-quickstart-copy"
          >
            {qsCopied ? <Check className="w-3.5 h-3.5 text-green-400" /> : <Copy className="w-3.5 h-3.5" />}
            {qsCopied ? 'Copied' : 'Copy'}
          </button>
          <CodeBlock code={quickstart} language="bash" preClassName="rounded-xl border border-white/20 bg-black/60 p-4 pr-20 text-xs leading-6 overflow-x-auto" testId="docs-quickstart-curl" />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] gap-6 mb-12">
        <div className="min-w-0 border border-white/20 bg-white/[0.05] rounded-2xl p-5 sm:p-6" data-testid="docs-code-card">
          <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
            <div>
              <div className="text-xs font-mono text-white/55 mb-1">Base URL</div>
              <code className="text-sm text-white/80" data-testid="docs-base-url">{apiBase}</code>
            </div>
            <button
              onClick={copyExample}
              className="inline-flex items-center gap-2 border border-white/20 px-3 py-2 rounded-lg text-xs font-mono text-white/70 hover:text-white hover:border-white/40 transition-colors"
              data-testid="docs-copy-curl"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-green-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy cURL'}
            </button>
          </div>

          <div className="flex gap-1 mb-4 border-b border-white/20 overflow-x-auto">
            {(['chat', 'fusion', 'images', '3d', 'text-to-3d', 'videos', 'transcription'] as const).map(t => (
              <button
                key={t}
                onClick={() => setTab(t)}
                data-testid={`docs-tab-${t}`}
                className={`shrink-0 whitespace-nowrap px-3 py-2 text-xs font-mono transition-colors border-b-2 -mb-px ${
                  tab === t ? 'text-white border-white' : 'text-white/55 hover:text-white/70 border-transparent'
                }`}
              >
                {TAB_LABELS[t]}
              </button>
            ))}
          </div>

          <div className="mb-2 text-xs font-mono text-white/55">{active.description}</div>

          <div className="flex gap-1 mb-3" role="tablist" aria-label="Language">
            {(['Python', 'JavaScript', 'Go', 'cURL'] as const).map(l => (
              <button
                key={l}
                role="tab"
                aria-selected={lang === l}
                onClick={() => setLang(l)}
                className={`px-2.5 py-1 rounded-md text-xs font-mono transition-colors ${lang === l ? 'bg-white text-black' : 'text-white/60 hover:text-white bg-white/[0.06]'}`}
                data-testid={`docs-lang-${l.toLowerCase()}`}
              >
                {l}
              </button>
            ))}
          </div>
          <div className="min-w-0">
            {[
              { label: 'Python', language: 'python', code: active.python, testId: 'docs-python' },
              { label: 'JavaScript', language: 'javascript', code: active.javascript, testId: 'docs-javascript' },
              { label: 'Go', language: 'go', code: active.go, testId: 'docs-go' },
              { label: 'cURL', language: 'bash', code: active.curl, testId: 'docs-curl' },
            ].map(sample => (
              <div key={sample.label} className={sample.label === lang ? 'min-w-0' : 'hidden'}>
                <CodeBlock
                  code={sample.code}
                  language={sample.language}
                  preClassName="rounded-xl border border-white/20 bg-black/60 p-4 text-xs leading-6 overflow-x-auto"
                  testId={sample.testId}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="min-w-0 border border-white/20 bg-white/[0.05] rounded-2xl p-5 sm:p-6">
          <div className="flex items-start gap-3 mb-4">
            <KeyRound className="w-5 h-5 text-white/50 mt-0.5" />
            <div>
              <h2 className="text-xl font-bold tracking-tight mb-1">Authentication</h2>
              <p className="text-sm text-white/60 font-light">
                Send your API key in the `Authorization` header as `Bearer sk-op-...`.
              </p>
            </div>
          </div>

          {apiKey ? (
            <div className="rounded-xl border border-green-500/20 bg-green-500/5 p-4 mb-5">
              <div className="text-xs font-mono text-green-400 mb-2">Using this device key</div>
              <code className="break-all text-sm text-white/80" data-testid="docs-api-key">{apiKey}</code>
            </div>
          ) : (
            <div className="rounded-xl border border-white/20 bg-black/40 p-4 mb-5 text-sm text-white/60">
              Sign in on the <Link to="/account" className="text-white underline underline-offset-4">account page</Link> to auto-generate an API key on this device.
            </div>
          )}

          <div className="rounded-xl border border-white/20 bg-black/40 p-4 mb-5">
            <div className="text-xs font-mono text-white/55 mb-2">OpenPaths Auto (embedding-routed)</div>
            <div className="space-y-1 text-sm text-white/70 font-mono mb-4" data-testid="docs-auto-models">
              <div><code>openpaths/auto</code> - default chat; legacy <code>auto</code></div>
              <div><code>openpaths/auto-code</code> - agents, refactors, bug fixes</div>
              <div><code>openpaths/auto-fast</code> - low-latency chat (DeepSeek Flash)</div>
              <div><code>openpaths/auto-cheap</code> - Nano / Flash Lite classifiers</div>
              <div><code>openpaths/auto-reasoning</code> - planning, math, auto thinking depth</div>
              <div><code>openpaths/auto-vision</code> - image understanding</div>
              <div><code>openpaths/auto-image</code> - RA2 default, GPT Image 2 / RA1 fallback</div>
            </div>
            <p className="mb-4 text-sm text-white/55">
              Fallback candidates are price-sorted by default. Send <code>routing_strategy=&quot;config&quot;</code> to preserve catalogue order, or use <code>openpaths/auto-fast</code> for latency-biased routing. The stats page records latency, time to first token, throughput, and spend by provider/model.
            </p>
            <p className="mb-4 text-sm text-white/55">
              Guardrails (Account → Guardrails) attach spend caps, model/provider allowlists or blocklists, prompt-injection detection, PII scrub/block, and custom regex to API keys. An account default automatically applies to current and future keys without a key-specific policy; blocklists win over allowlists. Budget block/email actions and model/provider violation email alerts are independently toggleable. Violations return HTTP 403 with <code>type: guardrail_error</code>; budget email alerts fire once per reset window.
            </p>
            <p className="mb-4 text-sm text-white/55">
              Inference.net is available as <code>inference_net</code> with Nemotron 3 Super, Schematron, ClipTagger, GPT-OSS, Llama, DeepSeek, Qwen, Gemma, and Mistral routes. GLM-5.2 stays on Z.ai until Inference.net advertises a compatible GLM model id.
            </p>
            <div className="text-xs font-mono text-white/55 mb-2">Latest aliases</div>
            <div className="space-y-1 text-sm text-white/70 font-mono" data-testid="docs-latest-aliases">
              <div><code>openai-chat-latest</code>{' -> '}<code>gpt-5-chat-latest</code></div>
              <div><code>openai-coding-latest</code>{' -> '}<code>gpt-5-codex</code></div>
              <div><code>openai-image-latest</code>{' -> '}<code>gpt-image-2</code></div>
              <div><code>anthropic-opus-latest</code>{' -> '}<code>claude-opus-latest</code></div>
              <div><code>openai-video</code>{' -> '}<code>sora-2</code></div>
            </div>
          </div>

          <div className="rounded-xl border border-white/20 bg-black/40 p-4 mb-5">
            <div className="text-xs font-mono text-white/55 mb-2">Opt-in app attribution</div>
            <p className="text-sm text-white/60 mb-3">
              Send `HTTP-Referer` with your app URL and `X-OpenRouter-Title` or `X-Title` with your app name. OpenPaths records app-level model and token stats only when those headers are present.
            </p>
            <CodeBlock
              language="bash"
              code={`-H "HTTP-Referer: https://your-app.example"\n-H "X-OpenRouter-Title: Your App"\n-H "X-OpenRouter-Categories: cli-agent,programming-app"`}
              preClassName="rounded-lg border border-white/20 bg-black/60 p-3 text-xs leading-5"
            />
          </div>

          <div className="rounded-xl border border-white/20 bg-black/40 p-4 mb-5">
            <div className="text-xs font-mono text-white/55 mb-2">Routing transparency</div>
            <p className="text-sm text-white/60 mb-3">
              Every chat response (streaming and non-streaming, OpenAI and Anthropic formats) carries an `X-OpenPaths-Route` header stating the route that actually answered: resolved model, provider lane, ordering strategy (`price` default | `config` | `fastest`), and whether your own provider key served it. When an auto alias resolves to a backend model, `requested=` shows the alias you sent.
            </p>
            <CodeBlock
              language="bash"
              code={`X-OpenPaths-Route: model=deepseek-v4; provider=nvidia; strategy=price; byok=false; requested=openpaths/auto-code\nX-OpenPaths-Cache: miss\nX-OpenPaths-Reasoning-Effort: medium   # present only when effort was adapted`}
              preClassName="rounded-lg border border-white/20 bg-black/60 p-3 text-xs leading-5"
            />
          </div>

          <div className="rounded-xl border border-white/20 bg-black/40 p-4 mb-5">
            <div className="text-xs font-mono text-white/55 mb-2">Bring your own key (BYOK)</div>
            <p className="text-sm text-white/60 mb-3">
              Save a provider API key under Account → API Keys → Provider keys, and requests routed through it bypass your OpenPaths balance entirely - cost is recorded as $0 and you pay the provider directly. Fallbacks still apply when your key fails. Supported: OpenAI, Anthropic, Google AI, Mistral, Groq, xAI, DeepSeek, Together, OpenRouter, Inference.net, MiniMax, Netwrck, Z.AI (incl. GLM Coding Plan), Sakana, Tinker, fal.ai, Black Forest Labs. Keys are returned only as masked previews.
            </p>
            <p className="text-sm text-white/55">
              Full details: <Link to="/byok" className="text-sky-300 hover:underline">openpaths.io/byok</Link>.
            </p>
          </div>

          <div className="rounded-xl border border-white/20 bg-black/40 p-4 mb-5">
            <div className="text-xs font-mono text-white/55 mb-2">Scoped API keys</div>
            <p className="text-sm text-white/60 mb-3">
              Send a key as `Authorization: Bearer &lt;key&gt;` or `X-API-Key: &lt;key&gt;`. Each key carries scopes (listed per endpoint below); a call outside them returns 403 with `error.code=insufficient_scope`, `error.required_scope` and `WWW-Authenticate: Bearer error="insufficient_scope", scope="&lt;scope&gt;"`. A key holding `keys:manage` is a management key: only it, or your dashboard session, can list, create, rotate or revoke keys. It receives no usage scopes unless you add them. Keys created before scopes existed keep every usage scope but cannot manage keys.
            </p>
            <CodeBlock
              language="bash"
              code={`curl ${apiBase}/keys -H "Authorization: Bearer $MANAGEMENT_KEY" -H "Content-Type: application/json" \\\n  -d '{"name":"ci","scopes":["chat.completions","models:read"],"expires_in_days":90}'\ncurl -X POST ${apiBase}/keys/KEY_ID/rotate -H "Authorization: Bearer $MANAGEMENT_KEY" -d '{"grace_seconds":3600}'`}
              preClassName="rounded-lg border border-white/20 bg-black/60 p-3 text-xs leading-5"
            />
          </div>

          <div className="space-y-3">
            {ENDPOINTS.map(endpoint => (
              <div key={endpoint.path} className="rounded-xl border border-white/20 p-4">
                <div className="flex items-center gap-3 mb-1">
                  <span className="font-mono text-[11px] px-2 py-1 rounded bg-white/10 text-white/80">{endpoint.method}</span>
                  <code className="text-sm text-white/90">{endpoint.path}</code>
                </div>
                <p className="text-sm text-white/50">{endpoint.description}</p>
                {endpoint.scope && <p className="text-xs font-mono text-white/40 mt-1">scope: {endpoint.scope}</p>}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="border border-white/20 bg-white/[0.05] rounded-2xl p-6">
        <h2 className="text-xl font-bold tracking-tight mb-2">Provider guides</h2>
        <p className="text-sm text-white/60 font-light mb-5">
          Each provider has its own endpoints, default models, and copy-paste examples. Open a guide to see Python and cURL snippets,
          then jump straight into the Playground to test any model.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {providers.map(p => (
            <Link
              key={p.slug}
              to={`/${p.slug}/docs`}
              className="group rounded-xl border border-white/20 bg-white/[0.03] p-4 hover:border-white/50 hover:bg-white/[0.07] transition-colors flex items-start gap-3"
              data-testid={`docs-provider-${p.slug}`}
            >
              <img
                src={p.logo || FALLBACK_LOGO}
                alt=""
                className="w-9 h-9 rounded-lg border border-white/20 bg-white/[0.07] p-1.5 object-contain shrink-0"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-bold tracking-tight truncate">{p.name}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-white/45 group-hover:text-white/70 transition-colors shrink-0" />
                </div>
                <div className="text-[11px] font-mono text-white/55 mb-1">/{p.slug}/docs</div>
                <p className="text-xs text-white/50 leading-relaxed line-clamp-2">{p.description}</p>
              </div>
            </Link>
          ))}
        </div>
      </div>
      </section>
    </>
  );
}

function buildSamples(apiBase: string, exampleKey: string) {
  const python = {
    chat: `from openai import OpenAI

client = OpenAI(
    base_url="${apiBase}",
    api_key="${exampleKey}",
)

response = client.chat.completions.create(
    model="openai-chat-latest",
    messages=[{"role": "user", "content": "Write a tiny SSE server in Go."}],
    reasoning_effort="auto",  # none | low | medium | high | auto
)

print(response.choices[0].message.content)`,
    fusion: `from openai import OpenAI

client = OpenAI(base_url="${apiBase}", api_key="${exampleKey}")

response = client.chat.completions.create(
    model="claude-opus-latest",
    messages=[{"role": "user", "content": "Compare carbon tax arguments. Where do experts disagree?"}],
    extra_body={
        "fusion": {
            "type": "openpaths",
            "analysis_models": ["claude-opus-latest", "gpt-5.5", "gemini-latest"],
            "model": "claude-opus-latest",
            "prompt": "Synthesize the panel into one best answer. Preserve disagreements and cite uncertainty.",
        }
    },
)

print(response.choices[0].message.content)`,
    images: `from openai import OpenAI
import base64, pathlib

client = OpenAI(base_url="${apiBase}", api_key="${exampleKey}")

result = client.images.generate(
    model="gpt-image-2",
    prompt="A beige coffee mug on a wooden table, natural light, editorial photo",
    size="1024x1024",
    quality="high",
    n=1,
)

image_b64 = result.data[0].b64_json
pathlib.Path("mug.png").write_bytes(base64.b64decode(image_b64))
print("wrote mug.png")`,
    videos: `from openai import OpenAI

client = OpenAI(base_url="${apiBase}", api_key="${exampleKey}")

result = client.post(
    "/videos/generations",
    body={
        "model": "sora-2",
        "prompt": "A cinematic fly-through of a neon-lit cyberpunk street at night.",
        "resolution": "1280x720",
        "num_frames": 48,
        "frames_per_second": 24,
        "async": True,
    },
    cast_to=dict,
)

while result["status"] not in ("completed", "failed"):
    result = client.get(f"/videos/generations/{result['id']}", cast_to=dict)

print(result["result"]["video_url"])`,
    '3d': `from openai import OpenAI

client = OpenAI(base_url="${apiBase}", api_key="${exampleKey}")

result = client.post(
    "/3d/generations",
    body={
        "model": "pixal3d-image-to-3d",
        "image_url": "https://openpathsstatic.openpaths.io/static/uploads/image-to-3d/sword-reference.jpg",
        "resolution": 1024,
        "texture_size": 1024,
        "remesh": True,
    },
    cast_to=dict,
)

print(result["model_glb"]["url"])`,
    'text-to-3d': `from openai import OpenAI

client = OpenAI(base_url="${apiBase}", api_key="${exampleKey}")

result = client.post(
    "/3d/text-generations",
    body={
        "prompt": "A single ornate medieval longsword on a white background, 3D game asset",
        "image_model": "openpaths/auto-image",
        "texture_size": 1024,
        "remesh": True,
    },
    cast_to=dict,
)

print(result["model_glb"]["url"])  # billed image price + Pixal3D price`,
    transcription: `from openai import OpenAI

client = OpenAI(base_url="${apiBase}", api_key="${exampleKey}")

with open("meeting.mp3", "rb") as f:
    transcript = client.audio.transcriptions.create(
        model="gpt-4o-transcribe",
        file=f,
    )

print(transcript.text)`,
  };

  const curl = {
    chat: `curl ${apiBase}/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${exampleKey}" \\
  -d '{
    "model": "openai-chat-latest",
    "reasoning_effort": "auto",
    "messages": [
      {"role": "user", "content": "Write a tiny SSE server in Go."}
    ]
  }'`,
    fusion: `curl ${apiBase}/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${exampleKey}" \\
  -d '{
    "model": "claude-opus-latest",
    "messages": [
      {"role": "user", "content": "Compare carbon tax arguments. Where do experts disagree?"}
    ],
    "fusion": {
      "type": "openpaths",
      "analysis_models": ["claude-opus-latest", "gpt-5.5", "gemini-latest"],
      "model": "claude-opus-latest",
      "prompt": "Synthesize the panel into one best answer. Preserve disagreements and cite uncertainty."
    }
  }'`,
    images: `curl ${apiBase}/images/generations \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${exampleKey}" \\
  -d '{
    "model": "gpt-image-2",
    "prompt": "A beige coffee mug on a wooden table",
    "size": "1024x1024",
    "quality": "high",
    "n": 1
  }'`,
    videos: `curl ${apiBase}/videos/generations \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${exampleKey}" \\
  -d '{
    "model": "sora-2",
    "prompt": "A cinematic fly-through of a neon-lit cyberpunk street at night.",
    "resolution": "1280x720",
    "num_frames": 48,
    "frames_per_second": 24
  }'`,
    '3d': `curl ${apiBase}/3d/generations \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${exampleKey}" \\
  -d '{
    "model": "pixal3d-image-to-3d",
    "image_url": "https://openpathsstatic.openpaths.io/static/uploads/image-to-3d/sword-reference.jpg",
    "resolution": 1024,
    "texture_size": 1024,
    "remesh": true
  }'`,
    'text-to-3d': `curl ${apiBase}/3d/text-generations \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${exampleKey}" \\
  -d '{
    "prompt": "A single ornate medieval longsword on a white background, 3D game asset",
    "image_model": "openpaths/auto-image",
    "texture_size": 1024,
    "remesh": true
  }'`,
    transcription: `curl ${apiBase}/audio/transcriptions \\
  -H "Authorization: Bearer ${exampleKey}" \\
  -F model=gpt-4o-transcribe \\
  -F file=@meeting.mp3`,
  };

  const javascript = {
    chat: `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${apiBase}",
  apiKey: "${exampleKey}",
});

const response = await client.chat.completions.create({
  model: "openai-chat-latest",
  messages: [{ role: "user", content: "Write a tiny SSE server in Go." }],
  reasoning_effort: "auto", // none | low | medium | high | auto
});

console.log(response.choices[0].message.content);`,
    fusion: `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${apiBase}",
  apiKey: "${exampleKey}",
});

const response = await client.chat.completions.create({
  model: "claude-opus-latest",
  messages: [{ role: "user", content: "Compare carbon tax arguments. Where do experts disagree?" }],
  fusion: {
    type: "openpaths",
    analysis_models: ["claude-opus-latest", "gpt-5.5", "gemini-latest"],
    model: "claude-opus-latest",
    prompt: "Synthesize the panel into one best answer. Preserve disagreements and cite uncertainty.",
  },
});

console.log(response.choices[0].message.content);`,
    images: `import OpenAI from "openai";
import { writeFile } from "node:fs/promises";

const client = new OpenAI({ baseURL: "${apiBase}", apiKey: "${exampleKey}" });

const result = await client.images.generate({
  model: "gpt-image-2",
  prompt: "A beige coffee mug on a wooden table, natural light, editorial photo",
  size: "1024x1024",
  quality: "high",
  n: 1,
});

await writeFile("mug.png", Buffer.from(result.data[0].b64_json, "base64"));
console.log("wrote mug.png");`,
    videos: `const response = await fetch("${apiBase}/videos/generations", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: "Bearer ${exampleKey}",
  },
  body: JSON.stringify({
    model: "sora-2",
    prompt: "A cinematic fly-through of a neon-lit cyberpunk street at night.",
    resolution: "1280x720",
    num_frames: 48,
    frames_per_second: 24,
    async: true,
  }),
});

let result = await response.json();

while (result.status && result.status !== "completed" && result.status !== "failed") {
  await new Promise((resolve) => setTimeout(resolve, 2000));
  const poll = await fetch("${apiBase}/videos/generations/" + result.id, {
    headers: { Authorization: "Bearer ${exampleKey}" },
  });
  result = await poll.json();
}

console.log((result.result ?? result).video_url);`,
    '3d': `const response = await fetch("${apiBase}/3d/generations", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: "Bearer ${exampleKey}",
  },
  body: JSON.stringify({
    model: "pixal3d-image-to-3d",
    image_url: "https://openpathsstatic.openpaths.io/static/uploads/image-to-3d/sword-reference.jpg",
    resolution: 1024,
    texture_size: 1024,
    remesh: true,
  }),
});

const result = await response.json();
console.log(result.model_glb.url);`,
    'text-to-3d': `const response = await fetch("${apiBase}/3d/text-generations", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: "Bearer ${exampleKey}",
  },
  body: JSON.stringify({
    prompt: "A single ornate medieval longsword on a white background, 3D game asset",
    image_model: "openpaths/auto-image",
    texture_size: 1024,
    remesh: true,
  }),
});

const result = await response.json();
console.log(result.model_glb.url); // billed image price + Pixal3D price`,
    transcription: `import OpenAI from "openai";
import fs from "node:fs";

const client = new OpenAI({ baseURL: "${apiBase}", apiKey: "${exampleKey}" });

const transcript = await client.audio.transcriptions.create({
  model: "gpt-4o-transcribe",
  file: fs.createReadStream("meeting.mp3"),
});

console.log(transcript.text);`,
  };

  const go = {
    chat: `package main

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
)

func main() {
	body := []byte(\`{
  "model": "openai-chat-latest",
  "reasoning_effort": "auto",
  "messages": [{"role": "user", "content": "Write a tiny SSE server in Go."}]
}\`)

	req, _ := http.NewRequest("POST", "${apiBase}/chat/completions", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer ${exampleKey}")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		panic(err)
	}
	defer resp.Body.Close()

	out, _ := io.ReadAll(resp.Body)
	fmt.Println(string(out))
}`,
    fusion: `package main

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
)

func main() {
	body := []byte(\`{
  "model": "claude-opus-latest",
  "messages": [{"role": "user", "content": "Compare carbon tax arguments. Where do experts disagree?"}],
  "fusion": {
    "type": "openpaths",
    "analysis_models": ["claude-opus-latest", "gpt-5.5", "gemini-latest"],
    "model": "claude-opus-latest",
    "prompt": "Synthesize the panel into one best answer. Preserve disagreements and cite uncertainty."
  }
}\`)

	req, _ := http.NewRequest("POST", "${apiBase}/chat/completions", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer ${exampleKey}")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		panic(err)
	}
	defer resp.Body.Close()

	out, _ := io.ReadAll(resp.Body)
	fmt.Println(string(out))
}`,
    images: `package main

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
)

func main() {
	body := []byte(\`{
  "model": "gpt-image-2",
  "prompt": "A beige coffee mug on a wooden table",
  "size": "1024x1024",
  "quality": "high",
  "n": 1
}\`)

	req, _ := http.NewRequest("POST", "${apiBase}/images/generations", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer ${exampleKey}")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		panic(err)
	}
	defer resp.Body.Close()

	out, _ := io.ReadAll(resp.Body)
	fmt.Println(string(out))
}`,
    videos: `package main

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
)

func main() {
	body := []byte(\`{
  "model": "sora-2",
  "prompt": "A cinematic fly-through of a neon-lit cyberpunk street at night.",
  "resolution": "1280x720",
  "num_frames": 48,
  "frames_per_second": 24
}\`)

	req, _ := http.NewRequest("POST", "${apiBase}/videos/generations", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer ${exampleKey}")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		panic(err)
	}
	defer resp.Body.Close()

	out, _ := io.ReadAll(resp.Body)
	fmt.Println(string(out))
}`,
    '3d': `package main

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
)

func main() {
	body := []byte(\`{
  "model": "pixal3d-image-to-3d",
  "image_url": "https://openpathsstatic.openpaths.io/static/uploads/image-to-3d/sword-reference.jpg",
  "resolution": 1024,
  "texture_size": 1024,
  "remesh": true
}\`)

	req, _ := http.NewRequest("POST", "${apiBase}/3d/generations", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer ${exampleKey}")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		panic(err)
	}
	defer resp.Body.Close()

	out, _ := io.ReadAll(resp.Body)
	fmt.Println(string(out))
}`,
    'text-to-3d': `package main

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
)

func main() {
	body := []byte(\`{
  "prompt": "A single ornate medieval longsword on a white background, 3D game asset",
  "image_model": "openpaths/auto-image",
  "texture_size": 1024,
  "remesh": true
}\`)

	req, _ := http.NewRequest("POST", "${apiBase}/3d/text-generations", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer ${exampleKey}")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		panic(err)
	}
	defer resp.Body.Close()

	out, _ := io.ReadAll(resp.Body)
	fmt.Println(string(out))
}`,
    transcription: `package main

import (
	"bytes"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"os"
)

func main() {
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	writer.WriteField("model", "gpt-4o-transcribe")
	file, _ := os.Open("meeting.mp3")
	defer file.Close()
	part, _ := writer.CreateFormFile("file", "meeting.mp3")
	io.Copy(part, file)
	writer.Close()

	req, _ := http.NewRequest("POST", "${apiBase}/audio/transcriptions", &body)
	req.Header.Set("Content-Type", writer.FormDataContentType())
	req.Header.Set("Authorization", "Bearer ${exampleKey}")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		panic(err)
	}
	defer resp.Body.Close()

	out, _ := io.ReadAll(resp.Body)
	fmt.Println(string(out))
}`,
  };

  return {
    chat: {
      description: 'Send messages, receive streamed tokens. OpenAI SDK drop-in.',
      python: python.chat,
      javascript: javascript.chat,
      go: go.chat,
      curl: curl.chat,
    },
    fusion: {
      description: 'Run multiple OpenPaths models, then judge and synthesize the strongest final answer with a custom fusion prompt.',
      python: python.fusion,
      javascript: javascript.fusion,
      go: go.fusion,
      curl: curl.fusion,
    },
    images: {
      description: 'Generate images with GPT Image 2, Flux, Netwrck RA1, and more.',
      python: python.images,
      javascript: javascript.images,
      go: go.images,
      curl: curl.images,
    },
    '3d': {
      description: 'Generate textured GLB models from a public object image.',
      python: python['3d'],
      javascript: javascript['3d'],
      go: go['3d'],
      curl: curl['3d'],
    },
    'text-to-3d': {
      description: 'Prompt → auto image → textured GLB in one call. Billed image price + Pixal3D price.',
      python: python['text-to-3d'],
      javascript: javascript['text-to-3d'],
      go: go['text-to-3d'],
      curl: curl['text-to-3d'],
    },
    videos: {
      description: 'Generate video clips with Sora 2, Hailuo, Wan, and LTX.',
      python: python.videos,
      javascript: javascript.videos,
      go: go.videos,
      curl: curl.videos,
    },
    transcription: {
      description: 'Upload an audio file and receive a JSON transcript.',
      python: python.transcription,
      javascript: javascript.transcription,
      go: go.transcription,
      curl: curl.transcription,
    },
  } as const;
}
