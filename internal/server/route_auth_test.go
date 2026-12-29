package server

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/valyala/fasthttp"

	"github.com/openpaths/openpaths/internal/auth"
	"github.com/openpaths/openpaths/internal/config"
	"github.com/openpaths/openpaths/internal/db/queries"
	"github.com/openpaths/openpaths/internal/provider"
	"github.com/openpaths/openpaths/internal/router"
)

func TestAccountRouteIdentities(t *testing.T) {
	socket := os.Getenv("OPENPATHS_TEST_PG_SOCKET")
	if socket == "" {
		t.Skip("requires disposable PostgreSQL on a private Unix socket")
	}
	if !filepath.IsAbs(socket) {
		t.Fatal("expected an absolute Unix socket directory")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	cfg, err := pgxpool.ParseConfig("dbname=postgres sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	cfg.MaxConns = 1
	cfg.ConnConfig.Host = socket
	cfg.ConnConfig.Fallbacks = nil
	cfg.ConnConfig.RuntimeParams["search_path"] = "pg_temp"
	cfg.ConnConfig.RuntimeParams["statement_timeout"] = "5000"
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	_, err = pool.Exec(ctx, `
		CREATE TEMP TABLE users (
			id uuid PRIMARY KEY, email text, is_admin boolean, name text DEFAULT '',
			password_hash text DEFAULT '', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
			disabled boolean DEFAULT false, stripe_customer_id text DEFAULT '', stripe_payment_method_id text DEFAULT '',
			autotopup_enabled boolean DEFAULT false, autotopup_threshold_cents int DEFAULT 0,
			autotopup_amount_cents int DEFAULT 0, autotopup_last_at timestamptz,
			save_responses_text boolean DEFAULT false, save_responses_images boolean DEFAULT false);
		CREATE TEMP TABLE teams (id uuid PRIMARY KEY, name text, slug text, created_by uuid);
		CREATE TEMP TABLE team_members (team_id uuid, user_id uuid, role text);
		CREATE TEMP TABLE api_keys (id uuid, name text);
		CREATE TEMP TABLE usage_logs (id uuid, user_id uuid, api_key_id uuid, app_id uuid, app_url text,
			app_title text, model text, provider text, request_count int, tokens_in int, tokens_out int,
			cost_cents int, latency_ms int, tps real, status_code int, error text, created_at timestamptz);
	`)
	if err != nil {
		t.Fatal(err)
	}
	admin, owner, manager, member, team := uuid.NewString(), uuid.NewString(), uuid.NewString(), uuid.NewString(), uuid.NewString()
	if _, err := pool.Exec(ctx, "INSERT INTO teams VALUES ($1, 'Sample', 'sample', $2)", team, owner); err != nil {
		t.Fatal(err)
	}
	for id, role := range map[string]string{admin: "", owner: "owner", manager: "admin", member: "member"} {
		if _, err := pool.Exec(ctx, "INSERT INTO users (id,email,is_admin) VALUES ($1,$2,$3)", id, id+"@example.invalid", id == admin); err != nil {
			t.Fatal(err)
		}
		if role != "" {
			if _, err := pool.Exec(ctx, "INSERT INTO team_members VALUES ($1,$2,$3)", team, id, role); err != nil {
				t.Fatal(err)
			}
		}
	}

	jwt := auth.NewJWTService(uuid.NewString(), 1)
	teams := queries.NewTeamQueries(pool)
	srv := New(&Dependencies{
		Config: &config.Config{}, Router: router.New(provider.NewRegistry(), nil), JWTService: jwt,
		UserQ: queries.NewUserQueries(pool), TeamQ: teams, StatsQ: queries.NewStatsQueries(pool),
	})
	request := func(method, path, caller string, want int) []byte {
		t.Helper()
		var req fasthttp.RequestCtx
		req.Init(&fasthttp.Request{}, nil, nil)
		req.Request.Header.SetMethod(method)
		req.Request.SetRequestURI(path)
		if caller != "" {
			token, err := jwt.Generate(caller, caller+"@example.invalid")
			if err != nil {
				t.Fatal(err)
			}
			req.Request.Header.Set("Authorization", "Bearer "+token)
		}
		srv.httpServer.Handler(&req)
		if got := req.Response.StatusCode(); got != want {
			t.Fatalf("%s %s: got %d, want %d", method, path, got, want)
		}
		return req.Response.Body()
	}
	const usage = "/admin/users/"
	request("GET", usage+admin+"/usage", member, 403)
	request("GET", usage+"invalid/usage", admin, 400)
	body := request("GET", usage+member+"/usage", admin, 200)
	var data struct{ User struct{ ID string } }
	if err := json.Unmarshal(body, &data); err != nil || data.User.ID != member {
		t.Fatalf("expected member usage, not caller usage: %v", err)
	}
	const members = "/account/orgs/sample/members/"
	request("DELETE", members+member, "", 401)
	request("DELETE", members+manager, member, 403)
	request("DELETE", members+"invalid", manager, 400)
	request("DELETE", members+owner, manager, 409)
	request("DELETE", members+member, manager, 200)
	request("DELETE", members+member, manager, 409)
	if teams.Role(ctx, member, team) != "" || teams.Role(ctx, manager, team) != "admin" || teams.Role(ctx, owner, team) != "owner" {
		t.Fatal("only the targeted member should have been removed")
	}
}
