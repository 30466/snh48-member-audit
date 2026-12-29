package main

import (
	"crypto/sha256"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestArchive(t *testing.T) {
	t.Setenv("PHOTO_TRUST_PROXY", "0")
	t.Setenv("PHOTO_STATE_DIR", "")
	t.Setenv("PHOTO_MANIFEST_DIR", "")
	root := t.TempDir()
	key := fmt.Sprintf("%x", sha256.Sum256([]byte("file")))
	path := "images/" + key[:2] + "/" + key + ".jpg"
	must := func(err error) {
		if err != nil {
			t.Fatal(err)
		}
	}
	must(os.MkdirAll(filepath.Dir(filepath.Join(root, path)), 0700))
	must(os.WriteFile(filepath.Join(root, "allow.json"), []byte(fmt.Sprintf("[[%q,%q]]", key, path)), 0600))
	a, err := newArchive(root)
	must(err)
	defer a.db.Close()
	defer a.root.Close()
	check := func(ip, k string, status int) {
		r := httptest.NewRequest("POST", "/api/archive/"+k, nil)
		r.RemoteAddr = ip + ":32000"
		r.SetPathValue("key", k)
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		a.download(w, r)
		if w.Code != status || status == 200 && w.Body.String() != "file" {
			t.Fatalf("status %d expected %d", w.Code, status)
		}
	}
	ip := "127.0.0.1"
	check(ip, "bogus", 404)
	must(os.WriteFile(filepath.Join(root, path), []byte("bad"), 0600))
	check(ip, key, 404)
	must(os.WriteFile(filepath.Join(root, path), []byte("file"), 0600))
	for i := 0; i < 500; i++ {
		check(ip, key, 200)
	}
	check(ip, key, 429)
	check("127.0.0.2", key, 200)
	t.Setenv("PHOTO_TRUST_PROXY", "1")
	forwarded := func(peer, client string, want int) {
		r := httptest.NewRequest("POST", "/api/archive/"+key, nil)
		r.RemoteAddr = peer + ":12345"
		r.SetPathValue("key", key)
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("X-Real-IP", client)
		w := httptest.NewRecorder()
		a.download(w, r)
		if w.Code != want {
			t.Fatalf("forwarded %d want %d", w.Code, want)
		}
	}
	forwarded(ip, "invalid", 400)
	forwarded(ip, "192.0.2.1", 200)
	forwarded("192.0.2.2", ip, 200)
	forwarded(ip, ip, 429)
	t.Setenv("PHOTO_TRUST_PROXY", "0")
	_, err = a.db.Exec("UPDATE access SET at=at-3601")
	must(err)
	check(ip, key, 200)
	must(os.MkdirAll(filepath.Join(root, "previews"), 0700))
	must(os.WriteFile(filepath.Join(root, "previews", key+".webp"), []byte("preview"), 0600))
	r := httptest.NewRequest("GET", "/api/preview/"+key, nil)
	r.SetPathValue("key", key)
	w := httptest.NewRecorder()
	a.preview(w, r)
	if w.Code != 200 || w.Body.String() != "preview" {
		t.Fatal("preview")
	}
	must(os.WriteFile(filepath.Join(root, "allow.json"), []byte("[]"), 0600))
	check(ip, key, 404)
}
