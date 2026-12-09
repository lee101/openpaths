package fal

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/openpaths/openpaths/internal/model"
)

func TestHappyWanVideoInputRouting(t *testing.T) {
	// Text-to-video default
	ep, body, err := happyWanVideoInput(&model.VideoGenerationRequest{
		Model:    "alibaba/happy-wan/text-to-video",
		Prompt:   "Neon Tokyo rain",
		Duration: "12",
	})
	if err != nil {
		t.Fatalf("t2v error: %v", err)
	}
	if ep != "alibaba/happy-wan/text-to-video" {
		t.Fatalf("ep = %q", ep)
	}
	if body["duration"] != 12 || body["resolution"] != "720p" || body["audio"] != true || body["aspect_ratio"] != "adaptive" {
		t.Fatalf("unexpected t2v body: %+v", body)
	}

	// Image-to-video with start + end frame
	ep, body, err = happyWanVideoInput(&model.VideoGenerationRequest{
		Model:       "alibaba/happy-wan/text-to-video",
		Prompt:      "Smooth dolly",
		ImageURL:    "https://example.com/start.jpg",
		EndImageURL: "https://example.com/end.jpg",
		Resolution:  "1080p",
	})
	if err != nil {
		t.Fatalf("i2v error: %v", err)
	}
	if ep != "alibaba/happy-wan/image-to-video" {
		t.Fatalf("ep = %q", ep)
	}
	if body["start_image_url"] != "https://example.com/start.jpg" || body["end_image_url"] != "https://example.com/end.jpg" {
		t.Fatalf("unexpected i2v body: %+v", body)
	}

	// Reference-to-video
	ep, body, err = happyWanVideoInput(&model.VideoGenerationRequest{
		Model:              "alibaba/happy-wan/text-to-video",
		Prompt:             "Character walks in forest",
		ReferenceImageURLs: []string{"https://example.com/ref.jpg"},
		ReferenceAudioURLs: []string{"https://example.com/voice.mp3"},
	})
	if err != nil {
		t.Fatalf("r2v error: %v", err)
	}
	if ep != "alibaba/happy-wan/reference-to-video" {
		t.Fatalf("ep = %q", ep)
	}

	// Edit video
	ep, _, err = happyWanVideoInput(&model.VideoGenerationRequest{
		Model:    "alibaba/happy-wan/text-to-video",
		Prompt:   "Turn day into snowstorm",
		VideoURL: "https://example.com/clip.mp4",
	})
	if err != nil {
		t.Fatalf("edit error: %v", err)
	}
	if ep != "alibaba/happy-wan/edit-video" {
		t.Fatalf("ep = %q", ep)
	}

	// Extend video
	ep, body, err = happyWanVideoInput(&model.VideoGenerationRequest{
		Model:     "alibaba/happy-wan/text-to-video",
		Prompt:    "Continue walking into the cafe",
		VideoURL:  "https://example.com/clip.mp4",
		Operation: "extend",
		Duration:  "15",
	})
	if err != nil {
		t.Fatalf("extend error: %v", err)
	}
	if ep != "alibaba/happy-wan/extend-video" || body["duration"] != 15 {
		t.Fatalf("ep=%q body=%+v", ep, body)
	}

	// Duration > 45 rejected
	if _, _, err := happyWanVideoInput(&model.VideoGenerationRequest{
		Model:    "alibaba/happy-wan/text-to-video",
		Prompt:   "Too long",
		Duration: "60",
	}); err == nil {
		t.Fatal("expected error for duration > 45")
	}
}

func TestHappyWanGenerateVideoQueueRoundTrip(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/alibaba/happy-wan/text-to-video":
			_ = json.NewEncoder(w).Encode(map[string]any{"request_id": "req_hw1"})
		case "/alibaba/happy-wan/requests/req_hw1/status":
			_ = json.NewEncoder(w).Encode(map[string]any{"status": "COMPLETED"})
		case "/alibaba/happy-wan/requests/req_hw1":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"video":    map[string]any{"url": "https://fal.media/happywan.mp4"},
				"duration": 5.0,
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	p := New("test-key")
	p.baseURL = srv.URL

	resp, err := p.GenerateVideo(context.Background(), &model.VideoGenerationRequest{
		Model:       "alibaba/happy-wan/text-to-video",
		Prompt:      "Rain in Kyoto",
		Duration:    "5",
		Resolution:  "720p",
		AspectRatio: "16:9",
	})
	if err != nil {
		t.Fatalf("GenerateVideo failed: %v", err)
	}
	if resp.VideoURL != "https://fal.media/happywan.mp4" || resp.DurationSeconds != 5 {
		t.Fatalf("unexpected response: %+v", resp)
	}
}
