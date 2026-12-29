package config

import (
	"path/filepath"
	"testing"

	"github.com/openpaths/openpaths/internal/model"
)

func TestClaudeFable51Catalog(t *testing.T) {
	cfg, err := Load(filepath.Join("..", "..", "config.yaml"))
	if err != nil {
		t.Fatal(err)
	}

	models := make(map[string]*model.ModelConfig)
	for _, m := range cfg.Models {
		m := m
		models[m.ID] = &m
	}

	for _, id := range []string{"claude-fable-latest", "claude-fable-5-1"} {
		m, ok := models[id]
		if !ok {
			t.Fatalf("%s missing from config.yaml", id)
		}
		if m.Provider != "anthropic" || m.ProviderModelID != "claude-fable-5-1" {
			t.Errorf("%s route = %s/%s, want anthropic/claude-fable-5-1", id, m.Provider, m.ProviderModelID)
		}
		if m.InputPricePer1M != 10 || m.OutputPricePer1M != 50 {
			t.Errorf("%s pricing = %v/%v, want 10/50", id, m.InputPricePer1M, m.OutputPricePer1M)
		}
		if m.ContextWindow != 1_000_000 {
			t.Errorf("%s context window = %d, want 1000000", id, m.ContextWindow)
		}
		if len(m.FallbackModels) != 0 || len(m.FallbackProviders) != 0 {
			t.Errorf("%s must stay direct, got fallback models %v, providers %v", id, m.FallbackModels, m.FallbackProviders)
		}
	}

	lane := models["or/claude-fable"]
	if lane == nil {
		t.Fatal("or/claude-fable missing from config.yaml")
	}
	if lane.Provider != "openrouter" || lane.ProviderModelID != "anthropic/claude-fable-5.1" {
		t.Errorf("OpenRouter route = %s/%s, want openrouter/anthropic/claude-fable-5.1", lane.Provider, lane.ProviderModelID)
	}
	if lane.InputPricePer1M != 10.55 || lane.InputCacheHitPricePer1M != 0.2638 || lane.OutputPricePer1M != 52.75 {
		t.Errorf("or/claude-fable pricing = %v/%v/%v, want 10.55/0.2638/52.75", lane.InputPricePer1M, lane.InputCacheHitPricePer1M, lane.OutputPricePer1M)
	}
}
