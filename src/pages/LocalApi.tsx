import React, { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { ArrowRight, BookOpen, KeyRound } from 'lucide-react';
import { Seo } from '../components/Seo';
import { requestSignIn } from '../lib/paywall';
import {
  LOCAL_APIS,
  LOCAL_HUBS,
  curlSample,
  jsSample,
  localApiByPath,
  localApiJsonLd,
  localApiSeo,
  localHubJsonLd,
  pythonSample,
  type LocalApi,
} from '../data/localApis';

const btnPrimary = 'inline-flex items-center justify-center gap-2 rounded border border-white bg-white px-5 py-3 font-mono text-sm font-bold text-black hover:bg-white/90 transition-colors';
const btnGhost = 'inline-flex items-center justify-center gap-2 rounded border border-white/20 bg-white/[0.06] px-5 py-3 font-mono text-sm text-white/70 hover:border-white/50 hover:text-white transition-colors';

type Status = { mesh: boolean; mojo: boolean } | null;

function useLocalStatus(): Status {
  const [status, setStatus] = useState<Status>(null);
  useEffect(() => {
    let live = true;
    fetch('/v1/local-apis')
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (live && d) setStatus({ mesh: !!d.mesh?.enabled, mojo: !!d.mojo?.enabled }); })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  return status;
}

function StatusBadge({ group, status }: { group: 'mesh' | 'mojo'; status: Status }) {
  if (!status) return null;
  const on = status[group];
  return (
    <p role="status" className={`mt-6 inline-flex items-center gap-2 rounded border px-3 py-1.5 font-mono text-xs ${on ? 'border-emerald-400/40 text-emerald-300' : 'border-amber-400/40 text-amber-200'}`}>
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${on ? 'bg-emerald-400' : 'bg-amber-300'}`} />
      {on ? 'Live: accepting requests' : 'Not enabled yet: requests return 503'}
    </p>
  );
}

function Crumbs({ items }: { items: Array<{ label: string; to?: string }> }) {
  return (
    <nav className="mb-6 flex flex-wrap items-center gap-2 font-mono text-xs text-white/60" aria-label="Breadcrumb">
      {items.map((item, i) => (
        <React.Fragment key={item.label}>
          {i > 0 && <span aria-hidden="true">/</span>}
          {item.to ? <Link to={item.to} className="hover:text-white">{item.label}</Link> : <span className="text-white/80">{item.label}</span>}
        </React.Fragment>
      ))}
    </nav>
  );
}

const TABS = [
  { id: 'curl', label: 'cURL', fn: curlSample },
  { id: 'python', label: 'Python', fn: pythonSample },
  { id: 'js', label: 'JavaScript', fn: jsSample },
] as const;

function CodeTabs({ api }: { api: LocalApi }) {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('curl');
  const [copied, setCopied] = useState(false);
  const code = TABS.find(t => t.id === tab)!.fn(api);
  return (
    <div className="mt-4 min-w-0 rounded-xl border border-white/20 bg-white/[0.04]">
      <div role="tablist" aria-label="Code language" className="flex flex-wrap items-center gap-1 border-b border-white/15 px-2 py-2">
        {TABS.map(t => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`rounded px-3 py-1.5 font-mono text-xs ${tab === t.id ? 'bg-white text-black' : 'text-white/70 hover:text-white'}`}>
            {t.label}
          </button>
        ))}
        <button type="button" onClick={() => { navigator.clipboard?.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}
          className="ml-auto rounded border border-white/20 px-3 py-1.5 font-mono text-xs text-white/70 hover:text-white">
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-white/85"><code>{code}</code></pre>
    </div>
  );
}

function Hub({ group }: { group: 'mesh' | 'mojo' }) {
  const hub = LOCAL_HUBS[group];
  const status = useLocalStatus();
  const list = LOCAL_APIS.filter(a => a.group === group);
  const other = LOCAL_HUBS[group === 'mesh' ? 'mojo' : 'mesh'];
  return (
    <>
      <Seo title={hub.title} description={hub.description} path={hub.path} jsonLd={localHubJsonLd(group)} />
      <section className="mx-auto max-w-6xl px-6 py-16">
        <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'API', to: '/api' }, { label: hub.name }]} />
        <h1 className="text-4xl font-bold tracking-tight md:text-6xl">{hub.name}</h1>
        <p className="mt-5 max-w-3xl text-lg font-light leading-relaxed text-white/70">{hub.intro}</p>
        <StatusBadge group={group} status={status} />
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <button type="button" onClick={requestSignIn} className={btnPrimary}><KeyRound className="h-4 w-4" aria-hidden="true" /> Get an API key</button>
          <Link to="/docs" className={btnGhost}><BookOpen className="h-4 w-4" aria-hidden="true" /> Docs</Link>
        </div>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map(a => (
            <Link key={a.slug} to={a.path} className="group min-w-0 rounded-xl border border-white/20 bg-white/[0.05] p-5 transition-colors hover:border-white/45 hover:bg-white/[0.07]">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-lg font-semibold tracking-tight">{a.name.replace(/ API$/, '')}</h2>
                <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-white/50 group-hover:text-white/80" aria-hidden="true" />
              </div>
              <p className="mt-2 text-sm leading-relaxed text-white/65">{a.summary}</p>
              <p className="mt-4 break-all font-mono text-[11px] text-white/60">{a.method} {a.endpoint}</p>
              <p className="mt-1 font-mono text-[11px] text-white/60">{a.price}</p>
            </Link>
          ))}
        </div>
        <div className="mt-12 flex flex-wrap gap-x-6 gap-y-2 font-mono text-xs text-white/65">
          <Link to={other.path} className="hover:text-white">{other.name}</Link>
          <Link to="/api" className="hover:text-white">All APIs</Link>
          <Link to="/image-to-3d" className="hover:text-white">Image to 3D</Link>
          <Link to="/pricing" className="hover:text-white">Pricing</Link>
          {group === 'mesh' && <a href="https://simplexgen.com" className="hover:text-white">SimplexGen 3D editor</a>}
        </div>
      </section>
    </>
  );
}

function Detail({ api }: { api: LocalApi }) {
  const hub = LOCAL_HUBS[api.group];
  const seo = localApiSeo(api);
  const status = useLocalStatus();
  const siblings = LOCAL_APIS.filter(a => a.group === api.group && a.slug !== api.slug);
  return (
    <>
      <Seo title={seo.title} description={seo.description} path={api.path} jsonLd={localApiJsonLd(api)} />
      <section className="mx-auto max-w-5xl px-6 py-16">
        <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'API', to: '/api' }, { label: hub.name, to: hub.path }, { label: api.name.replace(/ API$/, '') }]} />
        <h1 className="text-4xl font-bold tracking-tight md:text-5xl">{api.name}</h1>
        <p className="mt-5 max-w-3xl text-lg font-light leading-relaxed text-white/70">{api.summary}</p>
        <StatusBadge group={api.group} status={status} />
        <dl className="mt-8 grid gap-4 sm:grid-cols-3">
          <div className="min-w-0 rounded-xl border border-white/20 p-4"><dt className="font-mono text-[11px] uppercase text-white/55">Endpoint</dt><dd className="mt-1 break-all font-mono text-sm">{api.method} {api.endpoint}</dd></div>
          <div className="min-w-0 rounded-xl border border-white/20 p-4"><dt className="font-mono text-[11px] uppercase text-white/55">Price</dt><dd className="mt-1 text-sm">{api.price}</dd></div>
          <div className="min-w-0 rounded-xl border border-white/20 p-4"><dt className="font-mono text-[11px] uppercase text-white/55">{api.model ? 'Model' : 'Backend'}</dt><dd className="mt-1 break-all font-mono text-sm">{api.model || 'SimplexGen mesh pipeline'}</dd></div>
        </dl>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <button type="button" onClick={requestSignIn} className={btnPrimary}><KeyRound className="h-4 w-4" aria-hidden="true" /> Get an API key</button>
          <Link to="/account" className={btnGhost}>Add credits</Link>
        </div>

        <h2 className="mt-14 text-2xl font-bold tracking-tight">Example request</h2>
        <CodeTabs api={api} />

        <h2 className="mt-12 text-2xl font-bold tracking-tight">Parameters</h2>
        <div className="mt-4 overflow-x-auto rounded-xl border border-white/20">
          <table className="w-full text-left text-sm">
            <thead className="bg-white/[0.05] font-mono text-xs text-white/65"><tr><th scope="col" className="px-4 py-2">Name</th><th scope="col" className="px-4 py-2">Type</th><th scope="col" className="px-4 py-2">Description</th></tr></thead>
            <tbody>
              {api.params.map(p => (
                <tr key={p.name} className="border-t border-white/10"><td className="px-4 py-2 font-mono text-xs">{p.name}</td><td className="px-4 py-2 font-mono text-xs text-white/65">{p.type}</td><td className="px-4 py-2 text-white/75">{p.doc}</td></tr>
              ))}
            </tbody>
          </table>
        </div>

        <h2 className="mt-12 text-2xl font-bold tracking-tight">Response</h2>
        <pre className="mt-4 overflow-x-auto rounded-xl border border-white/20 bg-white/[0.04] p-4 font-mono text-xs leading-relaxed text-white/85"><code>{api.response}</code></pre>

        <h2 className="mt-12 text-2xl font-bold tracking-tight">Notes</h2>
        <ul className="mt-4 list-disc space-y-2 pl-5 text-white/75">
          {api.details.map(d => <li key={d}>{d}</li>)}
          <li>New accounts start at $0 and can call free chat models; paid endpoints like this one return 402 until you <Link to="/account" className="underline">add credits</Link>.</li>
        </ul>

        <h2 className="mt-12 text-2xl font-bold tracking-tight">Related</h2>
        <div className="mt-4 flex flex-wrap gap-2">
          {siblings.map(s => (
            <Link key={s.slug} to={s.path} className="rounded border border-white/20 px-3 py-2 font-mono text-xs text-white/70 hover:border-white/50 hover:text-white">{s.name.replace(/ API$/, '')}</Link>
          ))}
        </div>
      </section>
    </>
  );
}

export function LocalApiHub({ group }: { group: 'mesh' | 'mojo' }) {
  return <Hub group={group} />;
}

export function LocalApiDetail() {
  const { pathname } = useLocation();
  const api = localApiByPath.get(pathname.replace(/\/+$/, ''));
  if (!api) return <Navigate to="/api" replace />;
  return <Detail api={api} />;
}
