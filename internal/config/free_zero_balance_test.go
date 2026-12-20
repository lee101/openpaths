package config

import (
	"path/filepath"
	"testing"

	"github.com/openpaths/openpaths/internal/billing"
)

// Zero-balance accounts may call openpaths/free; that is only safe while every
// hop of its ladder is a $0 upstream free lane and no paid model qualifies.
func TestZeroBalanceFreeLaneCoversOnlyFreeModels(t *testing.T) {
	cfg, err := Load(filepath.Join("..", "..", "config.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	pt := billing.NewPricingTable(cfg.Models)
	for _, id := range []string{"openpaths/free", "free", "openpaths-free"} {
		if !pt.IsFreeChat(id) {
			t.Errorf("%s not treated as free", id)
		}
	}
	for i := range cfg.Models {
		m := &cfg.Models[i]
		if m.ID != "openpaths/free" {
			continue
		}
		for _, f := range m.FallbackModels {
			if !pt.IsFreeChat(f) {
				t.Errorf("free ladder hop %s not free", f)
			}
		}
	}
	for _, id := range []string{"openpaths/auto", "openpaths/auto-fast", "deepseek-v4-flash", "gpt-image-2", "unknown-model"} {
		if pt.IsFreeChat(id) {
			t.Errorf("%s must not bypass the balance check", id)
		}
	}
	n := 0
	for i := range cfg.Models {
		if pt.IsFreeChat(cfg.Models[i].ID) {
			n++
		}
	}
	t.Logf("%d free models callable at $0", n)
}
