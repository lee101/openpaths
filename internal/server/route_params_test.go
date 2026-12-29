package server

import (
	"os"
	"regexp"
	"testing"

	"github.com/openpaths/openpaths/internal/middleware"
)

// Auth middleware stores identity under these ctx keys, which share the
// namespace with router path params: a route param with the same name lets
// auth overwrite it, so handlers act on the caller instead of the target.
func TestRouteParamsDoNotShadowAuthCtxKeys(t *testing.T) {
	src, err := os.ReadFile("server.go")
	if err != nil {
		t.Fatal(err)
	}
	reserved := []string{middleware.CtxKeyUserID, middleware.CtxKeyAPIKey, "required_scope"}
	for _, k := range reserved {
		if regexp.MustCompile(`\{` + regexp.QuoteMeta(k) + `[}:]`).Match(src) {
			t.Errorf("route param {%s} collides with an auth ctx key", k)
		}
	}
}
