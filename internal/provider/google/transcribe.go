package google

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"sync"
	"time"

	"github.com/openpaths/openpaths/internal/model"
	"github.com/openpaths/openpaths/internal/provider"
)

const (
	defaultChirpProject  = "openpaths-498620"
	defaultChirpLocation = "us"
	defaultChirpModel    = "chirp_3"
)

var (
	gcpSpeechTokenMu    sync.Mutex
	gcpSpeechToken      string
	gcpSpeechTokenExpAt time.Time
)

func getGCPSpeechToken(ctx context.Context) (string, error) {
	if static := strings.TrimSpace(os.Getenv("GOOGLE_SPEECH_ACCESS_TOKEN")); static != "" {
		return static, nil
	}

	gcpSpeechTokenMu.Lock()
	if gcpSpeechToken != "" && time.Now().Before(gcpSpeechTokenExpAt) {
		tok := gcpSpeechToken
		gcpSpeechTokenMu.Unlock()
		return tok, nil
	}
	gcpSpeechTokenMu.Unlock()

	gcloudBin := strings.TrimSpace(os.Getenv("GCLOUD_BIN"))
	if gcloudBin == "" {
		if p, err := exec.LookPath("gcloud"); err == nil {
			gcloudBin = p
		} else {
			gcloudBin = "/nvme0n1-disk/code/google-cloud-sdk/bin/gcloud"
		}
	}

	cmdCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(cmdCtx, gcloudBin, "auth", "print-access-token")
	if os.Getenv("CLOUDSDK_CONFIG") == "" {
		cmd.Env = append(os.Environ(), "CLOUDSDK_CONFIG=/home/administrator/.config/gcloud")
	}
	out, err := cmd.Output()
	if err != nil {
		return "", fmt.Errorf("gcloud print-access-token failed: %w", err)
	}
	tok := strings.TrimSpace(string(out))
	if tok == "" {
		return "", fmt.Errorf("gcloud returned empty access token")
	}

	gcpSpeechTokenMu.Lock()
	gcpSpeechToken = tok
	gcpSpeechTokenExpAt = time.Now().Add(45 * time.Minute)
	gcpSpeechTokenMu.Unlock()
	return tok, nil
}

type chirpRecognizeRequest struct {
	Config  chirpRecognizeConfig `json:"config"`
	Content string               `json:"content"`
}

type chirpRecognizeConfig struct {
	AutoDecodingConfig map[string]any `json:"autoDecodingConfig"`
	LanguageCodes      []string       `json:"languageCodes"`
	Model              string         `json:"model"`
	Features           chirpFeatures  `json:"features"`
}

type chirpFeatures struct {
	EnableAutomaticPunctuation bool `json:"enableAutomaticPunctuation"`
}

type chirpRecognizeResponse struct {
	Results []struct {
		Alternatives []struct {
			Transcript string `json:"transcript"`
		} `json:"alternatives"`
	} `json:"results"`
}

// Transcribe implements provider.TranscriptionProvider using Google Cloud Speech-to-Text v2 (Chirp 3).
func (p *GoogleProvider) Transcribe(ctx context.Context, req *model.TranscriptionRequest) (*model.TranscriptionResponse, error) {
	if len(req.File) == 0 {
		return nil, &provider.ProviderError{
			Provider:   "google",
			StatusCode: http.StatusBadRequest,
			Message:    "audio file is empty",
		}
	}

	project := strings.TrimSpace(os.Getenv("GOOGLE_CLOUD_PROJECT"))
	if project == "" {
		project = defaultChirpProject
	}
	location := strings.TrimSpace(os.Getenv("GOOGLE_SPEECH_LOCATION"))
	if location == "" {
		location = defaultChirpLocation
	}

	chirpModel := defaultChirpModel
	if m := strings.TrimSpace(req.Model); m != "" && m != "auto" && m != "chirp-3" && m != "google/chirp-3" {
		chirpModel = strings.ReplaceAll(m, "-", "_")
	}

	langCode := normalizeChirpLanguage(req.Language)
	payload := chirpRecognizeRequest{
		Config: chirpRecognizeConfig{
			AutoDecodingConfig: map[string]any{},
			LanguageCodes:      []string{langCode},
			Model:              chirpModel,
			Features: chirpFeatures{
				EnableAutomaticPunctuation: true,
			},
		},
		Content: base64.StdEncoding.EncodeToString(req.File),
	}
	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("marshal chirp request: %w", err)
	}

	token, err := getGCPSpeechToken(ctx)
	if err != nil {
		return nil, &provider.ProviderError{
			Provider:   "google",
			StatusCode: http.StatusServiceUnavailable,
			Message:    err.Error(),
			Retryable:  true,
			Err:        err,
		}
	}

	endpoint := strings.TrimSpace(os.Getenv("GOOGLE_SPEECH_V2_ENDPOINT"))
	if endpoint == "" {
		endpoint = fmt.Sprintf(
			"https://%s-speech.googleapis.com/v2/projects/%s/locations/%s/recognizers/_:recognize",
			location, project, location,
		)
	}

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(bodyBytes))
	if err != nil {
		return nil, fmt.Errorf("create chirp request: %w", err)
	}
	httpReq.Header.Set("Authorization", "Bearer "+token)
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("x-goog-user-project", project)

	client := &http.Client{Timeout: 60 * time.Second}
	resp, err := client.Do(httpReq)
	if err != nil {
		return nil, &provider.ProviderError{
			Provider:   "google",
			StatusCode: http.StatusBadGateway,
			Message:    err.Error(),
			Retryable:  true,
			Err:        err,
		}
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("read chirp response: %w", err)
	}
	if resp.StatusCode != http.StatusOK {
		if resp.StatusCode == http.StatusUnauthorized {
			gcpSpeechTokenMu.Lock()
			gcpSpeechToken = ""
			gcpSpeechTokenMu.Unlock()
		}
		return nil, &provider.ProviderError{
			Provider:   "google",
			StatusCode: resp.StatusCode,
			Message:    string(respBody),
			Retryable:  resp.StatusCode >= 500 || resp.StatusCode == http.StatusTooManyRequests,
		}
	}

	var parsed chirpRecognizeResponse
	if err := json.Unmarshal(respBody, &parsed); err != nil {
		return nil, &provider.ProviderError{
			Provider:   "google",
			StatusCode: http.StatusBadGateway,
			Message:    "unmarshal chirp response: " + err.Error(),
			Err:        err,
		}
	}

	var parts []string
	for _, r := range parsed.Results {
		if len(r.Alternatives) > 0 {
			if t := strings.TrimSpace(r.Alternatives[0].Transcript); t != "" {
				parts = append(parts, t)
			}
		}
	}
	transcript := strings.TrimSpace(strings.Join(parts, " "))
	return &model.TranscriptionResponse{
		Text: transcript,
	}, nil
}

func normalizeChirpLanguage(lang string) string {
	lang = strings.TrimSpace(lang)
	if lang == "" || strings.EqualFold(lang, "auto") {
		return "en-US"
	}
	if strings.Contains(lang, "-") {
		return lang
	}
	switch strings.ToLower(lang) {
	case "en":
		return "en-US"
	case "es":
		return "es-ES"
	case "fr":
		return "fr-FR"
	case "de":
		return "de-DE"
	case "it":
		return "it-IT"
	case "pt":
		return "pt-BR"
	case "ja":
		return "ja-JP"
	case "ko":
		return "ko-KR"
	case "zh":
		return "cmn-Hans-CN"
	default:
		return "en-US"
	}
}
