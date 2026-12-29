package config

import "testing"

func TestGemini4DirectAndOpenRouterLanes(t *testing.T) {
	models := loadAuditConfig(t)
	for _, tc := range []struct {
		id             string
		in, cache, out float64
	}{
		{"gemini-4-carbon", 4, 0.40, 20},
		{"gemini-4-argon", 2, 0.10, 10},
	} {
		t.Run(tc.id, func(t *testing.T) {
			m := models[tc.id]
			if m == nil || m.ID != tc.id || m.Provider != "google" || m.ProviderModelID != tc.id {
				t.Fatalf("want direct Google route for %s, got %+v", tc.id, m)
			}
			if m.InputPricePer1M != tc.in || m.InputCacheHitPricePer1M != tc.cache || m.OutputPricePer1M != tc.out {
				t.Errorf("price = %v/%v/%v, want %v/%v/%v", m.InputPricePer1M, m.InputCacheHitPricePer1M, m.OutputPricePer1M, tc.in, tc.cache, tc.out)
			}
			if len(m.FallbackModels) != 0 || len(m.FallbackProviders) != 0 {
				t.Errorf("must stay direct, got fallback models %v, providers %v", m.FallbackModels, m.FallbackProviders)
			}

			id := "or/" + tc.id
			lane := models[id]
			if lane == nil || lane.ID != id || lane.Provider != "openrouter" || lane.ProviderModelID != "google/"+tc.id {
				t.Fatalf("want independent OpenRouter route for %s, got %+v", id, lane)
			}
			if lane.InputPricePer1M < tc.in || lane.InputCacheHitPricePer1M < tc.cache || lane.OutputPricePer1M < tc.out {
				t.Error("OpenRouter price undercuts the direct route")
			}
		})
	}
}
