package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"math"
	"mime"
	"mime/multipart"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/valyala/fasthttp"

	"github.com/openpaths/openpaths/internal/billing"
	"github.com/openpaths/openpaths/internal/metrics"
	"github.com/openpaths/openpaths/internal/middleware"
	"github.com/openpaths/openpaths/internal/model"
)

// Local APIs served by first-party backends on this host: SimplexGen mesh
// processing (simplexgen :8585 /api/v1/mesh/*) and the Mojo model daemon
// (modeld :4360). OpenPaths authenticates, prices and bills the caller; the
// upstream credential (SIMPLEXGEN_API_KEY / MODELD_TOKEN) is a service account.

// MeshOp is one public /v1/3d/mesh/{op} operation.
type MeshOp struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Description string   `json:"description"`
	PriceUSD    float64  `json:"price_usd"`
	Params      []string `json:"params"`
	upstream    string
	blenderOp   string
}

func (o MeshOp) costUnits() int64 { return int64(math.Round(o.PriceUSD * 10000)) }

var meshOps = []MeshOp{
	{ID: "simplify", Name: "Mesh simplify", Description: "Quadric edge-collapse decimation to a target face ratio, preserving silhouette and UV seams.", PriceUSD: 0.02, Params: []string{"ratio"}, upstream: "simplify"},
	{ID: "repair", Name: "Mesh repair", Description: "Weld duplicate vertices, drop degenerate faces, fix winding and close small holes.", PriceUSD: 0.02, Params: []string{"output_format"}, upstream: "repair"},
	{ID: "voxelize", Name: "Mesh voxelize", Description: "Rebuild the mesh as watertight voxels at a given voxel size.", PriceUSD: 0.02, Params: []string{"voxel_size", "output_format"}, upstream: "voxelize"},
	{ID: "retopo", Name: "Quad retopology", Description: "Blender QuadriFlow quad remesh to a target face count.", PriceUSD: 0.06, Params: []string{"target_faces", "symmetry", "output_format"}, upstream: "retopo"},
	{ID: "parameterize", Name: "UV parameterize", Description: "Automatic UV charting and unwrap; returns a GLB with UVs.", PriceUSD: 0.04, Params: []string{"chart_angle", "hard_edge_angle", "frame_field_type"}, upstream: "parameterize"},
	{ID: "rectangular-remesh", Name: "Rectangular remesh", Description: "Field-aligned quad-dominant remesh with optional subdivision; returns a GLB.", PriceUSD: 0.04, Params: []string{"voxel_size", "subdivision_levels"}, upstream: "rectangular-remesh"},
	{ID: "smooth", Name: "Mesh smooth", Description: "Blender smooth modifier pass.", PriceUSD: 0.02, Params: []string{"params", "output_format"}, upstream: "blender", blenderOp: "smooth"},
	{ID: "subdivide", Name: "Mesh subdivide", Description: "Blender subdivision-surface pass.", PriceUSD: 0.02, Params: []string{"params", "output_format"}, upstream: "blender", blenderOp: "subdivide"},
	{ID: "decimate", Name: "Blender decimate", Description: "Blender decimate modifier (collapse).", PriceUSD: 0.02, Params: []string{"params", "output_format"}, upstream: "blender", blenderOp: "decimate"},
	{ID: "remesh", Name: "Voxel remesh", Description: "Blender voxel remesh into an even triangle/quad surface.", PriceUSD: 0.06, Params: []string{"params", "output_format"}, upstream: "blender", blenderOp: "remesh"},
	{ID: "weld", Name: "Weld vertices", Description: "Merge vertices by distance.", PriceUSD: 0.02, Params: []string{"params", "output_format"}, upstream: "blender", blenderOp: "weld"},
	{ID: "fill-holes", Name: "Fill holes", Description: "Close open boundary loops.", PriceUSD: 0.02, Params: []string{"params", "output_format"}, upstream: "blender", blenderOp: "fill_holes"},
	{ID: "recalc-normals", Name: "Recalculate normals", Description: "Make face normals consistent and outward-facing.", PriceUSD: 0.02, Params: []string{"output_format"}, upstream: "blender", blenderOp: "recalc_normals"},
	{ID: "uv-unwrap", Name: "Smart UV unwrap", Description: "Blender Smart UV Project.", PriceUSD: 0.02, Params: []string{"params", "output_format"}, upstream: "blender", blenderOp: "uv_smart"},
	{ID: "solidify", Name: "Solidify", Description: "Give thin surfaces wall thickness (useful before 3D printing).", PriceUSD: 0.02, Params: []string{"params", "output_format"}, upstream: "blender", blenderOp: "solidify"},
	{ID: "bevel", Name: "Bevel", Description: "Bevel sharp edges.", PriceUSD: 0.02, Params: []string{"params", "output_format"}, upstream: "blender", blenderOp: "bevel"},
	{ID: "mirror", Name: "Mirror", Description: "Mirror the mesh across an axis.", PriceUSD: 0.02, Params: []string{"params", "output_format"}, upstream: "blender", blenderOp: "mirror"},
	{ID: "center", Name: "Center", Description: "Move the mesh origin to its bounds centre.", PriceUSD: 0.02, Params: []string{"output_format"}, upstream: "blender", blenderOp: "center"},
	{ID: "info", Name: "Mesh info", Description: "Vertex/face counts, open edges, loose vertices and dimensions without writing a new file.", PriceUSD: 0.002, Params: []string{}, upstream: "blender", blenderOp: "info"},
}

var meshOpByID = func() map[string]MeshOp {
	m := make(map[string]MeshOp, len(meshOps))
	for _, o := range meshOps {
		m[o.ID] = o
	}
	return m
}()

// MojoAPI is one modeld business exposed on OpenPaths.
type MojoAPI struct {
	ID       string  `json:"id"`
	Model    string  `json:"model"`
	Endpoint string  `json:"endpoint"`
	Unit     string  `json:"unit"`
	PriceUSD float64 `json:"price_usd_per_unit"`
	MinUSD   float64 `json:"min_usd_per_request"`
	business string
	path     string
	meter    string
	// unitsPerMeter converts one reported meter unit into billable units.
	unitsPerMeter float64
}

var mojoAPIs = []MojoAPI{
	{ID: "embed", Model: "e5-small-v2", Endpoint: "POST /v1/embeddings", Unit: "1M tokens", PriceUSD: 0.02, MinUSD: 0.0001, business: "embed", path: "/v1/embeddings", meter: "model.embed.tokens", unitsPerMeter: 1000},
	{ID: "rerank", Model: "ms-marco-minilm-l6-v2", Endpoint: "POST /v1/rerank", Unit: "1M document pairs", PriceUSD: 10, MinUSD: 0.0001, business: "rerank", path: "/v1/rerank", meter: "model.rerank.pairs", unitsPerMeter: 1000},
	{ID: "moderate", Model: "nsfw-image-detection", Endpoint: "POST /v1/moderations/image", Unit: "1k images", PriceUSD: 1, MinUSD: 0.0001, business: "moderate", path: "/v1/moderations/image", meter: "model.moderate.images", unitsPerMeter: 1},
	{ID: "transcribe", Model: "whisper-tiny.en", Endpoint: "POST /v1/audio/transcriptions", Unit: "audio minute", PriceUSD: 0.003, MinUSD: 0.0001, business: "transcribe", path: "/v1/audio/transcriptions", meter: "model.transcribe.minutes", unitsPerMeter: 1},
}

var mojoByID = func() map[string]MojoAPI {
	m := make(map[string]MojoAPI, len(mojoAPIs))
	for _, a := range mojoAPIs {
		m[a.ID] = a
	}
	return m
}()

// per-unit price in OpenPaths credit units ($1 = 10000)
func (a MojoAPI) unitPrice() float64 {
	switch a.Unit {
	case "1M tokens", "1M document pairs":
		return a.PriceUSD * 10000 / 1e6
	case "1k images":
		return a.PriceUSD * 10000 / 1e3
	default:
		return a.PriceUSD * 10000
	}
}

// costFromMeter converts the modeld meter value (tokens/1000, pairs/1000,
// images, minutes) into whole credit units, rounding up, with a minimum charge.
func (a MojoAPI) costFromMeter(v float64) int64 {
	c := int64(math.Ceil(v*a.unitsPerMeter*a.unitPrice() - 1e-9))
	if min := int64(math.Round(a.MinUSD * 10000)); c < min {
		c = min
	}
	return c
}

var mojoModelAliases = map[string]string{
	"e5-small-v2": "embed", "mojo/e5-small-v2": "embed", "intfloat/e5-small-v2": "embed",
	"whisper-tiny.en": "transcribe", "mojo/whisper-tiny.en": "transcribe", "whisper-tiny-en": "transcribe",
}

type LocalAPIHandler struct {
	billing     *billing.Engine
	recorder    *metrics.Recorder
	client      *http.Client
	simplexURL  string
	simplexKey  string
	modeldURL   string
	modeldToken string
}

func NewLocalAPIHandler(b *billing.Engine, rec *metrics.Recorder) *LocalAPIHandler {
	env := func(k, def string) string {
		if v := strings.TrimSpace(os.Getenv(k)); v != "" {
			return v
		}
		return def
	}
	return &LocalAPIHandler{
		billing:     b,
		recorder:    rec,
		client:      &http.Client{Timeout: 10 * time.Minute},
		simplexURL:  strings.TrimRight(env("SIMPLEXGEN_API_URL", "http://127.0.0.1:8585"), "/"),
		simplexKey:  env("SIMPLEXGEN_API_KEY", ""),
		modeldURL:   strings.TrimRight(env("MODELD_URL", "http://127.0.0.1:4360"), "/"),
		modeldToken: env("MODELD_TOKEN", ""),
	}
}

func (h *LocalAPIHandler) MeshEnabled() bool { return h.simplexKey != "" }
func (h *LocalAPIHandler) MojoEnabled() bool { return h.modeldToken != "" }

// HandleCatalog lists the mesh ops and Mojo model APIs with prices (public).
func (h *LocalAPIHandler) HandleCatalog(ctx *fasthttp.RequestCtx) {
	ctx.Response.Header.Set("Cache-Control", "public, max-age=300")
	writeJSON(ctx, 200, map[string]any{
		"mesh": map[string]any{"enabled": h.MeshEnabled(), "endpoint": "POST /v1/3d/mesh/{op}", "backend": "simplexgen", "ops": meshOps},
		"mojo": map[string]any{"enabled": h.MojoEnabled(), "backend": "modeld", "apis": mojoAPIs},
	})
}

func localCaller(ctx *fasthttp.RequestCtx) (userID, apiKeyID string) {
	userID, _ = ctx.UserValue(middleware.CtxKeyUserID).(string)
	if k, ok := ctx.UserValue(middleware.CtxKeyAPIKey).(*model.APIKey); ok && k != nil {
		apiKeyID = k.ID
	}
	return
}

func (h *LocalAPIHandler) precheck(ctx *fasthttp.RequestCtx, userID string, cost int64) bool {
	if h.billing == nil {
		return true
	}
	if err := h.billing.PreCheckFixed(ctx, userID, cost); err != nil {
		writeError(ctx, 402, "billing_error", "Insufficient credits. Add credits at https://openpaths.io/account to continue.")
		return false
	}
	return true
}

func (h *LocalAPIHandler) settle(ctx *fasthttp.RequestCtx, userID, apiKeyID, modelID, provider string, cost int64, latency time.Duration, desc string) error {
	if h.billing != nil {
		if err := h.billing.DeductFixed(ctx, userID, modelID, cost, desc, ""); err != nil {
			return err
		}
	}
	if h.recorder != nil {
		app := requestAppAttribution(ctx)
		h.recorder.RecordSuccessWithApp(userID, apiKeyID, modelID, provider, 0, 1, int(latency.Milliseconds()), 0, cost, false, app.ID, app.URL, app.Title, app.Categories)
	}
	return nil
}

func (h *LocalAPIHandler) recordErr(ctx *fasthttp.RequestCtx, userID, apiKeyID, modelID, provider string, latency time.Duration, status int, msg string) {
	if h.recorder == nil {
		return
	}
	app := requestAppAttribution(ctx)
	h.recorder.RecordErrorWithApp(userID, apiKeyID, modelID, provider, int(latency.Milliseconds()), status, msg, false, app.ID, app.URL, app.Title, app.Categories)
}

func upstreamError(body []byte) string {
	var e struct {
		Error any `json:"error"`
	}
	if json.Unmarshal(body, &e) == nil && e.Error != nil {
		switch v := e.Error.(type) {
		case string:
			return v
		case map[string]any:
			if m, ok := v["message"].(string); ok {
				return m
			}
		}
	}
	s := strings.TrimSpace(string(body))
	if len(s) > 300 {
		s = s[:300]
	}
	return s
}

// HandleMesh serves POST /v1/3d/mesh/{op}.
func (h *LocalAPIHandler) HandleMesh(ctx *fasthttp.RequestCtx) {
	opID, _ := ctx.UserValue("op").(string)
	op, ok := meshOpByID[opID]
	if !ok {
		ids := make([]string, 0, len(meshOps))
		for _, o := range meshOps {
			ids = append(ids, o.ID)
		}
		writeError(ctx, 404, "invalid_request", fmt.Sprintf("unknown mesh op %q; one of: %s", opID, strings.Join(ids, ", ")))
		return
	}
	if !h.MeshEnabled() {
		writeError(ctx, 503, "service_unavailable", "mesh processing is not enabled on this deployment")
		return
	}
	var body map[string]any
	if err := json.Unmarshal(ctx.PostBody(), &body); err != nil || body == nil {
		writeError(ctx, 400, "invalid_request", "body must be a JSON object")
		return
	}
	modelURL, _ := body["model_url"].(string)
	if !isPublicHTTPURL(modelURL) {
		writeError(ctx, 400, "invalid_request", "model_url must be a public http(s) URL to a .glb, .obj, .stl or .ply file")
		return
	}
	payload := map[string]any{"model_url": modelURL}
	for _, k := range op.Params {
		if v, ok := body[k]; ok {
			payload[k] = v
		}
	}
	if op.blenderOp != "" {
		payload["blender_op"] = op.blenderOp
		if _, ok := payload["params"]; !ok {
			payload["params"] = map[string]any{}
		}
	}
	userID, apiKeyID := localCaller(ctx)
	modelID := "simplexgen/mesh-" + op.ID
	cost := op.costUnits()
	if !h.precheck(ctx, userID, cost) {
		return
	}
	raw, _ := json.Marshal(payload)
	start := time.Now()
	status, respBody, _, err := h.do(ctx, h.simplexURL+"/api/v1/mesh/"+op.upstream, "application/json", raw, map[string]string{"Authorization": "Bearer " + h.simplexKey})
	latency := time.Since(start)
	if err != nil {
		log.Printf("localapis: simplexgen %s: %v", op.ID, err)
		h.recordErr(ctx, userID, apiKeyID, modelID, "simplexgen", latency, 502, err.Error())
		writeError(ctx, 502, "provider_error", "mesh backend unavailable")
		return
	}
	if status != 200 {
		msg := upstreamError(respBody)
		h.recordErr(ctx, userID, apiKeyID, modelID, "simplexgen", latency, status, msg)
		switch {
		case status == 400 || status == 413 || status == 422:
			writeError(ctx, 400, "invalid_request", msg)
		case status == 401 || status == 402 || status == 403:
			log.Printf("localapis: simplexgen service account rejected (%d): %s", status, msg)
			writeError(ctx, 503, "service_unavailable", "mesh backend temporarily unavailable")
		case status == 501:
			writeError(ctx, 503, "service_unavailable", msg)
		default:
			writeError(ctx, 502, "provider_error", msg)
		}
		return
	}
	var up map[string]any
	if err := json.Unmarshal(respBody, &up); err != nil {
		writeError(ctx, 502, "provider_error", "invalid mesh backend response")
		return
	}
	if err := h.settle(ctx, userID, apiKeyID, modelID, "simplexgen", cost, latency, "mesh "+op.ID); err != nil {
		writeError(ctx, 402, "billing_error", "Insufficient credits. Add credits at https://openpaths.io/account to continue.")
		return
	}
	out := map[string]any{"object": "mesh.operation", "op": op.ID, "model": modelID, "cost_usd": op.PriceUSD, "latency_ms": latency.Milliseconds()}
	for _, k := range []string{"model_url", "message", "stats", "blender", "details"} {
		if v, ok := up[k]; ok && v != nil && v != "" {
			out[k] = v
		}
	}
	if op.ID == "info" {
		delete(out, "model_url")
	}
	writeJSON(ctx, 200, out)
}

func (h *LocalAPIHandler) do(ctx context.Context, url, contentType string, body []byte, headers map[string]string) (int, []byte, http.Header, error) {
	req, err := http.NewRequestWithContext(context.WithoutCancel(ctx), http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return 0, nil, nil, err
	}
	req.Header.Set("Content-Type", contentType)
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := h.client.Do(req)
	if err != nil {
		return 0, nil, nil, err
	}
	defer resp.Body.Close()
	b, err := io.ReadAll(io.LimitReader(resp.Body, 64<<20))
	return resp.StatusCode, b, resp.Header, err
}

// parseMojoUnits parses "k=v,k2=v2" from X-Mojo-Units.
func parseMojoUnits(s string) map[string]float64 {
	out := map[string]float64{}
	for _, part := range strings.Split(s, ",") {
		k, v, ok := strings.Cut(strings.TrimSpace(part), "=")
		if !ok {
			continue
		}
		if f, err := strconv.ParseFloat(v, 64); err == nil && f >= 0 {
			out[k] = f
		}
	}
	return out
}

func (h *LocalAPIHandler) serveMojo(ctx *fasthttp.RequestCtx, api MojoAPI, contentType string, body []byte) {
	if !h.MojoEnabled() {
		writeError(ctx, 503, "service_unavailable", api.Model+" is not enabled on this deployment")
		return
	}
	userID, apiKeyID := localCaller(ctx)
	modelID := "mojo/" + api.Model
	if !h.precheck(ctx, userID, api.costFromMeter(0)) {
		return
	}
	tenant := "openpaths-" + userID
	start := time.Now()
	status, respBody, hdr, err := h.do(ctx, h.modeldURL+api.path, contentType, body, map[string]string{
		"X-Mojo-Token": h.modeldToken, "X-Mojo-Business": api.business, "X-Mojo-Tenant": tenant,
	})
	latency := time.Since(start)
	if err != nil {
		log.Printf("localapis: modeld %s: %v", api.ID, err)
		h.recordErr(ctx, userID, apiKeyID, modelID, "modeld", latency, 502, err.Error())
		writeError(ctx, 502, "provider_error", "model backend unavailable")
		return
	}
	if status != 200 {
		msg := upstreamError(respBody)
		h.recordErr(ctx, userID, apiKeyID, modelID, "modeld", latency, status, msg)
		switch {
		case status == 400 || status == 413:
			writeError(ctx, status, "invalid_request", msg)
		case status == 429:
			ctx.Response.Header.Set("Retry-After", "1")
			writeError(ctx, 429, "rate_limit_exceeded", msg)
		case status == 401:
			log.Printf("localapis: modeld rejected service token")
			writeError(ctx, 503, "service_unavailable", "model backend temporarily unavailable")
		default:
			writeError(ctx, 502, "provider_error", msg)
		}
		return
	}
	units := parseMojoUnits(hdr.Get("X-Mojo-Units"))
	cost := api.costFromMeter(units[api.meter])
	if err := h.settle(ctx, userID, apiKeyID, modelID, "modeld", cost, latency, fmt.Sprintf("%s %s=%.6g", api.ID, api.meter, units[api.meter])); err != nil {
		writeError(ctx, 402, "billing_error", "Insufficient credits. Add credits at https://openpaths.io/account to continue.")
		return
	}
	var out map[string]any
	if json.Unmarshal(respBody, &out) != nil || out == nil {
		writeError(ctx, 502, "provider_error", "invalid model backend response")
		return
	}
	out["model"] = api.Model
	out["cost_usd"] = float64(cost) / 10000
	ctx.Response.Header.Set("X-OpenPaths-Cost-USD", strconv.FormatFloat(float64(cost)/10000, 'f', 6, 64))
	writeJSON(ctx, 200, out)
}

// HandleRerank serves POST /v1/rerank.
func (h *LocalAPIHandler) HandleRerank(ctx *fasthttp.RequestCtx) {
	var req map[string]any
	if json.Unmarshal(ctx.PostBody(), &req) != nil || req == nil {
		writeError(ctx, 400, "invalid_request", "body must be a JSON object with query and documents")
		return
	}
	if m, _ := req["model"].(string); m != "" && !strings.Contains(strings.ToLower(m), "minilm") && m != "rerank" {
		writeError(ctx, 400, "invalid_request", "model must be ms-marco-minilm-l6-v2 (the only rerank model)")
		return
	}
	delete(req, "model")
	b, _ := json.Marshal(req)
	h.serveMojo(ctx, mojoByID["rerank"], "application/json", b)
}

// HandleImageModeration serves POST /v1/moderations/image.
func (h *LocalAPIHandler) HandleImageModeration(ctx *fasthttp.RequestCtx) {
	h.serveMojo(ctx, mojoByID["moderate"], string(ctx.Request.Header.ContentType()), ctx.PostBody())
}

// WrapEmbeddings routes model e5-small-v2 to modeld and everything else to next.
func (h *LocalAPIHandler) WrapEmbeddings(next fasthttp.RequestHandler) fasthttp.RequestHandler {
	return func(ctx *fasthttp.RequestCtx) {
		var req map[string]any
		if json.Unmarshal(ctx.PostBody(), &req) != nil {
			next(ctx)
			return
		}
		m, _ := req["model"].(string)
		if mojoModelAliases[strings.ToLower(m)] != "embed" {
			next(ctx)
			return
		}
		delete(req, "model")
		delete(req, "encoding_format")
		b, _ := json.Marshal(req)
		h.serveMojo(ctx, mojoByID["embed"], "application/json", b)
	}
}

// WrapTranscriptions routes model whisper-tiny.en to modeld and everything else to next.
func (h *LocalAPIHandler) WrapTranscriptions(next fasthttp.RequestHandler) fasthttp.RequestHandler {
	return func(ctx *fasthttp.RequestCtx) {
		ct := string(ctx.Request.Header.ContentType())
		mt, params, _ := mime.ParseMediaType(ct)
		if mt != "multipart/form-data" || params["boundary"] == "" {
			next(ctx)
			return
		}
		form, err := multipart.NewReader(bytes.NewReader(ctx.PostBody()), params["boundary"]).ReadForm(64 << 20)
		if err != nil {
			next(ctx)
			return
		}
		defer form.RemoveAll()
		if v := form.Value["model"]; len(v) == 0 || mojoModelAliases[strings.ToLower(strings.TrimSpace(v[0]))] != "transcribe" {
			next(ctx)
			return
		}
		files := form.File["file"]
		if len(files) == 0 {
			writeError(ctx, 400, "invalid_request", `multipart field "file" is required`)
			return
		}
		f, err := files[0].Open()
		if err != nil {
			writeError(ctx, 400, "invalid_request", "cannot read file")
			return
		}
		data, _ := io.ReadAll(f)
		f.Close()
		var buf bytes.Buffer
		mw := multipart.NewWriter(&buf)
		fw, _ := mw.CreateFormFile("file", files[0].Filename)
		fw.Write(data)
		mw.Close()
		h.serveMojo(ctx, mojoByID["transcribe"], mw.FormDataContentType(), buf.Bytes())
	}
}
