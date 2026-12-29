package main

import (
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"time"
)

type archive struct {
	paths map[string]string
	root  *os.Root
	db    *sql.DB
	slots chan struct{}
}

func newArchive(dir string) (*archive, error) {
	b, err := os.ReadFile(filepath.Join(dir, "allow.json"))
	if err != nil {
		return nil, err
	}
	var entries [][2]string
	if err = json.Unmarshal(b, &entries); err != nil {
		return nil, err
	}
	safe := regexp.MustCompile("^images/[0-9a-f]{2}/[0-9a-f]{64}[.](jpg|png|webp)$")
	paths := map[string]string{}
	for _, pair := range entries {
		k, p := pair[0], pair[1]
		if len(k) != 64 || !safe.MatchString(p) || p != "images/"+k[:2]+"/"+k+filepath.Ext(p) {
			return nil, fmt.Errorf("invalid allowlist entry")
		}
		paths[k] = p
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite3", filepath.Join(dir, "bench-quota.sqlite")+"?_txlock=immediate")
	if err != nil {
		root.Close()
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if _, err = db.Exec("CREATE TABLE IF NOT EXISTS access(ip TEXT,at INTEGER,success INTEGER);CREATE INDEX IF NOT EXISTS by_time ON access(at)"); err != nil {
		db.Close()
		root.Close()
		return nil, err
	}
	return &archive{paths, root, db, make(chan struct{}, 2)}, nil
}

// Loopback tests use the peer only. Never accept forwarded IP from a test client.
func (a *archive) download(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	k := r.PathValue("key")
	path, ok := a.paths[k]
	if !ok {
		http.NotFound(w, r)
		return
	}
	site := r.Header.Get("Sec-Fetch-Site")
	ct, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if ct != "application/json" || site != "" && site != "none" && site != "same-origin" {
		w.WriteHeader(403)
		return
	}
	if _, err := io.Copy(io.Discard, http.MaxBytesReader(w, r.Body, 1024)); err != nil {
		w.WriteHeader(413)
		return
	}
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		w.WriteHeader(400)
		return
	}
	select {
	case a.slots <- struct{}{}:
		defer func() { <-a.slots }()
	default:
		w.WriteHeader(503)
		return
	}
	f, err := a.root.Open(path)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	tx, err := a.db.BeginTx(r.Context(), nil)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer tx.Rollback()
	now := time.Now().Unix()
	if _, err = tx.Exec("DELETE FROM access WHERE at<=?", now-3600); err != nil {
		w.WriteHeader(500)
		return
	}
	var count, oldest int64
	if err = tx.QueryRow("SELECT count(*),coalesce(min(at),0) FROM access WHERE ip=? AND success=1", ip).Scan(&count, &oldest); err != nil {
		w.WriteHeader(500)
		return
	}
	if count >= 100 {
		w.Header().Set("Retry-After", strconv.FormatInt(oldest+3600-now, 10))
		w.WriteHeader(429)
		return
	}
	h := sha256.New()
	size, err := io.Copy(h, f)
	if err != nil || fmt.Sprintf("%x", h.Sum(nil)) != k {
		http.NotFound(w, r)
		return
	}
	if _, err = f.Seek(0, io.SeekStart); err != nil {
		w.WriteHeader(500)
		return
	}
	if _, err = tx.Exec("INSERT INTO access VALUES(?,?,1)", ip, now); err != nil || tx.Commit() != nil {
		w.WriteHeader(500)
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", "attachment; filename="+filepath.Base(path))
	w.Header().Set("Content-Length", strconv.FormatInt(size, 10))
	io.Copy(w, f)
}
