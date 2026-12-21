package config

import (
	"path/filepath"
	"testing"
)

func TestGemini4CarbonDirectWithOpenRouterFallback(t *testing.T) {
	cfg, err := Load(filepath.Join("..", "..", "config.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	by := map[string]int{}
	for i, m := range cfg.Models {
		by[m.ID] = i
	}
	m := cfg.Models[by["gemini-4-carbon"]]
	if m.Provider != "google" || m.InputPricePer1M != 4 || m.OutputPricePer1M != 20 || len(m.FallbackModels) != 1 {
		t.Fatalf("carbon = %+v", m)
	}
	f := cfg.Models[by["or/gemini-4-carbon"]]
	if f.ProviderModelID != "google/gemini-4-carbon" || f.InputPricePer1M < 4 {
		t.Fatalf("fallback = %+v", f)
	}
}

func TestGemini4ArgonDirectWithOpenRouterFallback(t *testing.T) {
	cfg, err := Load(filepath.Join("..", "..", "config.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	by := map[string]int{}
	for i, m := range cfg.Models {
		by[m.ID] = i
	}
	d, ok := by["gemini-4-argon"]
	if !ok {
		t.Fatal("gemini-4-argon missing")
	}
	m := cfg.Models[d]
	if m.Provider != "google" || m.ProviderModelID != "gemini-4-argon" {
		t.Errorf("route = %s/%s", m.Provider, m.ProviderModelID)
	}
	// openrouter.ai endpoints google/gemini-4-argon [google-vertex/global], 2026-12-21.
	if m.InputPricePer1M != 4 || m.OutputPricePer1M != 20 || m.InputCacheHitPricePer1M != 0.2 {
		t.Errorf("price = %v/%v/%v", m.InputPricePer1M, m.InputCacheHitPricePer1M, m.OutputPricePer1M)
	}
	if len(m.FallbackModels) != 1 || m.FallbackModels[0] != "or/gemini-4-argon" {
		t.Fatalf("fallback = %v", m.FallbackModels)
	}
	f := cfg.Models[by["or/gemini-4-argon"]]
	if f.Provider != "openrouter" || f.ProviderModelID != "google/gemini-4-argon" {
		t.Errorf("fallback route = %s/%s", f.Provider, f.ProviderModelID)
	}
	// The OpenRouter lane bills its own rate plus OpenRouter's fee, never below the primary.
	if f.InputPricePer1M < m.InputPricePer1M || f.OutputPricePer1M < m.OutputPricePer1M {
		t.Error("fallback price undercuts the primary")
	}
}
