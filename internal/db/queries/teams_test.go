package queries

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestRemoveMemberPreservesOwners(t *testing.T) {
	socket := os.Getenv("OPENPATHS_TEST_PG_SOCKET")
	if socket == "" {
		t.Skip("set OPENPATHS_TEST_PG_SOCKET to a disposable local PostgreSQL socket directory")
	}
	if !filepath.IsAbs(socket) {
		t.Fatal("expected an absolute Unix socket directory")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	cfg, err := pgxpool.ParseConfig("dbname=postgres sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	cfg.MaxConns = 1
	cfg.ConnConfig.Host = socket
	cfg.ConnConfig.Fallbacks = nil
	cfg.ConnConfig.RuntimeParams["search_path"] = "pg_temp"
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	_, err = pool.Exec(ctx, `
		CREATE TEMP TABLE teams (id text PRIMARY KEY, created_by text NOT NULL);
		CREATE TEMP TABLE team_members (team_id text, user_id text, role text NOT NULL, PRIMARY KEY(team_id,user_id));
		INSERT INTO teams VALUES ('a','creator'), ('b','other');
		INSERT INTO team_members VALUES ('a','creator','admin'), ('a','owner','owner'),
			('a','member','member'), ('b','member','member');`)
	if err != nil {
		t.Fatal(err)
	}
	q := NewTeamQueries(pool)
	for _, id := range []string{"creator", "owner", "absent"} {
		if err := q.RemoveMember(ctx, "a", id); !errors.Is(err, ErrMemberNotRemovable) {
			t.Fatalf("unexpected result for %s: %v", id, err)
		}
	}
	if err := q.RemoveMember(ctx, "a", "member"); err != nil {
		t.Fatal(err)
	}
	if q.Role(ctx, "creator", "a") != "admin" || q.Role(ctx, "owner", "a") != "owner" ||
		q.Role(ctx, "member", "a") != "" || q.Role(ctx, "member", "b") != "member" {
		t.Fatal("unexpected membership after removal")
	}
}

func TestValidateInviteBindsEmailAndState(t *testing.T) {
	now := time.Now()
	valid := TeamInvite{Email: "Invited@Example.com", Expires: now.Add(time.Hour)}
	if err := validateInvite(valid, "invited@example.com", now); err != nil {
		t.Fatalf("valid invite rejected: %v", err)
	}
	if err := validateInvite(valid, "other@example.com", now); !errors.Is(err, errInviteEmail) {
		t.Fatalf("wrong email error = %v", err)
	}
	usedAt := now.Add(-time.Minute)
	used := valid
	used.Accepted = &usedAt
	if err := validateInvite(used, valid.Email, now); !errors.Is(err, errInviteUsed) {
		t.Fatalf("used invite error = %v", err)
	}
	expired := valid
	expired.Expires = now.Add(-time.Minute)
	if err := validateInvite(expired, valid.Email, now); !errors.Is(err, errInviteExpired) {
		t.Fatalf("expired invite error = %v", err)
	}
}
