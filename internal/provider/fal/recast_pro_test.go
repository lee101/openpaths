package fal

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/openpaths/openpaths/internal/model"
)

func TestRecastProInputValidation(t *testing.T) {
	keep := true
	body, err := recastProInput(&model.VideoGenerationRequest{
		Model:              recastProModelID,
		VideoURL:           "https://example.com/src.mp4",
		ReferenceImageURLs: []string{"https://example.com/person.jpg"},
		Resolution:         "1080p",
		KeepOriginalOutfit: &keep,
		Prompt:             "Keep natural studio lighting",
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if body["video_url"] != "https://example.com/src.mp4" || body["resolution"] != "1080p" || body["keep_original_outfit"] != true {
		t.Fatalf("unexpected body: %+v", body)
	}

	// Missing video_url fails
	if _, err := recastProInput(&model.VideoGenerationRequest{
		Model:              recastProModelID,
		ReferenceImageURLs: []string{"https://example.com/p.jpg"},
	}); err == nil {
		t.Fatal("expected error for missing video_url")
	}

	// Too many reference images (>2) fails
	if _, err := recastProInput(&model.VideoGenerationRequest{
		Model:              recastProModelID,
		VideoURL:           "https://example.com/src.mp4",
		ReferenceImageURLs: []string{"https://a.jpg", "https://b.jpg", "https://c.jpg"},
	}); err == nil {
		t.Fatal("expected error for >2 reference images")
	}
}

func TestRecastProGenerateVideoQueueRoundTrip(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/fal-ai/recast-pro":
			_ = json.NewEncoder(w).Encode(map[string]any{"request_id": "req_rp1"})
		case "/fal-ai/recast-pro/requests/req_rp1/status":
			_ = json.NewEncoder(w).Encode(map[string]any{"status": "COMPLETED"})
		case "/fal-ai/recast-pro/requests/req_rp1":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"video": map[string]any{"url": "https://fal.media/recast-pro-out.mp4"},
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	p := New("test-key")
	p.baseURL = srv.URL

	resp, err := p.GenerateVideo(context.Background(), &model.VideoGenerationRequest{
		Model:              recastProModelID,
		VideoURL:           "https://example.com/src.mp4",
		ReferenceImageURLs: []string{"https://example.com/person.jpg"},
		Resolution:         "720p",
	})
	if err != nil {
		t.Fatalf("GenerateVideo failed: %v", err)
	}
	if resp.VideoURL != "https://fal.media/recast-pro-out.mp4" {
		t.Fatalf("unexpected response: %+v", resp)
	}
}
