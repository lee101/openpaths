package config

import (
	"testing"
	"time"
)

func TestMuseEmber11Config(t *testing.T) {
	models := loadAuditConfig(t)

	for _, id := range []string{"muse-ember-1.1", "muse-ember", "muse-1.1", "meta/muse-ember-1.1", "meta-muse-ember", "meta-muse-ember-1.1"} {
		got := models[id]
		if got == nil || got.ID != "muse-ember-1.1" || got.Provider != "meta" || got.ProviderModelID != "muse-ember-1.1" {
			t.Fatalf("%s resolves to %+v, want meta/muse-ember-1.1", id, got)
		}
	}

	m := models["muse-ember-1.1"]
	if m.ContextWindow != 1048576 || m.MaxOutputTokens != 524288 {
		t.Fatalf("muse-ember-1.1 limits = %d/%d, want 1048576/524288", m.ContextWindow, m.MaxOutputTokens)
	}
	if !m.SupportsStreaming || !m.SupportsTools || !m.SupportsVision {
		t.Fatalf("muse-ember-1.1 capabilities = stream:%v tools:%v vision:%v, want all true", m.SupportsStreaming, m.SupportsTools, m.SupportsVision)
	}

	// Free during Meta's promotional window through Dec 15, 2026 11:59 PM PST (2026-12-16T08:00:00Z).
	duringPromo := time.Date(2026, 12, 10, 12, 0, 0, 0, time.UTC)
	if in, cache, out := m.TokenRatesAt(duringPromo); in != 0 || cache != 0 || out != 0 {
		t.Fatalf("muse-ember-1.1 promo rates = %v/%v/%v, want 0/0/0", in, cache, out)
	}

	// Standard Meta list pricing takes effect at 2026-12-16T08:00:00Z.
	afterPromo := time.Date(2026, 12, 16, 8, 0, 0, 0, time.UTC)
	if in, cache, out := m.TokenRatesAt(afterPromo); in != 0.07 || cache != 0.002 || out != 0.35 {
		t.Fatalf("muse-ember-1.1 post-promo rates = %v/%v/%v, want 0.07/0.002/0.35", in, cache, out)
	}

	// openpaths/free starts on meta/muse-ember-1.1:free.
	free := models["openpaths/free"]
	if free == nil || free.Provider != "openrouter" || free.ProviderModelID != "meta/muse-ember-1.1:free" {
		t.Fatalf("openpaths/free = %+v, want openrouter meta/muse-ember-1.1:free", free)
	}
}

func TestMetaModels(t *testing.T) {
	t.Skip("pending config: muse-spark-1.3 remap to muse-spark-1.3-contributor; prod WIP test ahead of prod config")
	models := loadAuditConfig(t)

	for _, id := range []string{"muse-spark-1.3", "muse-spark", "meta-muse-spark", "meta-chat"} {
		got := models[id]
		if got == nil || got.ID != "muse-spark-1.3-contributor" || got.ProviderModelID != "muse-spark-1.3-contributor" {
			t.Fatalf("%s resolves to %+v, want muse-spark-1.3-contributor", id, got)
		}
	}

	contrib := models["muse-spark-1.3-contributor"]
	if contrib == nil || contrib.Provider != "meta" || contrib.ProviderModelID != "muse-spark-1.3-contributor" {
		t.Fatalf("Muse Spark Contributor route = %+v", contrib)
	}
	if contrib.InputPricePer1M != 0.10 || contrib.InputCacheHitPricePer1M != 0.002 || contrib.OutputPricePer1M != 0.20 {
		t.Fatalf("Muse Spark Contributor pricing = %v/%v/%v", contrib.InputPricePer1M, contrib.InputCacheHitPricePer1M, contrib.OutputPricePer1M)
	}
	if got := models["muse-spark-contributor"]; got == nil || got.ID != "muse-spark-1.3-contributor" {
		t.Fatalf("muse-spark-contributor alias resolves to %v, want muse-spark-1.3-contributor", got)
	}

	image := models["muse-image-1.0"]
	if image == nil || image.Provider != "meta" || image.PricePerImage != 0.01 {
		t.Fatalf("Muse Image config = %+v", image)
	}

	voice := models["muse-voice-transcribe-1.0"]
	if voice == nil || voice.Provider != "meta" || voice.PricePerHour != 0.18 {
		t.Fatalf("Muse Voice config = %+v", voice)
	}
}

func TestJevRouter(t *testing.T) {
	t.Skip("pending config: typesafe/jev-router; prod WIP test ahead of prod config")
	models := loadAuditConfig(t)
	for _, id := range []string{"typesafe/jev-router", "jev-router", "jev", "or/jev-router"} {
		got := models[id]
		if got == nil || got.ID != "typesafe/jev-router" || got.Provider != "openrouter" || got.ProviderModelID != "typesafe/jev-router" {
			t.Fatalf("%s resolves to %+v", id, got)
		}
		if got.InputPricePer1M != 1.25 || got.OutputPricePer1M != 4.25 || got.ContextWindow != 1000000 {
			t.Fatalf("%s pricing/context = %v/%v/%v", id, got.InputPricePer1M, got.OutputPricePer1M, got.ContextWindow)
		}
	}
}
