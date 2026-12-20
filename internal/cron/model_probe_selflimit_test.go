package cron

import (
	"testing"

	"github.com/openpaths/openpaths/internal/model"
)

func TestSelfRateLimited(t *testing.T) {
	own := `{"error":{"message":"Rate limit exceeded","type":"rate_limit_error","code":"rate_limit_exceeded"}}`
	up := `{"error":{"message":"upstream 429: quota","type":"provider_error"}}`
	cases := []struct {
		r    model.ModelProbeResult
		want bool
	}{
		{model.ModelProbeResult{StatusCode: 429, Error: &own, LatencyMs: 1}, true},
		{model.ModelProbeResult{StatusCode: 429, Error: &own, LatencyMs: 4000}, false},
		{model.ModelProbeResult{StatusCode: 429, Error: &up, LatencyMs: 1}, false},
		{model.ModelProbeResult{StatusCode: 200, OK: true}, false},
	}
	for i, c := range cases {
		if got := selfRateLimited(c.r); got != c.want {
			t.Errorf("case %d: got %v want %v", i, got, c.want)
		}
	}
}
