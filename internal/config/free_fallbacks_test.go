package config

import (
	"os"
	"testing"

	"github.com/openpaths/openpaths/internal/model"
	"gopkg.in/yaml.v3"
)

func TestFreeModelsNeverFallBackToPaid(t *testing.T) {
	data, err := os.ReadFile("../../config.yaml")
	if err != nil {
		t.Fatal(err)
	}
	var raw Config
	if err := yaml.Unmarshal([]byte(os.ExpandEnv(string(data))), &raw); err != nil {
		t.Fatal(err)
	}
	free := map[string]bool{}
	for i := range raw.Models {
		free[raw.Models[i].ID] = alwaysFreeFallback(&raw.Models[i])
	}
	for i := range raw.Models {
		m := &raw.Models[i]
		if !modelIsFree(m) {
			continue
		}
		for _, f := range m.FallbackModels {
			if !free[f] {
				t.Errorf("%s -> %s", m.ID, f)
			}
		}
	}
}

func TestDropPaidFallbacks(t *testing.T) {
	c := &Config{}
	promo := mk("promo", 0)
	promo.ScheduledTokenPricing = &model.ScheduledTokenPricing{EffectiveAt: "2030-01-01T00:00:00Z", OffPeakInputPricePer1M: 1}
	c.Models = append(c.Models, mk("a", 0, "b", "c", "gone", "promo"), mk("b", 0), mk("c", 1), promo)
	c.dropPaidFallbacksFromFree()
	if got := c.Models[0].FallbackModels; len(got) != 1 || got[0] != "b" {
		t.Fatalf("got %v", got)
	}
}
