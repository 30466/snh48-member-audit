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
	for i := 0; i < 100; i++ {
		check(ip, key, 200)
	}
	check(ip, key, 429)
	check("127.0.0.2", key, 200)
	_, err = a.db.Exec("UPDATE access SET at=at-3601")
	must(err)
	check(ip, key, 200)
}
