// First-party APIs served from OpenPaths' own hardware: SimplexGen mesh processing
// and Mojo CPU models (modeld). Prices mirror internal/handler/localapis.go.

export const BASE_URL = 'https://openpaths.io';

export interface ParamDoc { name: string; type: string; doc: string }

export interface LocalApi {
  group: 'mesh' | 'mojo';
  slug: string;
  name: string;
  path: string;
  method: 'POST';
  endpoint: string;
  model?: string;
  price: string;
  summary: string;
  details: string[];
  params: ParamDoc[];
  body?: Record<string, unknown>;
  multipart?: Array<[string, string]>;
  response: string;
}

const modelUrl: ParamDoc = { name: 'model_url', type: 'string, required', doc: 'Public http(s) URL to a .glb, .obj, .stl or .ply file (max 100 MB).' };
const outputFormat: ParamDoc = { name: 'output_format', type: 'string', doc: 'glb, obj, stl or ply. Defaults to the input format.' };
const blenderParams: ParamDoc = { name: 'params', type: 'object', doc: 'Optional operator settings passed to the Blender operation.' };
const SAMPLE_MESH = 'https://openpaths.io/static/samples/cube.glb';
const meshResponse = `{
  "object": "mesh.operation",
  "op": "OP",
  "model": "simplexgen/mesh-OP",
  "model_url": "https://.../OP.glb",
  "message": "...",
  "cost_usd": PRICE,
  "latency_ms": 1840
}`;

type MeshSpec = [slug: string, name: string, priceUsd: number, summary: string, params: ParamDoc[], extra?: Record<string, unknown>];

const MESH: MeshSpec[] = [
  ['simplify', 'Mesh Simplify (Decimation) API', 0.02, 'Reduce a mesh to a target face ratio with quadric edge-collapse decimation, keeping silhouette and UV seams.', [modelUrl, { name: 'ratio', type: 'number 0.01-0.99', doc: 'Fraction of faces to keep. Default 0.5.' }], { ratio: 0.25 }],
  ['repair', 'Mesh Repair API', 0.02, 'Weld duplicate vertices, drop degenerate faces, fix winding and close small holes before printing or game import.', [modelUrl, outputFormat]],
  ['voxelize', 'Mesh Voxelize API', 0.02, 'Rebuild any mesh as a watertight voxel surface at a chosen voxel size.', [modelUrl, { name: 'voxel_size', type: 'number', doc: 'Voxel edge length in model units. Default 0.05.' }, outputFormat], { voxel_size: 0.05 }],
  ['retopo', 'Quad Retopology API', 0.06, 'Blender QuadriFlow quad remesh to a target face count, for animation-ready topology from scans or AI-generated meshes.', [modelUrl, { name: 'target_faces', type: 'integer', doc: 'Target quad count. Default 5000.' }, { name: 'symmetry', type: 'boolean', doc: 'Enforce X symmetry.' }, outputFormat], { target_faces: 4000 }],
  ['parameterize', 'UV Parameterize API', 0.04, 'Automatic UV charting and unwrapping; returns a GLB with a UV layout ready for texturing.', [modelUrl, { name: 'chart_angle', type: 'number', doc: 'Chart split angle in degrees.' }, { name: 'hard_edge_angle', type: 'number', doc: 'Hard-edge angle in degrees.' }]],
  ['rectangular-remesh', 'Rectangular Remesh API', 0.04, 'Field-aligned, quad-dominant remesh with optional subdivision levels; returns a GLB.', [modelUrl, { name: 'voxel_size', type: 'number', doc: 'Sampling size.' }, { name: 'subdivision_levels', type: 'integer', doc: 'Subdivision passes after remeshing.' }]],
  ['smooth', 'Mesh Smooth API', 0.02, 'Run a Blender smooth pass to relax noisy scan or generated geometry.', [modelUrl, blenderParams, outputFormat]],
  ['subdivide', 'Mesh Subdivide API', 0.02, 'Blender subdivision-surface pass for smoother, denser geometry.', [modelUrl, blenderParams, outputFormat]],
  ['decimate', 'Blender Decimate API', 0.02, 'Blender decimate (collapse) modifier as an alternative to quadric simplify.', [modelUrl, blenderParams, outputFormat]],
  ['remesh', 'Voxel Remesh API', 0.06, 'Blender voxel remesh into an even, manifold surface.', [modelUrl, blenderParams, outputFormat]],
  ['weld', 'Weld Vertices API', 0.02, 'Merge vertices by distance to remove cracks and duplicate seams.', [modelUrl, blenderParams, outputFormat]],
  ['fill-holes', 'Fill Holes API', 0.02, 'Close open boundary loops so the mesh is watertight.', [modelUrl, blenderParams, outputFormat]],
  ['recalc-normals', 'Recalculate Normals API', 0.02, 'Make face normals consistent and outward-facing.', [modelUrl, outputFormat]],
  ['uv-unwrap', 'Smart UV Unwrap API', 0.02, 'Blender Smart UV Project unwrap.', [modelUrl, blenderParams, outputFormat]],
  ['solidify', 'Solidify API', 0.02, 'Give thin surfaces real wall thickness, useful before 3D printing.', [modelUrl, blenderParams, outputFormat]],
  ['bevel', 'Bevel API', 0.02, 'Bevel sharp edges for nicer shading and printability.', [modelUrl, blenderParams, outputFormat]],
  ['mirror', 'Mirror API', 0.02, 'Mirror a mesh across an axis.', [modelUrl, blenderParams, outputFormat]],
  ['center', 'Center Mesh API', 0.02, 'Move the mesh origin to the centre of its bounds.', [modelUrl, outputFormat]],
  ['info', 'Mesh Info API', 0.002, 'Vertex and face counts, open edges, loose vertices and dimensions, without writing a new file.', [modelUrl]],
];

const usd = (v: number) => `$${v < 0.01 ? v.toFixed(3) : v.toFixed(2)}`;

export const MESH_APIS: LocalApi[] = MESH.map(([slug, name, price, summary, params, extra]) => ({
  group: 'mesh',
  slug,
  name,
  path: `/api/mesh/${slug}`,
  method: 'POST',
  endpoint: `/v1/3d/mesh/${slug}`,
  price: `${usd(price)} per call`,
  summary,
  details: [
    'Runs on SimplexGen\'s mesh pipeline on OpenPaths hardware; the result is a new hosted file URL.',
    'Billed only when the operation succeeds. Failed downloads or invalid meshes are not charged.',
    'Accepts GLB, OBJ, STL and PLY up to 100 MB. Calls are synchronous; large Blender operations can take a minute or more.',
  ],
  params,
  body: { model_url: SAMPLE_MESH, ...(extra || {}) },
  response: meshResponse.replaceAll('OP', slug).replace('PRICE', String(price)),
}));

export const MOJO_APIS: LocalApi[] = [
  {
    group: 'mojo', slug: 'embed', name: 'E5-small-v2 Embeddings API', path: '/api/mojo/embed', method: 'POST', endpoint: '/v1/embeddings', model: 'e5-small-v2',
    price: '$0.02 per 1M tokens (min $0.0001 per request)',
    summary: '384-dimension E5-small-v2 sentence embeddings on Mojo CPU kernels, through the standard OpenAI embeddings endpoint.',
    details: ['Pass model "e5-small-v2" to /v1/embeddings; other embedding models keep their usual routing.', 'input_type "query" or "passage" (default) adds the E5 prefix for you.', 'English text; inputs are truncated to 512 tokens.'],
    params: [{ name: 'model', type: 'string, required', doc: 'e5-small-v2' }, { name: 'input', type: 'string | string[]', doc: 'Text to embed.' }, { name: 'input_type', type: 'string', doc: 'query or passage.' }],
    body: { model: 'e5-small-v2', input: ['how do I reset my password?'], input_type: 'query' },
    response: '{\n  "object": "list",\n  "model": "e5-small-v2",\n  "data": [{ "object": "embedding", "index": 0, "embedding": [0.0123, ...] }],\n  "usage": { "prompt_tokens": 9, "total_tokens": 9 },\n  "cost_usd": 0.0001\n}',
  },
  {
    group: 'mojo', slug: 'rerank', name: 'MiniLM Rerank API', path: '/api/mojo/rerank', method: 'POST', endpoint: '/v1/rerank', model: 'ms-marco-minilm-l6-v2',
    price: '$10 per 1M document pairs (min $0.0001 per request)',
    summary: 'Cohere-style reranking with the ms-marco MiniLM-L6 cross-encoder: send a query and documents, get them back best first.',
    details: ['Scores are raw cross-encoder logits (higher is more relevant) and are not comparable across queries.', 'Up to 512 documents per request; each pair is truncated to 512 tokens.', 'Trained on English MS MARCO passages; evaluate on your own data.'],
    params: [{ name: 'query', type: 'string, required', doc: 'Search query.' }, { name: 'documents', type: 'string[], required', doc: 'Candidate passages.' }, { name: 'top_n', type: 'integer', doc: 'Return only the best N.' }],
    body: { query: 'capital of france', documents: ['Paris is the capital of France.', 'Bananas are yellow.'], top_n: 1 },
    response: '{\n  "model": "ms-marco-minilm-l6-v2",\n  "results": [{ "index": 0, "relevance_score": 8.61 }],\n  "cost_usd": 0.0001\n}',
  },
  {
    group: 'mojo', slug: 'moderate', name: 'NSFW Image Moderation API', path: '/api/mojo/moderate', method: 'POST', endpoint: '/v1/moderations/image', model: 'nsfw-image-detection',
    price: '$1 per 1,000 images (min $0.0001 per request)',
    summary: 'Classify images as safe or NSFW with a ViT classifier on Mojo CPU kernels. Send base64 JSON or a multipart file.',
    details: ['Returns per-label probabilities and flagged = nsfw >= 0.5.', 'JSON body: images_base64 (string or array). Multipart: field "file".', 'A single binary classifier; it does not detect violence, hate or other categories.'],
    params: [{ name: 'images_base64', type: 'string | string[]', doc: 'Base64-encoded PNG/JPEG/WebP images.' }, { name: 'file', type: 'multipart file', doc: 'Alternative to images_base64.' }],
    multipart: [['file', '@photo.jpg']],
    response: '{\n  "model": "nsfw-image-detection",\n  "results": [{ "scores": { "normal": 0.998, "nsfw": 0.002 }, "flagged": false }],\n  "cost_usd": 0.0001\n}',
  },
  {
    group: 'mojo', slug: 'transcribe', name: 'Whisper tiny.en Transcription API', path: '/api/mojo/transcribe', method: 'POST', endpoint: '/v1/audio/transcriptions', model: 'whisper-tiny.en',
    price: '$0.003 per audio minute (min $0.0001 per request)',
    summary: 'Low-cost English speech-to-text with Whisper tiny.en on Mojo CPU kernels, through the OpenAI-compatible transcription endpoint.',
    details: ['Pass model "whisper-tiny.en"; other transcription models keep their usual routing.', 'English only. Tiny is fast and cheap but less accurate than larger Whisper models.', 'Multipart upload with field "file" (wav, mp3, ogg, webm, m4a).'],
    params: [{ name: 'model', type: 'string, required', doc: 'whisper-tiny.en' }, { name: 'file', type: 'multipart file, required', doc: 'Audio to transcribe.' }],
    multipart: [['model', 'whisper-tiny.en'], ['file', '@speech.wav']],
    response: '{\n  "text": "hello world",\n  "duration": 2.4,\n  "model": "whisper-tiny.en",\n  "language": "en",\n  "cost_usd": 0.0001\n}',
  },
];

export const LOCAL_APIS = [...MESH_APIS, ...MOJO_APIS];
export const localApiByPath = new Map(LOCAL_APIS.map(a => [a.path, a]));

export const LOCAL_HUBS = {
  mesh: {
    path: '/api/mesh',
    name: '3D Mesh Processing API',
    title: '3D Mesh Processing API: Simplify, Repair, Remesh, UV | OpenPaths',
    description: 'Simplify, repair, voxelize, retopologize, remesh and UV-unwrap GLB, OBJ, STL and PLY meshes with one API key. From $0.02 per call, billed on success.',
    intro: 'SimplexGen\'s mesh tools as plain HTTP calls: send a public mesh URL, get a processed file URL back. Same OpenPaths key and credits as chat, image and 3D generation.',
  },
  mojo: {
    path: '/api/mojo',
    name: 'Mojo CPU Model APIs',
    title: 'Cheap Embeddings, Rerank, Moderation & Whisper APIs | OpenPaths',
    description: 'E5-small-v2 embeddings, MiniLM reranking, NSFW image moderation and Whisper tiny.en transcription on Mojo CPU kernels. OpenAI-compatible, pay per use.',
    intro: 'Small, fast models compiled to Mojo CPU kernels and served from OpenPaths hardware. Use them for high-volume retrieval, filtering and transcription where a frontier model is overkill.',
  },
} as const;

export function localApiSeo(a: LocalApi) {
  return {
    title: `${a.name} | OpenPaths`.slice(0, 70),
    description: `${a.summary} ${a.price}.`.slice(0, 160),
  };
}

const crumb = (items: Array<[string, string]>) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${BASE_URL}${path}` })),
});

export function localApiJsonLd(a: LocalApi) {
  const hub = LOCAL_HUBS[a.group];
  return [
    crumb([['Home', '/'], ['API', '/api'], [hub.name, hub.path], [a.name, a.path]]),
    {
      '@context': 'https://schema.org',
      '@type': 'WebAPI',
      name: a.name,
      description: a.summary,
      url: `${BASE_URL}${a.path}`,
      documentation: `${BASE_URL}${a.path}`,
      provider: { '@type': 'Organization', name: 'OpenPaths', url: BASE_URL },
      offers: { '@type': 'Offer', description: a.price },
    },
  ];
}

export function localHubJsonLd(group: 'mesh' | 'mojo') {
  const hub = LOCAL_HUBS[group];
  return [
    crumb([['Home', '/'], ['API', '/api'], [hub.name, hub.path]]),
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: hub.name,
      itemListElement: LOCAL_APIS.filter(a => a.group === group).map((a, i) => ({ '@type': 'ListItem', position: i + 1, url: `${BASE_URL}${a.path}`, name: a.name })),
    },
  ];
}

export function curlSample(a: LocalApi) {
  const url = `${BASE_URL}${a.endpoint}`;
  if (a.multipart) {
    return `curl ${url} \\\n  -H "Authorization: Bearer $OPENPATHS_API_KEY" \\\n${a.multipart.map(([k, v]) => `  -F ${k}=${v}`).join(' \\\n')}`;
  }
  return `curl ${url} \\\n  -H "Authorization: Bearer $OPENPATHS_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(a.body)}'`;
}

export function pythonSample(a: LocalApi) {
  const url = `${BASE_URL}${a.endpoint}`;
  if (a.multipart) {
    const data = a.multipart.filter(([, v]) => !v.startsWith('@'));
    const file = a.multipart.find(([, v]) => v.startsWith('@'));
    return `import os, requests\n\nr = requests.post(\n    "${url}",\n    headers={"Authorization": f"Bearer {os.environ['OPENPATHS_API_KEY']}"},\n${data.length ? `    data=${JSON.stringify(Object.fromEntries(data))},\n` : ''}    files={"${file![0]}": open("${file![1].slice(1)}", "rb")},\n)\nprint(r.json())`;
  }
  return `import os, requests\n\nr = requests.post(\n    "${url}",\n    headers={"Authorization": f"Bearer {os.environ['OPENPATHS_API_KEY']}"},\n    json=${JSON.stringify(a.body, null, 4).replace(/\n/g, '\n    ').replace(/true/g, 'True').replace(/false/g, 'False')},\n    timeout=600,\n)\nprint(r.json())`;
}

export function jsSample(a: LocalApi) {
  const url = `${BASE_URL}${a.endpoint}`;
  if (a.multipart) {
    const lines = a.multipart.map(([k, v]) => v.startsWith('@') ? `form.append("${k}", fileInput.files[0]);` : `form.append("${k}", "${v}");`);
    return `const form = new FormData();\n${lines.join('\n')}\n\nconst res = await fetch("${url}", {\n  method: "POST",\n  headers: { Authorization: \`Bearer \${process.env.OPENPATHS_API_KEY}\` },\n  body: form,\n});\nconsole.log(await res.json());`;
  }
  return `const res = await fetch("${url}", {\n  method: "POST",\n  headers: {\n    Authorization: \`Bearer \${process.env.OPENPATHS_API_KEY}\`,\n    "Content-Type": "application/json",\n  },\n  body: JSON.stringify(${JSON.stringify(a.body, null, 2).replace(/\n/g, '\n  ')}),\n});\nconsole.log(await res.json());`;
}

const esc = (v: string) => v.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const link = (href: string, label: string) => `<a href="${esc(href)}" class="underline">${esc(label)}</a>`;
const shell = (inner: string) => `<div id="static-shell" class="bg-black text-white font-sans min-h-screen"><main class="mx-auto max-w-5xl px-6 py-12">${inner}</main></div>`;

export function localApiPrerenderRoutes() {
  const out: Array<{ path: string; title: string; description: string; html: string; jsonLd: unknown[] }> = [];
  for (const group of ['mesh', 'mojo'] as const) {
    const hub = LOCAL_HUBS[group];
    const list = LOCAL_APIS.filter(a => a.group === group);
    out.push({
      path: hub.path, title: hub.title, description: hub.description, jsonLd: localHubJsonLd(group),
      html: shell(`<nav>${link('/', 'Home')} / ${link('/api', 'API')} / ${esc(hub.name)}</nav><h1>${esc(hub.name)}</h1><p>${esc(hub.intro)}</p><ul>${list.map(a => `<li>${link(a.path, a.name)}: <code>${a.method} ${esc(a.endpoint)}</code> - ${esc(a.price)}</li>`).join('')}</ul><p>${link('/docs', 'Docs')} ${link('/pricing', 'Pricing')}</p>`),
    });
    for (const a of list) {
      const seo = localApiSeo(a);
      out.push({
        path: a.path, title: seo.title, description: seo.description, jsonLd: localApiJsonLd(a),
        html: shell(`<nav>${link('/', 'Home')} / ${link('/api', 'API')} / ${link(hub.path, hub.name)}</nav><h1>${esc(a.name)}</h1><p>${esc(a.summary)}</p><p><code>${a.method} ${esc(BASE_URL + a.endpoint)}</code> - ${esc(a.price)}</p><h2>Parameters</h2><ul>${a.params.map(p => `<li><code>${esc(p.name)}</code> (${esc(p.type)}): ${esc(p.doc)}</li>`).join('')}</ul><h2>Example</h2><pre>${esc(curlSample(a))}</pre><ul>${a.details.map(d => `<li>${esc(d)}</li>`).join('')}</ul>`),
      });
    }
  }
  return out;
}

export function localApiSitemapPaths() {
  return [LOCAL_HUBS.mesh.path, LOCAL_HUBS.mojo.path, ...LOCAL_APIS.map(a => a.path)];
}
