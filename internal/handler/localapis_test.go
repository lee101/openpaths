package handler

import (
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/valyala/fasthttp"

	"github.com/openpaths/openpaths/internal/middleware"
)

func newLocalTestHandler(upstream string) *LocalAPIHandler {
	h := NewLocalAPIHandler(nil, nil)
	h.simplexURL, h.simplexKey = upstream, "sk-test"
	h.modeldURL, h.modeldToken = upstream, "tok"
	return h
}

func localCtx(body []byte, contentType string) *fasthttp.RequestCtx {
	ctx := &fasthttp.RequestCtx{}
	ctx.Request.Header.SetMethod("POST")
	ctx.Request.Header.SetContentType(contentType)
	ctx.Request.SetBody(body)
	ctx.SetUserValue(middleware.CtxKeyUserID, "u1")
	return ctx
}

func TestMeshBlenderOpMapsToSimplexgen(t *testing.T) {
	var gotPath, gotAuth string
	var got map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath, gotAuth = r.URL.Path, r.Header.Get("Authorization")
		json.NewDecoder(r.Body).Decode(&got)
		w.Write([]byte(`{"op":"blender","model_url":"https://simplexgen.com/out.glb","message":"ok","credits_charged":1,"credits_remaining":99}`))
	}))
	defer srv.Close()
	h := newLocalTestHandler(srv.URL)
	ctx := localCtx([]byte(`{"model_url":"https://example.com/a.glb","params":{"iterations":3},"evil":1}`), "application/json")
	ctx.SetUserValue("op", "smooth")
	h.HandleMesh(ctx)
	if ctx.Response.StatusCode() != 200 {
		t.Fatalf("status %d %s", ctx.Response.StatusCode(), ctx.Response.Body())
	}
	if gotPath != "/api/v1/mesh/blender" || gotAuth != "Bearer sk-test" || got["blender_op"] != "smooth" || got["evil"] != nil {
		t.Fatalf("upstream path=%s auth=%s body=%v", gotPath, gotAuth, got)
	}
	var out map[string]any
	json.Unmarshal(ctx.Response.Body(), &out)
	if out["model_url"] != "https://simplexgen.com/out.glb" || out["credits_remaining"] != nil || out["cost_usd"].(float64) != 0.02 {
		t.Fatalf("response %v", out)
	}
}

func TestMeshRejectsUnknownOpAndBadURL(t *testing.T) {
	h := newLocalTestHandler("http://127.0.0.1:1")
	ctx := localCtx([]byte(`{}`), "application/json")
	ctx.SetUserValue("op", "nope")
	h.HandleMesh(ctx)
	if ctx.Response.StatusCode() != 404 {
		t.Fatalf("unknown op status %d", ctx.Response.StatusCode())
	}
	ctx = localCtx([]byte(`{"model_url":"file:///etc/passwd"}`), "application/json")
	ctx.SetUserValue("op", "simplify")
	h.HandleMesh(ctx)
	if ctx.Response.StatusCode() != 400 {
		t.Fatalf("bad url status %d", ctx.Response.StatusCode())
	}
}

func TestMeshUpstreamAuthFailureIs503(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(402)
		w.Write([]byte(`{"error":"insufficient credits","credits_remaining":0}`))
	}))
	defer srv.Close()
	h := newLocalTestHandler(srv.URL)
	ctx := localCtx([]byte(`{"model_url":"https://example.com/a.glb"}`), "application/json")
	ctx.SetUserValue("op", "simplify")
	h.HandleMesh(ctx)
	if ctx.Response.StatusCode() != 503 || strings.Contains(string(ctx.Response.Body()), "credits_remaining") {
		t.Fatalf("status %d %s", ctx.Response.StatusCode(), ctx.Response.Body())
	}
}

func TestMeshDisabledWithoutKey(t *testing.T) {
	h := NewLocalAPIHandler(nil, nil)
	h.simplexKey = ""
	ctx := localCtx([]byte(`{"model_url":"https://example.com/a.glb"}`), "application/json")
	ctx.SetUserValue("op", "simplify")
	h.HandleMesh(ctx)
	if ctx.Response.StatusCode() != 503 {
		t.Fatalf("status %d", ctx.Response.StatusCode())
	}
}

func TestMojoCostFromMeter(t *testing.T) {
	cases := []struct {
		id   string
		v    float64
		want int64
	}{
		{"embed", 1000, 200},    // 1M tokens = $0.02
		{"embed", 0.01, 1},      // minimum $0.0001
		{"rerank", 1, 100},      // 1k pairs = $0.01
		{"moderate", 3, 30},     // 3 images = $0.003
		{"transcribe", 10, 300}, // 10 min = $0.03
	}
	for _, c := range cases {
		if got := mojoByID[c.id].costFromMeter(c.v); got != c.want {
			t.Fatalf("%s(%v)=%d want %d", c.id, c.v, got, c.want)
		}
	}
}

func TestRerankForwardsTenantAndBills(t *testing.T) {
	var hdr http.Header
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hdr = r.Header.Clone()
		w.Header().Set("X-Mojo-Units", "model.rerank.pairs=0.002")
		w.Write([]byte(`{"model":"ms-marco-MiniLM-L6-v2","results":[{"index":0,"relevance_score":5.1}]}`))
	}))
	defer srv.Close()
	h := newLocalTestHandler(srv.URL)
	ctx := localCtx([]byte(`{"query":"q","documents":["a","b"]}`), "application/json")
	h.HandleRerank(ctx)
	if ctx.Response.StatusCode() != 200 {
		t.Fatalf("status %d %s", ctx.Response.StatusCode(), ctx.Response.Body())
	}
	if hdr.Get("X-Mojo-Business") != "rerank" || hdr.Get("X-Mojo-Tenant") != "openpaths-u1" || hdr.Get("X-Mojo-Token") != "tok" {
		t.Fatalf("headers %v", hdr)
	}
	if string(ctx.Response.Header.Peek("X-OpenPaths-Cost-USD")) != "0.000100" {
		t.Fatalf("cost header %s", ctx.Response.Header.Peek("X-OpenPaths-Cost-USD"))
	}
}

func TestWrapEmbeddingsRoutesOnlyE5(t *testing.T) {
	called := false
	next := func(ctx *fasthttp.RequestCtx) { called = true }
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		if bytes.Contains(b, []byte(`"model"`)) {
			w.WriteHeader(400)
			return
		}
		w.Header().Set("X-Mojo-Units", "model.embed.tokens=0.005")
		w.Write([]byte(`{"object":"list","data":[{"embedding":[0.1]}]}`))
	}))
	defer srv.Close()
	h := newLocalTestHandler(srv.URL)
	wrapped := h.WrapEmbeddings(next)
	ctx := localCtx([]byte(`{"model":"text-embedding-3-small","input":"x"}`), "application/json")
	wrapped(ctx)
	if !called {
		t.Fatal("non-e5 model should fall through")
	}
	called = false
	ctx = localCtx([]byte(`{"model":"e5-small-v2","input":"x"}`), "application/json")
	wrapped(ctx)
	if called || ctx.Response.StatusCode() != 200 {
		t.Fatalf("e5 not routed: called=%v status=%d %s", called, ctx.Response.StatusCode(), ctx.Response.Body())
	}
}

func TestWrapTranscriptionsRoutesWhisperTiny(t *testing.T) {
	called := false
	next := func(ctx *fasthttp.RequestCtx) { called = true }
	var gotFile []byte
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f, _, err := r.FormFile("file")
		if err == nil {
			gotFile, _ = io.ReadAll(f)
		}
		w.Header().Set("X-Mojo-Units", "model.transcribe.minutes=0.5")
		w.Write([]byte(`{"text":"hello"}`))
	}))
	defer srv.Close()
	h := newLocalTestHandler(srv.URL)
	build := func(modelName string) *fasthttp.RequestCtx {
		var buf bytes.Buffer
		mw := multipart.NewWriter(&buf)
		mw.WriteField("model", modelName)
		fw, _ := mw.CreateFormFile("file", "a.wav")
		fw.Write([]byte("RIFFDATA"))
		mw.Close()
		return localCtx(buf.Bytes(), mw.FormDataContentType())
	}
	h.WrapTranscriptions(next)(build("whisper-1"))
	if !called {
		t.Fatal("whisper-1 should fall through")
	}
	called = false
	ctx := build("whisper-tiny.en")
	h.WrapTranscriptions(next)(ctx)
	if called || ctx.Response.StatusCode() != 200 || string(gotFile) != "RIFFDATA" {
		t.Fatalf("called=%v status=%d file=%q", called, ctx.Response.StatusCode(), gotFile)
	}
}
