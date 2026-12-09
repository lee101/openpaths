import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Coins, Database, Image as ImageIcon, Search, Sparkles, Video, Wand2 } from 'lucide-react';
import { Seo } from '../components/Seo';
import { models, type Model } from '../data/models';
import { PRICED_MODELS, PRICING_UPDATED, fmtRate, fmtTokens, type PricedModel } from '../lib/llmPricing';

type VideoPrice = {
  id: string;
  name: string;
  provider: string;
  unitPrice: number;
  unitLabel: '/ video' | '/ second';
  notes: string;
};

const ROUTER_MODEL_IDS = ['openpaths/auto-cheap', 'openpaths/auto-fast', 'openpaths/auto', 'openpaths/auto-code'];

const LATEST_MODEL_IDS = [
  'claude-fable-5-1',
  'claude-opus-5-5',
  'claude-sonnet-5-5',
  'claude-haiku-5-5',
  'or/gpt-6-astra',
  'gpt-6.1-sol',
  'gpt-6.1-terra',
  'gpt-6-luna',
  'gemini-4-carbon',
  'gemini-4-argon',
  'gemini-3.8-flash',
  'grok-4.7',
  'kimi-k3.1-pro',
  'kimi-k3',
  'glm-5.4',
  'glm-5.3',
  'qwen/qwen3.8-max',
  'deepseek-v4-pro',
  'deepseek-v4-flash',
  'or/minimax-m3.1-flash',
  'or/mistral-large-4-0',
];

const EMBEDDING_MODEL_IDS = ['text-embedding', 'gemini-embedding-001', 'gemini-embedding-2-preview'];
const LOCAL_EMBEDDING_MODEL_IDS = ['openpaths-embed'];

const IMAGE_MODEL_IDS = [
  'stable-diffusion-3',
  'flux-schnell',
  'zimage',
  'glm-image',
  'flux-pro',
  'ra1',
  'smart-resize',
];

const VIDEO_MODELS: VideoPrice[] = [
  {
    id: 'minimax-h3',
    name: 'MiniMax H3',
    provider: 'MiniMax via Fal',
    unitPrice: 0.13,
    unitLabel: '/ second',
    notes: '2K video with native stereo audio; text, first/last-frame, and multimodal reference modes. First five reference images included; additional images are $0.08 each.',
  },
  {
    id: 'minimax-h3-max',
    name: 'MiniMax H3 Max',
    provider: 'Fal',
    unitPrice: 0.08,
    unitLabel: '/ second',
    notes: 'Fal post-trained text-to-video and image-to-video with native audio; $0.05/s at 480p and $0.08/s at 768p.',
  },
  {
    id: 'minimax-h3-max-image-to-video',
    name: 'MiniMax H3 Max Image to Video',
    provider: 'Fal',
    unitPrice: 0.08,
    unitLabel: '/ second',
    notes: 'Dedicated image-to-video endpoint with optional first/last frames; $0.05/s at 480p and $0.08/s at 768p.',
  },
  {
    id: 'flux-3-max-video',
    name: 'FLUX 3 Max Video',
    provider: 'Fal',
    unitPrice: 0.17,
    unitLabel: '/ second',
    notes: 'Text, image (optional end frame) and keyframes to video with native audio, 5-20 seconds; $0.17/s at 720p and $0.29/s at 1080p.',
  },
  {
    id: 'auto-video',
    name: 'Auto Video',
    provider: 'OpenPaths',
    unitPrice: 0.10,
    unitLabel: '/ video',
    notes: 'Auto-routed starting point across supported video providers.',
  },
  {
    id: 'ltx-video',
    name: 'LTX Video',
    provider: 'Netwrck',
    unitPrice: 0.05,
    unitLabel: '/ video',
    notes: 'Fast low-cost generation for lightweight clips.',
  },
  {
    id: 'hailuo-2.3',
    name: 'Hailuo 2.3',
    provider: 'MiniMax',
    unitPrice: 0.10,
    unitLabel: '/ video',
    notes: 'Natural motion and strong quality-per-dollar.',
  },
  {
    id: 'wan',
    name: 'Wan Video',
    provider: 'Netwrck',
    unitPrice: 0.30,
    unitLabel: '/ video',
    notes: 'High-quality text-to-video generation.',
  },
  {
    id: 'sora-2',
    name: 'Sora 2',
    provider: 'OpenAI',
    unitPrice: 0.80,
    unitLabel: '/ video',
    notes: 'Premium video generation on OpenAI infrastructure.',
  },
  {
    id: 'ra2v',
    name: 'RA2V',
    provider: 'Netwrck',
    unitPrice: 1.00,
    unitLabel: '/ video',
    notes: 'Scene-aware video generation with first-party economics.',
  },
];

const SEARCH_ROWS = [
  {
    id: 'exa-search-base',
    name: 'Exa Search',
    provider: 'Exa',
    unitPrice: 0.0077,
    unitLabel: '/ request',
    notes: 'Instant, Fast, Auto, or Deep search with 1-10 results. Includes the OpenPaths 10% markup.',
  },
  {
    id: 'exa-search-extra-result',
    name: 'Additional Search Result',
    provider: 'Exa',
    unitPrice: 0.0011,
    unitLabel: '/ result',
    notes: 'Applied to each requested result beyond the first 10.',
  },
  {
    id: 'exa-content-page',
    name: 'Content Extraction',
    provider: 'Exa',
    unitPrice: 0.0011,
    unitLabel: '/ page',
    notes: 'Applied when requesting highlights, full webpage text, or structured content extraction.',
  },
  {
    id: 'openpaths-search',
    name: 'OpenPaths Agent Search',
    provider: 'OpenPaths',
    unitPrice: 0.01,
    unitLabel: '/ query',
    notes: 'Research agent: web search, paper search and page fetch, returns a cited answer.',
  },
  {
    id: 'gemini-search',
    name: 'Gemini Flash Search',
    provider: 'Google',
    unitPrice: 0.004,
    unitLabel: '/ query',
    notes: 'Gemini with Google Search grounding; cited answer plus sources.',
  },
  {
    id: 'openai-search',
    name: 'OpenAI Web Search',
    provider: 'OpenAI',
    unitPrice: 0.01,
    unitLabel: '/ query',
    notes: 'GPT with the web_search tool; cited answer plus sources.',
  },
  {
    id: 'grok-search',
    name: 'Grok Live Search',
    provider: 'xAI',
    unitPrice: 0.01,
    unitLabel: '/ query',
    notes: 'xAI Grok live web and X search with citations.',
  },
  {
    id: 'deepseek-search',
    name: 'DeepSeek Search',
    provider: 'DeepSeek',
    unitPrice: 0.00075,
    unitLabel: '/ search',
    notes: 'Raw search results with optional page content. $0.75 per 1,000 searches.',
  },
  {
    id: 'parallel-search',
    name: 'Parallel Search',
    provider: 'Parallel via OpenRouter',
    unitPrice: 0.0085,
    unitLabel: '/ query',
    notes: 'Basic and advanced modes; turbo and fast are $0.004. Includes the synthesis model and the OpenRouter pass-through fee.',
  },
  {
    id: 'perplexity-search',
    name: 'Perplexity Search',
    provider: 'Perplexity via OpenRouter',
    unitPrice: 0.0085,
    unitLabel: '/ query',
    notes: 'Ranked web results with domain filtering and context size control.',
  },
  {
    id: 'firecrawl-search',
    name: 'Firecrawl Search',
    provider: 'Firecrawl via OpenRouter',
    unitPrice: 0.0725,
    unitLabel: '/ query (5 results)',
    notes: '$0.0055 per search plus $0.01375 per returned result, plus the synthesis model.',
  },
  {
    id: 'openrouter-search',
    name: 'OpenRouter Auto Search',
    provider: 'OpenRouter',
    unitPrice: 0.0107,
    unitLabel: '/ query',
    notes: 'Exa highlights through the OpenRouter web_search tool; deep modes cost $0.0162 to $0.0195.',
  },
  {
    id: 'papers-search',
    name: 'Papers Search',
    provider: 'Papers',
    unitPrice: 0.001,
    unitLabel: '/ search',
    notes: 'Applied AI NZ papers.app.nz research search. Equivalent to $1 per 1,000 searches.',
  },
  {
    id: 'artifact-search',
    name: 'Artifact Search',
    provider: 'OpenPaths',
    unitPrice: 0.001,
    unitLabel: '/ search',
    notes: 'Search public artifacts by title, description, or tag. $1 per 1,000 searches. Retrieving an artifact by ID is free.',
  },
];

const PRICING_PAGE_TITLE = 'OpenPaths Pricing | Near-Zero Markup AI Model Routing';
const PRICING_PAGE_DESCRIPTION =
  'OpenPaths keeps AI pricing as close to zero markup as practical, makes money from first-party AI services, and supports transparent pay-as-you-go pricing across text, embeddings, image, and video models.';

export function Pricing() {
  const routerModels = pickModels(ROUTER_MODEL_IDS);
  const latestModels = useMemo(() => {
    const lookup = new Map(PRICED_MODELS.map((m) => [m.id, m]));
    return LATEST_MODEL_IDS.map((id) => lookup.get(id)).filter((m): m is PricedModel => Boolean(m));
  }, []);
  const embeddingModels = pickModels(EMBEDDING_MODEL_IDS);
  const localEmbeddingModels = pickModels(LOCAL_EMBEDDING_MODEL_IDS);
  const imageModels = pickModels(IMAGE_MODEL_IDS);

  return (
    <>
      <Seo title={PRICING_PAGE_TITLE} description={PRICING_PAGE_DESCRIPTION} path="/pricing" />

      <div className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(255,255,255,0.08),_transparent_30%),radial-gradient(circle_at_20%_30%,_rgba(34,197,94,0.09),_transparent_28%),radial-gradient(circle_at_80%_20%,_rgba(14,165,233,0.08),_transparent_24%)]" />

        <section className="relative mx-auto max-w-7xl px-6 py-20 md:py-28">
          <div className="max-w-4xl">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/[0.07] px-3 py-1.5 font-mono text-xs text-white/70">
              <Coins className="h-3.5 w-3.5" />
              Transparent pay-as-you-go pricing
            </div>
            <h1 className="max-w-4xl text-5xl font-bold tracking-tight md:text-7xl">
              Pricing built to stay as close to <span className="text-white/45">0 markup</span> as possible.
            </h1>
            <p className="mt-6 max-w-3xl text-lg leading-relaxed text-white/65 md:text-xl">
              A routing layer, not a heavy-tax marketplace. Pass-through pricing stays as tight as practical, and we earn on the AI services we run ourselves: Netwrck image and video, our local embedding model, and Text-Generator.io embeddings.
            </p>
            <div className="mt-10 flex flex-col gap-3 sm:flex-row">
              <Link
                to="/account"
                className="inline-flex items-center justify-center gap-2 rounded border border-white bg-white px-6 py-3 font-mono text-sm font-bold text-black transition-colors hover:bg-white/90"
              >
                Start Building <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/models"
                className="inline-flex items-center justify-center gap-2 rounded border border-white/15 bg-black/40 px-6 py-3 font-mono text-sm text-white/80 transition-colors hover:bg-white/10 hover:text-white"
              >
                Browse Full Model Catalog
              </Link>
            </div>
          </div>

          <div className="mt-12 grid gap-4 md:grid-cols-3">
            <ValueCard
              title="No platform subscription"
              body="No seat fee, no monthly minimum, and no forced enterprise contract just to get the API running."
            />
            <ValueCard
              title="Minimal gateway spread"
              body="For third-party models we aim to stay as close as possible to underlying provider economics instead of stacking on large aggregator margins."
            />
            <ValueCard
              title="First-party revenue where it belongs"
              body="We can keep routing margins tight because we also operate some of the AI services in the catalog ourselves, including our local embedding model."
            />
          </div>
        </section>

        <section className="relative border-y border-white/20 bg-white/[0.05]">
          <div className="mx-auto grid max-w-7xl gap-px px-6 py-0 md:grid-cols-2 xl:grid-cols-4">
            <WorkloadCard
              icon={<Sparkles className="h-5 w-5" />}
              title="Text generation"
              body="OpenAI-compatible chat completions, tool use, structured outputs, and long-context models."
              pricing="Priced per 1M input and output tokens"
            />
            <WorkloadCard
              icon={<Database className="h-5 w-5" />}
              title="Embeddings"
              body="Fast local embeddings plus token-priced provider embeddings for search, retrieval, clustering, and reranking pipelines."
              pricing="Per request for the local model, per 1M tokens for provider models"
            />
            <WorkloadCard
              icon={<ImageIcon className="h-5 w-5" />}
              title="Image generation"
              body="Request-priced image models ranging from low-cost open weights to premium first-party generators."
              pricing="Priced per image request"
            />
            <WorkloadCard
              icon={<Video className="h-5 w-5" />}
              title="Video generation"
              body="Text-to-video and scene-aware video models with routing support across OpenPaths and partner providers."
              pricing="Priced per video request"
            />
            <WorkloadCard
              icon={<Search className="h-5 w-5" />}
              title="Web search"
              body="One /v1/search API over Exa, Parallel, Firecrawl, Perplexity, DeepSeek, Gemini, OpenAI, Grok and an OpenPaths research agent."
              pricing="Priced per search request and extracted page"
            />
          </div>
        </section>

        <section className="relative mx-auto max-w-7xl px-6 py-20">
          <div className="max-w-3xl">
            <div className="mb-3 font-mono text-xs uppercase tracking-[0.24em] text-white/45">How OpenPaths makes money</div>
            <h2 className="text-3xl font-bold tracking-tight md:text-4xl">Closer to provider pricing by design.</h2>
            <p className="mt-4 text-base leading-relaxed text-white/65 md:text-lg">
              Most gateways add a markup on every model. We can keep pricing tight because some of the inventory is first-party: on Netwrck, our local embedding model, and Text-Generator.io there is no other gateway taking a cut.
            </p>
          </div>

          <div className="mt-10 grid gap-4 lg:grid-cols-3">
            <DetailCard
              title="Third-party routing"
              body="For models from providers like OpenAI, Anthropic, Google, MiniMax, and others, our goal is transparent usage pricing with as little extra spread as practical."
            />
            <DetailCard
              title="First-party services"
              body="OpenPaths also includes models where we are the operator or have direct first-party economics. That is where a larger share of platform margin is expected to come from."
            />
            <DetailCard
              title="Bring your own key - $0"
              body="Add your Anthropic, OpenAI, Google, DeepSeek, Groq, xAI, or 11 other provider keys and requests served through them bypass your OpenPaths balance entirely. You pay the provider directly; routing, fallbacks, and observability stay. See BYOK details."
            />
          </div>
          <p className="mt-6 text-sm text-white/55">
            Full provider list and setup steps: <Link to="/byok" className="text-sky-300 hover:underline">openpaths.io/byok</Link>. Estimate your monthly spend with the <Link to="/calculator" className="text-sky-300 hover:underline">cost calculator</Link>.
          </p>
        </section>

        <section className="relative mx-auto max-w-7xl px-6 pb-8">
          <div className="mb-8 max-w-3xl">
            <div className="mb-3 font-mono text-xs uppercase tracking-[0.24em] text-white/45">Representative pricing</div>
            <h2 className="text-3xl font-bold tracking-tight md:text-4xl">Examples by workload type</h2>
            <p className="mt-4 text-base leading-relaxed text-white/65 md:text-lg">
              Representative catalog pricing for common models. Exact rates shift as providers update theirs, but the structure holds: text priced per token, embeddings per token or per request, image and video per request.
            </p>
          </div>

          <div className="space-y-10">
            <div>
              <SectionHeading
                icon={<Wand2 className="h-4 w-4" />}
                title="Text Generation and Reasoning"
                body={`Newest flagship and value models, generated from the live catalog (${PRICING_UPDATED}). Prices are per 1M tokens; cached input is billed at the cache-read rate.`}
              />
              <PricedTable models={latestModels} />
              <div className="mt-4" />
              <SectionHeading
                icon={<Sparkles className="h-4 w-4" />}
                title="Auto routers"
                body="Let OpenPaths pick the model per request. You pay the rate of the model that served the call."
              />
              <TokenPricingTable models={routerModels} />
              <AllModelsPricing />
            </div>

            <div>
              <SectionHeading
                icon={<Database className="h-4 w-4" />}
                title="Embeddings"
                body="OpenPaths includes a fast local embedding model plus token-priced Google and Text-Generator.io options."
              />
              <RequestPricingTable
                rows={localEmbeddingModels.map((model) => ({
                  id: model.id,
                  name: model.name,
                  provider: model.provider,
                  unitPrice: model.priceInput,
                  unitLabel: '/ request',
                  notes: model.description,
                }))}
              />
              <div className="mt-4" />
              <TokenPricingTable models={embeddingModels} />
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <DetailCard
                  title="OpenPaths Embed modes"
                  body="Use `openpaths-embed` for the fastest, lowest-cost local embeddings. Keep `long_text_mode=truncate` for speed, or switch to `average_chunks` when you want the full text represented across chunks."
                />
                <DetailCard
                  title="Gemini 2 preview pricing"
                  body="OpenPaths currently exposes the text path for `gemini-embedding-2-preview` at $0.20 / 1M text tokens. Google’s upstream multimodal rates are higher for image, audio, and video inputs."
                />
              </div>
            </div>

            <div>
              <SectionHeading
                icon={<ImageIcon className="h-4 w-4" />}
                title="Image Generation"
                body="Image APIs are billed per generation request instead of per token."
              />
              <RequestPricingTable
                rows={imageModels.map((model) => ({
                  id: model.id,
                  name: model.name,
                  provider: model.provider,
                  unitPrice: model.priceInput,
                  unitLabel: '/ image',
                  notes: model.description,
                }))}
              />
            </div>

            <div>
              <SectionHeading
                icon={<Video className="h-4 w-4" />}
                title="Video Generation"
                body="Video models are request-priced and typically reflect clip-level generation costs."
              />
              <RequestPricingTable
                rows={VIDEO_MODELS.map((model) => ({
                  id: model.id,
                  name: model.name,
                  provider: model.provider,
                  unitPrice: model.unitPrice,
                  unitLabel: model.unitLabel,
                  notes: model.notes,
                }))}
              />
            </div>

            <div>
              <SectionHeading
                icon={<Search className="h-4 w-4" />}
                title="Search"
                body="Every engine is available through `/v1/search` and the `/search` playground. Prices include a 10% OpenPaths markup over the upstream fee; Papers is $1 per 1,000 searches. Bring your own key and Exa, Gemini, OpenAI, Grok, DeepSeek or OpenRouter searches cost $0 on OpenPaths."
              />
              <RequestPricingTable rows={SEARCH_ROWS} />
            </div>
          </div>
        </section>

        <section className="relative mx-auto max-w-7xl px-6 py-20">
          <div className="rounded-[28px] border border-white/20 bg-[linear-gradient(135deg,rgba(255,255,255,0.06),rgba(255,255,255,0.02))] p-8 md:p-10">
            <div className="max-w-3xl">
              <div className="mb-3 font-mono text-xs uppercase tracking-[0.24em] text-white/45">Pricing FAQ</div>
              <h2 className="text-3xl font-bold tracking-tight md:text-4xl">Common questions</h2>
            </div>
            <div className="mt-8 grid gap-4 md:grid-cols-3">
              <FaqCard
                question="Is there a subscription fee?"
                answer="No. OpenPaths is usage-based. You pay for the requests and tokens you actually consume."
              />
              <FaqCard
                question="Do you add a markup?"
                answer="We aim to keep markup as close to zero as possible on routed provider traffic. Some margin comes from first-party services we operate ourselves."
              />
              <FaqCard
                question="Which model types are supported?"
                answer="Text generation, reasoning, coding, embeddings, image generation, video generation, and multi-engine web search are all supported in the current catalog."
              />
            </div>
          </div>
        </section>
      </div>
    </>
  );
}

function AllModelsPricing() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const rows = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const sorted = [...PRICED_MODELS].sort((a, b) => (b.released || '').localeCompare(a.released || ''));
    return terms.length
      ? sorted.filter((m) => {
          const hay = `${m.id} ${m.name} ${m.provider} ${m.aliases.join(' ')}`.toLowerCase();
          return terms.every((t) => hay.includes(t));
        })
      : sorted;
  }, [q]);
  const shown = q || open ? rows : rows.slice(0, 15);
  return (
    <div className="mt-8">
      <div className="mb-3 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="font-mono text-xs uppercase tracking-[0.18em] text-white/55">
          All {PRICED_MODELS.length} token-priced models, newest first
        </div>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Filter: opus, gpt-6, deepseek, free..."
          aria-label="Filter models"
          className="w-full rounded border border-white/20 bg-black/40 px-3 py-2 font-mono text-sm text-white placeholder:text-white/35 md:w-80"
        />
      </div>
      <PricedTable models={shown} />
      <div className="mt-3 flex flex-wrap items-center gap-4 font-mono text-xs text-white/55">
        <span>{rows.length === 0 ? 'No models match' : `Showing ${shown.length} of ${rows.length}`}</span>
        {!q && rows.length > 15 && (
          <button type="button" onClick={() => setOpen((v) => !v)} className="text-sky-300 hover:underline">
            {open ? 'Show fewer' : 'Show all'}
          </button>
        )}
        <Link to="/llm-pricing" className="text-sky-300 hover:underline">Compare and calculate costs</Link>
      </div>
    </div>
  );
}

function PricedTable({ models }: { models: PricedModel[] }) {
  return (
    <div className="overflow-hidden rounded-[28px] border border-white/20 bg-black/45">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left">
          <thead className="border-b border-white/20 bg-white/[0.06] font-mono text-[11px] uppercase tracking-[0.18em] text-white/45">
            <tr>
              <th className="px-4 py-3">Model</th>
              <th className="px-4 py-3">Provider</th>
              <th className="px-4 py-3">Context</th>
              <th className="px-4 py-3">Input</th>
              <th className="px-4 py-3">Cached</th>
              <th className="px-4 py-3">Output</th>
            </tr>
          </thead>
          <tbody>
            {models.map((m) => (
              <tr key={m.id} className="border-b border-white/6 last:border-b-0">
                <td className="px-4 py-4">
                  <Link to={`/models/${encodeURIComponent(m.id)}`} className="font-semibold hover:underline">{m.name}</Link>
                  <div className="mt-1 font-mono text-xs text-white/40">{m.id}</div>
                </td>
                <td className="px-4 py-4 text-sm text-white/72">{m.provider}</td>
                <td className="px-4 py-4 font-mono text-sm text-white/62">{m.context ? fmtTokens(m.context) : '-'}</td>
                <td className="px-4 py-4 font-mono text-sm text-white">{fmtRate(m.input)} / 1M</td>
                <td className="px-4 py-4 font-mono text-sm text-white/70">{m.cacheRead ? `${fmtRate(m.cacheRead)} / 1M` : '-'}</td>
                <td className="px-4 py-4 font-mono text-sm text-white">{fmtRate(m.output)} / 1M</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function pickModels(ids: string[]) {
  const lookup = new Map(models.map((model) => [model.id, model]));
  return ids
    .map((id) => lookup.get(id))
    .filter((model): model is Model => Boolean(model));
}

function formatDollars(amount: number) {
  if (amount === 0) return '$0';
  const precision = amount < 0.01 || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-9 ? 3 : 2;
  return `$${amount.toFixed(precision)}`;
}

function ValueCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-3xl border border-white/20 bg-white/[0.06] p-6">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      <p className="mt-3 text-sm leading-relaxed text-white/62">{body}</p>
    </div>
  );
}

function WorkloadCard({
  icon,
  title,
  body,
  pricing,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
  pricing: string;
}) {
  return (
    <div className="border border-white/20 bg-black/40 p-6">
      <div className="mb-4 text-white/75">{icon}</div>
      <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
      <p className="mt-3 text-sm leading-relaxed text-white/60">{body}</p>
      <div className="mt-4 font-mono text-[11px] uppercase tracking-[0.18em] text-white/55">{pricing}</div>
    </div>
  );
}

function DetailCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-3xl border border-white/20 bg-black/45 p-6">
      <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
      <p className="mt-3 text-sm leading-relaxed text-white/62">{body}</p>
    </div>
  );
}

function SectionHeading({
  icon,
  title,
  body,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div>
        <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/[0.07] px-3 py-1 font-mono text-xs text-white/65">
          {icon}
          {title}
        </div>
        <p className="text-sm leading-relaxed text-white/60">{body}</p>
      </div>
    </div>
  );
}

function TokenPricingTable({ models }: { models: Model[] }) {
  return (
    <div className="overflow-hidden rounded-[28px] border border-white/20 bg-black/45">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left">
          <thead className="border-b border-white/20 bg-white/[0.06] font-mono text-[11px] uppercase tracking-[0.18em] text-white/45">
            <tr>
              <th className="px-4 py-3">Model</th>
              <th className="px-4 py-3">Provider</th>
              <th className="px-4 py-3">Context</th>
              <th className="px-4 py-3">Input</th>
              <th className="px-4 py-3">Output</th>
            </tr>
          </thead>
          <tbody>
            {models.map((model) => (
              <tr key={model.id} className="border-b border-white/6 last:border-b-0">
                <td className="px-4 py-4">
                  <div className="font-semibold">{model.name}</div>
                  <div className="mt-1 text-sm text-white/50">{model.description}</div>
                </td>
                <td className="px-4 py-4 text-sm text-white/72">{model.provider}</td>
                <td className="px-4 py-4 font-mono text-sm text-white/62">{model.contextLength}</td>
                <td className="px-4 py-4 font-mono text-sm text-white">{formatDollars(model.priceInput)} / 1M</td>
                <td className="px-4 py-4 font-mono text-sm text-white">{formatDollars(model.priceOutput)} / 1M</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RequestPricingTable({
  rows,
}: {
  rows: Array<{
    id: string;
    name: string;
    provider: string;
    unitPrice: number;
    unitLabel: string;
    notes: string;
  }>;
}) {
  return (
    <div className="overflow-hidden rounded-[28px] border border-white/20 bg-black/45">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left">
          <thead className="border-b border-white/20 bg-white/[0.06] font-mono text-[11px] uppercase tracking-[0.18em] text-white/45">
            <tr>
              <th className="px-4 py-3">Model</th>
              <th className="px-4 py-3">Provider</th>
              <th className="px-4 py-3">Price</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-white/6 last:border-b-0">
                <td className="px-4 py-4">
                  <div className="font-semibold">{row.name}</div>
                  <div className="mt-1 text-sm text-white/50">{row.notes}</div>
                </td>
                <td className="px-4 py-4 text-sm text-white/72">{row.provider}</td>
                <td className="px-4 py-4 font-mono text-sm text-white">
                  {formatDollars(row.unitPrice)} {row.unitLabel}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FaqCard({ question, answer }: { question: string; answer: string }) {
  return (
    <div className="rounded-3xl border border-white/20 bg-black/45 p-6">
      <h3 className="text-lg font-semibold tracking-tight">{question}</h3>
      <p className="mt-3 text-sm leading-relaxed text-white/62">{answer}</p>
    </div>
  );
}
