package google

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/openpaths/openpaths/internal/model"
)

func TestGoogleChirp3Transcribe(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer test-tok" {
			t.Errorf("unexpected auth header: %q", r.Header.Get("Authorization"))
		}
		if r.Header.Get("x-goog-user-project") != "test-proj" {
			t.Errorf("unexpected project header: %q", r.Header.Get("x-goog-user-project"))
		}
		var req chirpRecognizeRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Fatalf("decode req: %v", err)
		}
		if req.Config.Model != "chirp_3" {
			t.Errorf("got model %q, want chirp_3", req.Config.Model)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"results":[{"alternatives":[{"transcript":"hello from chirp 3"}]}]}`))
	}))
	defer srv.Close()

	t.Setenv("GOOGLE_SPEECH_ACCESS_TOKEN", "test-tok")
	t.Setenv("GOOGLE_CLOUD_PROJECT", "test-proj")
	t.Setenv("GOOGLE_SPEECH_V2_ENDPOINT", srv.URL)

	p := New("dummy", "")
	resp, err := p.Transcribe(context.Background(), &model.TranscriptionRequest{
		Model:    "chirp-3",
		File:     []byte("RIFF\x00\x00\x00\x00WAVE"),
		Filename: "test.wav",
		Language: "en",
	})
	if err != nil {
		t.Fatalf("Transcribe failed: %v", err)
	}
	if resp.Text != "hello from chirp 3" {
		t.Fatalf("got %q, want %q", resp.Text, "hello from chirp 3")
	}
}
