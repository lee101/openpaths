package config

import (
	"path/filepath"
	"testing"
)

func TestFalDec2026ModelsConfigured(t *testing.T) {
	cfg, err := Load(filepath.Join("..", "..", "config.yaml"))
	if err != nil {
		t.Fatalf("load config.yaml: %v", err)
	}
	byID := map[string]bool{}
	for _, m := range cfg.Models {
		byID[m.ID] = true
		switch m.ID {
		case "flux-3.1-image":
			if m.Provider != "fal" || m.ProviderModelID != "blackforestlabs/flux-3.1/text-to-image" {
				t.Errorf("flux-3.1-image provider/model = %s/%s", m.Provider, m.ProviderModelID)
			}
			if m.PricePerImageByResolution["1k"] <= 0 || m.PricePerImageByResolution["2k"] <= 0 || m.PricePerImageByResolution["4k"] <= 0 {
				t.Errorf("flux-3.1-image missing resolution tiers: %+v", m.PricePerImageByResolution)
			}
		case "flux-3.1-fast":
			if m.Provider != "fal" || m.ProviderModelID != "blackforestlabs/flux-3.1/fast/text-to-image" {
				t.Errorf("flux-3.1-fast provider/model = %s/%s", m.Provider, m.ProviderModelID)
			}
			if m.PricePerImageByResolution["1k"] <= 0 || m.PricePerImageByResolution["2k"] <= 0 || m.PricePerImageByResolution["4k"] <= 0 {
				t.Errorf("flux-3.1-fast missing resolution tiers: %+v", m.PricePerImageByResolution)
			}
		case "happy-wan":
			if m.Provider != "fal" || m.ProviderModelID != "alibaba/happy-wan/text-to-video" {
				t.Errorf("happy-wan provider/model = %s/%s", m.Provider, m.ProviderModelID)
			}
			if m.PricePerSecondByResolution["480p"] <= 0 || m.PricePerSecondByResolution["720p"] <= 0 || m.PricePerSecondByResolution["1080p"] <= 0 {
				t.Errorf("happy-wan missing resolution tiers: %+v", m.PricePerSecondByResolution)
			}
		case "recast-pro":
			if m.Provider != "fal" || m.ProviderModelID != "fal-ai/recast-pro" {
				t.Errorf("recast-pro provider/model = %s/%s", m.Provider, m.ProviderModelID)
			}
			if m.PricePerSecondByResolution["480p"] <= 0 || m.PricePerSecondByResolution["720p"] <= 0 || m.PricePerSecondByResolution["1080p"] <= 0 {
				t.Errorf("recast-pro missing resolution tiers: %+v", m.PricePerSecondByResolution)
			}
		}
	}
	for _, want := range []string{"flux-3.1-image", "flux-3.1-fast", "happy-wan", "recast-pro"} {
		if !byID[want] {
			t.Errorf("missing %s in config.yaml", want)
		}
	}
}
