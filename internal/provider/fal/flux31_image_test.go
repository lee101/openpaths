package fal

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/openpaths/openpaths/internal/model"
)

func TestFlux31ImageInputRoutingAndValidation(t *testing.T) {
	expand := true
	endpoint, body, err := flux31ImageInput(&model.ImageGenerationRequest{
		Model:                 "blackforestlabs/flux-3.1/text-to-image",
		Prompt:                "A ceramic mug on cedar wood",
		Resolution:            "2k",
		AspectRatio:           "16:9",
		OutputFormat:          "png",
		SafetyTolerance:       "3",
		EnablePromptExpansion: &expand,
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if endpoint != "blackforestlabs/flux-3.1/text-to-image" {
		t.Fatalf("endpoint = %q, want text-to-image", endpoint)
	}
	if body["resolution"] != "2k" || body["aspect_ratio"] != "16:9" || body["output_format"] != "png" || body["safety_tolerance"] != 3 || body["enable_prompt_expansion"] != true {
		t.Fatalf("unexpected body: %+v", body)
	}

	// Providing reference images routes to edit-image (fast variant preserved).
	endpoint, body, err = flux31ImageInput(&model.ImageGenerationRequest{
		Model:      "blackforestlabs/flux-3.1/fast/text-to-image",
		Prompt:     "Make it twilight",
		ImageURLs:  []string{"https://example.com/a.jpg", "https://example.com/b.jpg"},
		Resolution: "4k",
	})
	if err != nil {
		t.Fatalf("unexpected edit error: %v", err)
	}
	if endpoint != "blackforestlabs/flux-3.1/fast/edit-image" {
		t.Fatalf("endpoint = %q, want fast/edit-image", endpoint)
	}
	urls, ok := body["image_urls"].([]string)
	if !ok || len(urls) != 2 {
		t.Fatalf("expected 2 image_urls, got %#v", body["image_urls"])
	}

	// Invalid resolution rejected.
	if _, _, err := flux31ImageInput(&model.ImageGenerationRequest{
		Model:      "blackforestlabs/flux-3.1/text-to-image",
		Prompt:     "test",
		Resolution: "8k",
	}); err == nil {
		t.Fatal("expected error for invalid resolution")
	}
}

func TestFlux31GenerateImageQueueRoundTrip(t *testing.T) {
	var submittedPath string
	var submittedBody map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/blackforestlabs/flux-3.1/edit-image":
			submittedPath = r.URL.Path
			_ = json.NewDecoder(r.Body).Decode(&submittedBody)
			_ = json.NewEncoder(w).Encode(map[string]any{"request_id": "req_f31"})
		case "/blackforestlabs/flux-3.1/requests/req_f31/status":
			_ = json.NewEncoder(w).Encode(map[string]any{"status": "COMPLETED"})
		case "/blackforestlabs/flux-3.1/requests/req_f31":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"images": []map[string]any{{"url": "https://fal.media/flux31-out.jpg", "width": 1344, "height": 768}},
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	p := New("test-key")
	p.baseURL = srv.URL

	resp, err := p.GenerateImage(context.Background(), &model.ImageGenerationRequest{
		Model:       "blackforestlabs/flux-3.1/text-to-image",
		Prompt:      "Change sky to sunset",
		ImageURL:    "https://example.com/in.jpg",
		Resolution:  "1k",
		AspectRatio: "16:9",
	})
	if err != nil {
		t.Fatalf("GenerateImage failed: %v", err)
	}
	if submittedPath != "/blackforestlabs/flux-3.1/edit-image" {
		t.Fatalf("submittedPath = %q", submittedPath)
	}
	if len(resp.Data) != 1 || resp.Data[0].URL != "https://fal.media/flux31-out.jpg" {
		t.Fatalf("unexpected response: %+v", resp)
	}
}
