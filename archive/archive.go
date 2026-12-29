package main

import (
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"fmt"
	_ "github.com/mattn/go-sqlite3"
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

const limit = 500

type archive struct {
	dir   string
	root  *os.Root
	db    *sql.DB
	slots chan struct{}
}

func readPaths(dir string) (map[string]string, error) {
	if manifest := os.Getenv("PHOTO_MANIFEST_DIR"); manifest != "" {
		dir = manifest
	}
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
	return paths, nil
}
func newArchive(dir string) (*archive, error) {
	if _, err := readPaths(dir); err != nil {
		return nil, err
	}
	state := os.Getenv("PHOTO_STATE_DIR")
	if state == "" {
		state = dir
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite3", filepath.Join(state, "quota.sqlite")+"?_txlock=immediate")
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
	return &archive{dir, root, db, make(chan struct{}, 2)}, nil
}

func (a *archive) lookup(w http.ResponseWriter, k string) (string, bool) {
	paths, err := readPaths(a.dir)
	if err != nil {
		w.WriteHeader(503)
		return "", false
	}
	path, ok := paths[k]
	if !ok {
		w.WriteHeader(404)
	}
	return path, ok
}
func (a *archive) preview(w http.ResponseWriter, r *http.Request) {
	k := r.PathValue("key")
	if _, ok := a.lookup(w, k); !ok {
		return
	}
	f, err := a.root.Open("previews/" + k + ".webp")
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	w.Header().Set("Content-Type", "image/webp")
	w.Header().Set("Cache-Control", "public, max-age=3600")
	io.Copy(w, f)
}

func (a *archive) download(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	k := r.PathValue("key")
	path, ok := a.lookup(w, k)
	if !ok {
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
	if os.Getenv("PHOTO_TRUST_PROXY") == "1" && net.ParseIP(ip).IsLoopback() {
		client := net.ParseIP(r.Header.Get("X-Real-IP"))
		if client == nil {
			w.WriteHeader(400)
			return
		}
		ip = client.String()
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
	var used int
	if err = a.db.QueryRowContext(r.Context(), "SELECT count(*) FROM access WHERE ip=? AND success=1 AND at>?", ip, time.Now().Unix()-3600).Scan(&used); err != nil {
		w.WriteHeader(500)
		return
	}
	var size int64
	verified := used < limit
	if verified {
		h := sha256.New()
		size, err = io.Copy(h, f)
		if err != nil || fmt.Sprintf("%x", h.Sum(nil)) != k {
			http.NotFound(w, r)
			return
		}
		if _, err = f.Seek(0, io.SeekStart); err != nil {
			w.WriteHeader(500)
			return
		}
	}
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
	if count >= limit {
		w.Header().Set("Retry-After", strconv.FormatInt(oldest+3600-now, 10))
		w.WriteHeader(429)
		return
	}
	if !verified {
		w.Header().Set("Retry-After", "1")
		w.WriteHeader(429)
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
