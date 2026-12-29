package billing

import (
	"testing"
	"time"

	"github.com/openpaths/openpaths/internal/model"
)

func TestPromotionBillingBoundary(t *testing.T) {
	end := time.Date(2026, 12, 16, 8, 0, 0, 0, time.UTC)
	pt := NewPricingTable([]model.ModelConfig{
		{ID: "promo", Aliases: []string{"alias"}, ScheduledTokenPricing: &model.ScheduledTokenPricing{
			EffectiveAt:            end.Format(time.RFC3339),
			OffPeakInputPricePer1M: 0.07, OffPeakInputCacheHitPer1M: 0.002, OffPeakOutputPricePer1M: 0.35,
		}},
		{ID: "free"},
		{ID: "now-free", InputPricePer1M: 1, ScheduledTokenPricing: &model.ScheduledTokenPricing{EffectiveAt: end.Format(time.RFC3339)}},
	})
	pt.now = func() time.Time { return end.Add(-time.Nanosecond) }
	if cost, err := pt.CalculateCostWithCachedInput("promo", 1_000_000, 1_000_000, 500_000); err != nil || cost != 0 {
		t.Fatalf("during promotion: got %d, %v", cost, err)
	}
	pt.now = func() time.Time { return end }
	for _, tc := range []struct {
		id                    string
		input, output, cached int
		want                  int64
	}{
		{"promo", 1_000_000, 0, 0, 700},
		{"alias", 1_000_000, 0, 1_000_000, 20},
		{"promo", 0, 1_000_000, 0, 3500},
		{"promo", 0, 0, 0, 0},
		{"free", 100, 100, 0, 0},
		{"now-free", 100, 100, 0, 0},
	} {
		if got, err := pt.CalculateCostWithCachedInput(tc.id, tc.input, tc.output, tc.cached); err != nil || got != tc.want {
			t.Errorf("at expiry %+v: got %d, %v", tc, got, err)
		}
	}
}

func TestScheduledTokenPricingBoundaries(t *testing.T) {
	cfg := model.ModelConfig{
		ID: "scheduled", InputPricePer1M: .14, InputCacheHitPricePer1M: .0028, OutputPricePer1M: .28,
		ScheduledTokenPricing: &model.ScheduledTokenPricing{
			EffectiveAt:         "2026-08-16T16:00:00Z",
			PeakWindowsUTC:      []model.UTCPriceWindow{{Start: "01:00", End: "04:00"}, {Start: "06:00", End: "10:00"}},
			PeakInputPricePer1M: .44, PeakInputCacheHitPricePer1M: .014, PeakOutputPricePer1M: 1.32,
			OffPeakInputPricePer1M: .22, OffPeakInputCacheHitPer1M: .007, OffPeakOutputPricePer1M: .66,
		},
	}
	pt := NewPricingTable([]model.ModelConfig{cfg})
	tests := []struct {
		name string
		at   string
		want [3]float64
	}{
		{"immediately before effective time", "2026-08-16T15:59:59Z", [3]float64{.14, .0028, .28}},
		{"effective time is off-peak", "2026-08-16T16:00:00Z", [3]float64{.22, .007, .66}},
		{"first peak starts inclusively", "2026-08-17T01:00:00Z", [3]float64{.44, .014, 1.32}},
		{"first peak ends exclusively", "2026-08-17T04:00:00Z", [3]float64{.22, .007, .66}},
		{"second peak starts inclusively", "2026-08-17T06:00:00Z", [3]float64{.44, .014, 1.32}},
		{"second peak ends exclusively", "2026-08-17T10:00:00Z", [3]float64{.22, .007, .66}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			at, err := time.Parse(time.RFC3339, tt.at)
			if err != nil {
				t.Fatal(err)
			}
			pt.now = func() time.Time { return at }
			input, cache, output := pt.tokenRates(pt.models["scheduled"])
			if got := [3]float64{input, cache, output}; got != tt.want {
				t.Fatalf("rates = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestScheduledTokenPricingWeekendOffPeak(t *testing.T) {
	cfg := model.ModelConfig{
		ID: "weekend", InputPricePer1M: .14, InputCacheHitPricePer1M: .0028, OutputPricePer1M: .28,
		ScheduledTokenPricing: &model.ScheduledTokenPricing{
			EffectiveAt:               "2026-08-16T16:00:00Z",
			WeekendOffPeakEffectiveAt: "2026-08-22T16:00:00Z",
			PeakWindowsUTC:            []model.UTCPriceWindow{{Start: "01:00", End: "04:00"}, {Start: "06:00", End: "10:00"}},
			PeakInputPricePer1M:       .44, PeakInputCacheHitPricePer1M: .014, PeakOutputPricePer1M: 1.32,
			OffPeakInputPricePer1M: .22, OffPeakInputCacheHitPer1M: .007, OffPeakOutputPricePer1M: .66,
		},
	}
	pt := NewPricingTable([]model.ModelConfig{cfg})
	tests := []struct {
		name string
		at   string
		want [3]float64
	}{
		// Beijing Saturday 2026-08-22 starts before the weekend rule, so the
		// old peak windows still apply even at a peak UTC hour.
		{"weekend rule inactive on Beijing Saturday 06:00-10:00 UTC", "2026-08-22T07:00:00Z", [3]float64{.44, .014, 1.32}},
		// Beijing Sunday 2026-08-23 is the effective day: all day is off-peak,
		// overriding the 06:00-10:00 UTC peak window.
		{"weekend rule active on Beijing Sunday peak hour", "2026-08-23T07:00:00Z", [3]float64{.22, .007, .66}},
		// The next Beijing Saturday (2026-08-29) is also entirely off-peak.
		{"weekend rule active on Beijing Saturday peak hour", "2026-08-29T07:00:00Z", [3]float64{.22, .007, .66}},
		// Beijing weekday after the rule still pays peak rates in the peak window.
		{"weekend rule active but Beijing Monday peak hour", "2026-08-24T07:00:00Z", [3]float64{.44, .014, 1.32}},
		{"weekend rule active but Beijing Monday off-peak hour", "2026-08-24T17:00:00Z", [3]float64{.22, .007, .66}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			at, err := time.Parse(time.RFC3339, tt.at)
			if err != nil {
				t.Fatal(err)
			}
			pt.now = func() time.Time { return at }
			input, cache, output := pt.tokenRates(pt.models["weekend"])
			if got := [3]float64{input, cache, output}; got != tt.want {
				t.Fatalf("rates = %v, want %v", got, tt.want)
			}
		})
	}
}

func newTestPricingTable() *PricingTable {
	models := []model.ModelConfig{
		{ID: "gpt-4o", InputPricePer1M: 2.50, OutputPricePer1M: 10.00},
		{ID: "gpt-4o-mini", InputPricePer1M: 0.15, OutputPricePer1M: 0.60},
		{ID: "deepseek-v4-pro", InputPricePer1M: 0.435, InputCacheHitPricePer1M: 0.003625, OutputPricePer1M: 0.87},
		{ID: "openpaths-embed", InputPricePer1M: 0.001, SubUnitBilling: true},
		{ID: "grok-imagine-image", PricePerImage: 0.02, PricePerInputImage: 0.002},
		{ID: "grok-imagine-image-quality", PricePerImage: 0.05, PricePerImageByResolution: map[string]float64{"1k": 0.05, "2k": 0.07}, PricePerInputImage: 0.01},
		{ID: "hidream-o1-image-dev", PricePerMegapixel: 0.011},
		{ID: "fal-ai/flux-2-pro/outpaint", PriceFirstMegapixel: 0.033, PriceExtraMegapixel: 0.0165},
		{ID: "seedance-fast", PricePerSecond: 0.26609, PricePerSecondWithVideoInput: 0.15972},
		{ID: "grok-imagine-video", PricePerSecond: 0.05, PricePerSecondByResolution: map[string]float64{"480p": 0.05, "720p": 0.07}, PricePerInputVideoSecond: 0.01, PricePerInputImage: 0.002},
		{ID: "grok-imagine-video-1.5", PricePerSecond: 0.08, PricePerSecondByResolution: map[string]float64{"480p": 0.08, "720p": 0.14, "1080p": 0.25}, PricePerInputImage: 0.01},
		{ID: "xai-tts", PricePer1MCharacters: 15.00},
		{ID: "whisper-1", PricePerMinute: 0.006},
		{ID: "xai-stt", PricePerHour: 0.20},
		{ID: "free-model", InputPricePer1M: 0, OutputPricePer1M: 0, Aliases: []string{"free-alias"}},
		{ID: "fugu-ultra", InputPricePer1M: 5.00, InputCacheHitPricePer1M: 0.50, OutputPricePer1M: 30.00,
			LongContextThreshold: 272000, InputPricePer1MLong: 10.00, InputCacheHitPricePer1MLong: 1.00, OutputPricePer1MLong: 45.00},
		{ID: "gpt-realtime-2.1-mini", InputPricePer1M: .6, InputCacheHitPricePer1M: .06, OutputPricePer1M: 2.4,
			AudioInputPricePer1M: 10, AudioInputCacheHitPricePer1M: .3, AudioOutputPricePer1M: 20,
			ImageInputPricePer1M: .8, ImageInputCacheHitPricePer1M: .08},
	}
	return NewPricingTable(models)
}

func TestCalculateRealtimeCost(t *testing.T) {
	pt := newTestPricingTable()
	usage := RealtimeUsage{
		TextInputTokens: 1000, CachedTextInputTokens: 400, TextOutputTokens: 500,
		AudioInputTokens: 2000, CachedAudioInputTokens: 1000, AudioOutputTokens: 3000,
		ImageInputTokens: 1000, CachedImageInputTokens: 500,
	}
	cost, err := pt.CalculateRealtimeCost("gpt-realtime-2.1-mini", usage)
	if err != nil {
		t.Fatal(err)
	}
	// $0.00036 + $0.000024 + $0.0012 + $0.01 + $0.0003 + $0.06 + $0.0004 + $0.00004.
	if cost != 723 {
		t.Fatalf("cost = %d, want 723", cost)
	}
}

func TestCalculateVideoCostWithMediaInputs_XAIResolutionTiers(t *testing.T) {
	pt := newTestPricingTable()

	tests := []struct {
		name, model, resolution string
		duration, inputImages   int
		hasVideo                bool
		want                    int64
	}{
		{"standard 720p", "grok-imagine-video", "720p", 10, 0, false, 7000},
		{"standard 480p with video input", "grok-imagine-video", "480P", 10, 0, true, 6000},
		{"standard with image input", "grok-imagine-video", "480p", 10, 1, false, 5020},
		{"v1.5 1080p with image input", "grok-imagine-video-1.5", "1080p", 10, 1, false, 25099},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := pt.CalculateVideoCostWithMediaInputs(tt.model, tt.duration, tt.hasVideo, tt.inputImages, tt.resolution)
			if err != nil {
				t.Fatal(err)
			}
			if got != tt.want {
				t.Fatalf("cost = %d, want %d", got, tt.want)
			}
		})
	}
}

func TestCalculateVideoCost_PerSecond(t *testing.T) {
	pt := newTestPricingTable()

	cost, err := pt.CalculateVideoCost("seedance-fast", 10, false)
	if err != nil {
		t.Fatalf("CalculateVideoCost() error = %v", err)
	}
	if cost != 26609 {
		t.Fatalf("cost = %d, want 26609", cost)
	}

	withVideo, err := pt.CalculateVideoCost("seedance-fast", 10, true)
	if err != nil {
		t.Fatalf("CalculateVideoCost(with video) error = %v", err)
	}
	if withVideo != 15972 {
		t.Fatalf("cost with video = %d, want 15972", withVideo)
	}
}

func TestNewPricingTable_IndexesModels(t *testing.T) {
	pt := newTestPricingTable()

	if _, ok := pt.models["gpt-4o"]; !ok {
		t.Error("expected gpt-4o to be present in pricing table")
	}
	if _, ok := pt.models["gpt-4o-mini"]; !ok {
		t.Error("expected gpt-4o-mini to be present in pricing table")
	}
	if _, ok := pt.models["free-alias"]; !ok {
		t.Error("expected free-alias to be present in pricing table")
	}
	if _, ok := pt.models["nonexistent"]; ok {
		t.Error("expected nonexistent model not to be in pricing table")
	}
}

func TestCalculateCost(t *testing.T) {
	pt := newTestPricingTable()

	tests := []struct {
		name         string
		modelID      string
		inputTokens  int
		outputTokens int
		wantCost     int64
		wantErr      bool
	}{
		{
			name:         "gpt-4o known usage",
			modelID:      "gpt-4o",
			inputTokens:  1000,
			outputTokens: 500,
			// input: 1000 * 2.50 / 1_000_000 = 0.0025
			// output: 500 * 10.00 / 1_000_000 = 0.005
			// total dollars: 0.0075
			// hundredths-of-cent: 0.0075 * 10000 = 75
			wantCost: 75,
			wantErr:  false,
		},
		{
			name:         "gpt-4o-mini known usage",
			modelID:      "gpt-4o-mini",
			inputTokens:  10000,
			outputTokens: 2000,
			// input: 10000 * 0.15 / 1_000_000 = 0.0015
			// output: 2000 * 0.60 / 1_000_000 = 0.0012
			// total dollars: 0.0027
			// hundredths-of-cent: 0.0027 * 10000 = 27
			wantCost: 27,
			wantErr:  false,
		},
		{
			name:         "gpt-4o large token count",
			modelID:      "gpt-4o",
			inputTokens:  1_000_000,
			outputTokens: 100_000,
			// input: 1_000_000 * 2.50 / 1_000_000 = 2.50
			// output: 100_000 * 10.00 / 1_000_000 = 1.00
			// total dollars: 3.50
			// hundredths-of-cent: 3.50 * 10000 = 35000
			wantCost: 35000,
			wantErr:  false,
		},
		{
			name:         "zero tokens returns zero cost",
			modelID:      "gpt-4o",
			inputTokens:  0,
			outputTokens: 0,
			wantCost:     0,
			wantErr:      false,
		},
		{
			name:         "zero input tokens with output",
			modelID:      "gpt-4o",
			inputTokens:  0,
			outputTokens: 1000,
			// output: 1000 * 10.00 / 1_000_000 = 0.01
			// hundredths-of-cent: 0.01 * 10000 = 100
			wantCost: 100,
			wantErr:  false,
		},
		{
			name:         "zero output tokens with input",
			modelID:      "gpt-4o",
			inputTokens:  1000,
			outputTokens: 0,
			// input: 1000 * 2.50 / 1_000_000 = 0.0025
			// hundredths-of-cent: 0.0025 * 10000 = 25
			wantCost: 25,
			wantErr:  false,
		},
		{
			name:         "minimum charge for tiny usage",
			modelID:      "gpt-4o-mini",
			inputTokens:  1,
			outputTokens: 0,
			// input: 1 * 0.15 / 1_000_000 = 0.00000015
			// hundredths-of-cent: 0.00000015 * 10000 = 0.0015 -> truncates to 0
			// minimum charge kicks in because inputTokens > 0
			wantCost: 1,
			wantErr:  false,
		},
		{
			name:         "minimum charge for tiny output only",
			modelID:      "gpt-4o-mini",
			inputTokens:  0,
			outputTokens: 1,
			// output: 1 * 0.60 / 1_000_000 = 0.0000006
			// hundredths-of-cent: 0.0000006 * 10000 = 0.006 -> truncates to 0
			// minimum charge kicks in because outputTokens > 0
			wantCost: 1,
			wantErr:  false,
		},
		{
			name:         "minimum charge for tiny input and output",
			modelID:      "gpt-4o-mini",
			inputTokens:  1,
			outputTokens: 1,
			// same tiny amounts, truncates to 0, minimum charge applies
			wantCost: 1,
			wantErr:  false,
		},
		{
			name:         "sub-unit model rounds up to minimum in static calc",
			modelID:      "openpaths-embed",
			inputTokens:  50000,
			outputTokens: 0,
			wantCost:     1,
			wantErr:      false,
		},
		{
			name:         "free model stays free with token usage",
			modelID:      "free-model",
			inputTokens:  50000,
			outputTokens: 50000,
			wantCost:     0,
			wantErr:      false,
		},
		{
			name:         "free model alias stays free with token usage",
			modelID:      "free-alias",
			inputTokens:  50000,
			outputTokens: 50000,
			wantCost:     0,
			wantErr:      false,
		},
		{
			name:         "unknown model returns error",
			modelID:      "unknown-model",
			inputTokens:  100,
			outputTokens: 100,
			wantCost:     0,
			wantErr:      true,
		},
		{
			name:         "unknown model with zero tokens still errors",
			modelID:      "nonexistent",
			inputTokens:  0,
			outputTokens: 0,
			wantCost:     0,
			wantErr:      true,
		},
		{
			name:         "gpt-4o-mini exact boundary no minimum charge",
			modelID:      "gpt-4o",
			inputTokens:  400,
			outputTokens: 0,
			// input: 400 * 2.50 / 1_000_000 = 0.001
			// hundredths-of-cent: 0.001 * 10000 = 10
			wantCost: 10,
			wantErr:  false,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cost, err := pt.CalculateCost(tt.modelID, tt.inputTokens, tt.outputTokens)
			if tt.wantErr {
				if err == nil {
					t.Fatalf("expected error but got nil")
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if cost != tt.wantCost {
				t.Errorf("got cost %d, want %d", cost, tt.wantCost)
			}
		})
	}
}

func TestCalculateCostWithCachedInput(t *testing.T) {
	pt := newTestPricingTable()

	cost, err := pt.CalculateCostWithCachedInput("deepseek-v4-pro", 1_000_000, 100_000, 750_000)
	if err != nil {
		t.Fatalf("CalculateCostWithCachedInput() error = %v", err)
	}
	// 250k uncached input at $0.435/M, 750k cached input at $0.003625/M,
	// 100k output at $0.87/M = $0.19846875 = 1984 hundredths-of-a-cent.
	if cost != 1984 {
		t.Fatalf("cost = %d, want 1984", cost)
	}
}

func TestCalculateCostWithCachedInput_IgnoresCacheWhenNoCachePrice(t *testing.T) {
	pt := newTestPricingTable()

	cost, err := pt.CalculateCostWithCachedInput("gpt-4o-mini", 10000, 2000, 9000)
	if err != nil {
		t.Fatalf("CalculateCostWithCachedInput() error = %v", err)
	}
	if cost != 27 {
		t.Fatalf("cost = %d, want 27", cost)
	}
}

func TestCalculateCost_LongContextTier(t *testing.T) {
	pt := newTestPricingTable()

	// Below threshold: base rates. 100k input @ $5/M + 10k output @ $30/M
	// = $0.50 + $0.30 = $0.80 = 8000 hundredths-of-a-cent.
	below, err := pt.CalculateCost("fugu-ultra", 100_000, 10_000)
	if err != nil {
		t.Fatalf("error = %v", err)
	}
	if below != 8000 {
		t.Fatalf("below-tier cost = %d, want 8000", below)
	}

	// Above 272k threshold: long rates. 300k input @ $10/M + 10k output @ $45/M
	// = $3.00 + $0.45 = $3.45 = 34500.
	above, err := pt.CalculateCost("fugu-ultra", 300_000, 10_000)
	if err != nil {
		t.Fatalf("error = %v", err)
	}
	if above != 34500 {
		t.Fatalf("above-tier cost = %d, want 34500", above)
	}
}

func TestCalculateImageCostWithInputs(t *testing.T) {
	pt := newTestPricingTable()
	cost, err := pt.CalculateImageCostWithInputs("grok-imagine-image", 1, 2)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	// output: $0.02, inputs: 2 * $0.002 = $0.004, total $0.024.
	if cost != 240 {
		t.Fatalf("cost = %d, want 240", cost)
	}
}

func TestCalculateImageCostWithInputsAndSize_ResolutionTier(t *testing.T) {
	pt := newTestPricingTable()
	cost, err := pt.CalculateImageCostWithInputsAndSize("grok-imagine-image-quality", 1, 1, "2K")
	if err != nil {
		t.Fatal(err)
	}
	// $0.07 output + $0.01 input.
	if cost != 800 {
		t.Fatalf("cost = %d, want 800", cost)
	}
}

func TestCalculateImageCostWithInputsAndSize_PerMegapixel(t *testing.T) {
	pt := newTestPricingTable()
	cost, err := pt.CalculateImageCostWithInputsAndSize("hidream-o1-image-dev", 2, 0, "1024x1024")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	// 1024x1024 is 1.048576 MP; two images at $0.011/MP is $0.023068672.
	if cost != 230 {
		t.Fatalf("cost = %d, want 230", cost)
	}
}

func TestCalculateOutpaintCost(t *testing.T) {
	pt := newTestPricingTable()
	cost, err := pt.CalculateOutpaintCost("fal-ai/flux-2-pro/outpaint", 1024, 1024, 1424, 1216, 1)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	// First output MP: $0.033. One input MP + one extra output MP at $0.0165 each.
	if cost != 660 {
		t.Fatalf("cost = %d, want 660", cost)
	}
}

func TestCalculateAudioCost(t *testing.T) {
	pt := newTestPricingTable()

	tests := []struct {
		name            string
		modelID         string
		durationSeconds int
		wantCost        int64
	}{
		{
			name:            "per minute pricing",
			modelID:         "whisper-1",
			durationSeconds: 60,
			wantCost:        60,
		},
		{
			name:            "per minute prorates seconds",
			modelID:         "whisper-1",
			durationSeconds: 30,
			wantCost:        30,
		},
		{
			name:            "per hour pricing",
			modelID:         "xai-stt",
			durationSeconds: 1800,
			wantCost:        1000,
		},
		{
			name:            "tiny audio has minimum charge",
			modelID:         "whisper-1",
			durationSeconds: 1,
			wantCost:        1,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cost, err := pt.CalculateAudioCost(tt.modelID, tt.durationSeconds)
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if cost != tt.wantCost {
				t.Fatalf("cost = %d, want %d", cost, tt.wantCost)
			}
		})
	}
}

func TestCalculateCharacterCost(t *testing.T) {
	pt := newTestPricingTable()
	cost, err := pt.CalculateCharacterCost("xai-tts", 1_000_000)
	if err != nil {
		t.Fatal(err)
	}
	if cost != 150000 {
		t.Fatalf("cost = %d, want 150000", cost)
	}
}

func TestCalculateCost_ErrorMessageContainsModelID(t *testing.T) {
	pt := newTestPricingTable()
	_, err := pt.CalculateCost("mystery-model", 100, 100)
	if err == nil {
		t.Fatal("expected error for unknown model")
	}
	if got := err.Error(); got != `unknown model "mystery-model" for pricing` {
		t.Errorf("unexpected error message: %s", got)
	}
}

func TestEstimateMaxCost(t *testing.T) {
	pt := newTestPricingTable()

	tests := []struct {
		name            string
		modelID         string
		maxOutputTokens int
		wantCost        int64
		wantErr         bool
	}{
		{
			name:            "uses provided maxOutputTokens",
			modelID:         "gpt-4o",
			maxOutputTokens: 1000,
			// equivalent to CalculateCost("gpt-4o", 0, 1000)
			// output: 1000 * 10.00 / 1_000_000 = 0.01
			// hundredths-of-cent: 0.01 * 10000 = 100
			wantCost: 100,
			wantErr:  false,
		},
		{
			name:            "defaults to 4096 when maxOutput is 0",
			modelID:         "gpt-4o",
			maxOutputTokens: 0,
			// equivalent to CalculateCost("gpt-4o", 0, 4096)
			// output: 4096 * 10.00 / 1_000_000 = 0.04096
			// hundredths-of-cent: 0.04096 * 10000 = 409 (truncated from 409.6)
			wantCost: 409,
			wantErr:  false,
		},
		{
			name:            "sub-unit model estimates minimum charge",
			modelID:         "openpaths-embed",
			maxOutputTokens: 0,
			wantCost:        1,
			wantErr:         false,
		},
		{
			name:            "image priced model estimates one output",
			modelID:         "grok-imagine-image",
			maxOutputTokens: 0,
			wantCost:        200,
			wantErr:         false,
		},
		{
			name:            "megapixel image model estimates 2k output",
			modelID:         "hidream-o1-image-dev",
			maxOutputTokens: 0,
			wantCost:        461,
			wantErr:         false,
		},
		{
			name:            "audio priced model estimates one minute",
			modelID:         "whisper-1",
			maxOutputTokens: 0,
			wantCost:        60,
			wantErr:         false,
		},
		{
			name:            "hour audio priced model estimates one minute",
			modelID:         "xai-stt",
			maxOutputTokens: 0,
			wantCost:        33,
			wantErr:         false,
		},
		{
			name:            "free model estimates zero",
			modelID:         "free-model",
			maxOutputTokens: 16384,
			wantCost:        0,
			wantErr:         false,
		},
		{
			name:            "defaults to 4096 when maxOutput is negative",
			modelID:         "gpt-4o",
			maxOutputTokens: -1,
			// same as zero case: defaults to 4096
			wantCost: 409,
			wantErr:  false,
		},
		{
			name:            "gpt-4o-mini default estimation",
			modelID:         "gpt-4o-mini",
			maxOutputTokens: 0,
			// equivalent to CalculateCost("gpt-4o-mini", 0, 4096)
			// output: 4096 * 0.60 / 1_000_000 = 0.0024576
			// hundredths-of-cent: 0.0024576 * 10000 = 24 (truncated from 24.576)
			wantCost: 24,
			wantErr:  false,
		},
		{
			name:            "gpt-4o-mini with explicit max",
			modelID:         "gpt-4o-mini",
			maxOutputTokens: 8192,
			// output: 8192 * 0.60 / 1_000_000 = 0.0049152
			// hundredths-of-cent: 0.0049152 * 10000 = 49 (truncated from 49.152)
			wantCost: 49,
			wantErr:  false,
		},
		{
			name:            "unknown model returns error",
			modelID:         "unknown-model",
			maxOutputTokens: 1000,
			wantCost:        0,
			wantErr:         true,
		},
		{
			name:            "unknown model with zero max returns error",
			modelID:         "unknown-model",
			maxOutputTokens: 0,
			wantCost:        0,
			wantErr:         true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cost, err := pt.EstimateMaxCost(tt.modelID, tt.maxOutputTokens)
			if tt.wantErr {
				if err == nil {
					t.Fatalf("expected error but got nil")
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if cost != tt.wantCost {
				t.Errorf("got cost %d, want %d", cost, tt.wantCost)
			}
		})
	}
}

func TestEstimateMaxCost_ConsistentWithCalculateCost(t *testing.T) {
	pt := newTestPricingTable()

	// EstimateMaxCost(modelID, n) should equal CalculateCost(modelID, 0, n) for n > 0
	for _, modelID := range []string{"gpt-4o", "gpt-4o-mini"} {
		for _, maxOutput := range []int{100, 1000, 4096, 8192, 16384} {
			estimated, err := pt.EstimateMaxCost(modelID, maxOutput)
			if err != nil {
				t.Fatalf("EstimateMaxCost(%s, %d) error: %v", modelID, maxOutput, err)
			}

			calculated, err := pt.CalculateCost(modelID, 0, maxOutput)
			if err != nil {
				t.Fatalf("CalculateCost(%s, 0, %d) error: %v", modelID, maxOutput, err)
			}

			if estimated != calculated {
				t.Errorf("EstimateMaxCost(%s, %d) = %d, CalculateCost(%s, 0, %d) = %d; expected equal",
					modelID, maxOutput, estimated, modelID, maxOutput, calculated)
			}
		}
	}
}

func TestNewPricingTable_EmptyModels(t *testing.T) {
	pt := NewPricingTable(nil)
	if len(pt.models) != 0 {
		t.Errorf("expected empty pricing table, got %d entries", len(pt.models))
	}

	_, err := pt.CalculateCost("anything", 100, 100)
	if err == nil {
		t.Error("expected error from empty pricing table")
	}
}

func TestNewPricingTable_DuplicateModelIDs(t *testing.T) {
	models := []model.ModelConfig{
		{ID: "dup-model", InputPricePer1M: 1.00, OutputPricePer1M: 2.00},
		{ID: "dup-model", InputPricePer1M: 5.00, OutputPricePer1M: 10.00},
	}
	pt := NewPricingTable(models)

	// The last entry should win since the loop overwrites
	cost, err := pt.CalculateCost("dup-model", 1_000_000, 0)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	// input: 1_000_000 * 5.00 / 1_000_000 = 5.00
	// hundredths-of-cent: 5.00 * 10000 = 50000
	if cost != 50000 {
		t.Errorf("expected last-wins behavior for duplicate IDs: got %d, want 50000", cost)
	}
}

func TestCalculateCost_LargeTokenCounts(t *testing.T) {
	pt := newTestPricingTable()

	// 10M input, 1M output for gpt-4o
	cost, err := pt.CalculateCost("gpt-4o", 10_000_000, 1_000_000)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	// input: 10_000_000 * 2.50 / 1_000_000 = 25.00
	// output: 1_000_000 * 10.00 / 1_000_000 = 10.00
	// total dollars: 35.00
	// hundredths-of-cent: 35.00 * 10000 = 350000
	if cost != 350000 {
		t.Errorf("got cost %d, want 350000", cost)
	}
}

func TestRealtimeUnpricedCacheUsesNormalRate(t *testing.T) {
	pt := NewPricingTable([]model.ModelConfig{{ID: "gemini-live", InputPricePer1M: .7875, AudioInputPricePer1M: 3.15, ImageInputPricePer1M: 1.05}})
	plain := RealtimeUsage{TextInputTokens: 10000, AudioInputTokens: 10000, ImageInputTokens: 10000}
	cached := plain
	cached.CachedTextInputTokens = 10000
	cached.CachedAudioInputTokens = 10000
	cached.CachedImageInputTokens = 10000
	want, _ := pt.CalculateRealtimeCost("gemini-live", plain)
	got, err := pt.CalculateRealtimeCost("gemini-live", cached)
	if err != nil || got != want || got == 0 {
		t.Fatalf("cache without discounted rate: got %d want %d err=%v", got, want, err)
	}
}

func TestSubUnitCostEmbed(t *testing.T) {
	pt := newTestPricingTable()
	units, ok := pt.SubUnitCost("openpaths-embed", 1_000_000_000, 0)
	if !ok || units < 9999.99 || units > 10000.01 {
		t.Fatalf("1B tokens want 10000 units ($1), got %v ok=%v", units, ok)
	}
	if _, ok := pt.SubUnitCost("gpt-4o", 10, 10); ok {
		t.Fatal("gpt-4o must not be sub-unit")
	}
}

func TestEngineAccrueCarry(t *testing.T) {
	e := &Engine{pricing: newTestPricingTable()}
	var total int64
	for i := 0; i < 1000; i++ {
		total += e.accrue("u", 0.0256)
	}
	if total != 25 {
		t.Fatalf("1000 x 0.0256 units want 25 whole, got %d", total)
	}
}

func TestCalculateVideoCost_VideoInputResolutionTiers(t *testing.T) {
	pt := NewPricingTable([]model.ModelConfig{{
		ID: "kling-ref", PricePerSecond: 0.235,
		PricePerSecondByResolution:               map[string]float64{"720p": 0.157},
		PricePerSecondWithVideoInput:             0.282,
		PricePerSecondWithVideoInputByResolution: map[string]float64{"720p": 0.188},
	}})
	for _, c := range []struct {
		video bool
		res   string
		want  int64
	}{
		{false, "720p", 78500}, {false, "1080p", 117500}, {false, "", 117500},
		{true, "720p", 94000}, {true, "1080p", 141000}, {true, "", 141000},
	} {
		got, err := pt.CalculateVideoCostWithResolution("kling-ref", 50, c.video, c.res)
		if err != nil || got < c.want-1 || got > c.want {
			t.Errorf("video=%v res=%q = %d, %v; want %d", c.video, c.res, got, err, c.want)
		}
	}
}
