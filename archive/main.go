package main

import (
	"log"
	"net/http"
	"os"
	"time"
)

func main() {
	dir := os.Getenv("PHOTO_DATA_DIR")
	if dir == "" {
		dir = "local"
	}
	a, err := newArchive(dir)
	if err != nil {
		log.Fatal(err)
	}
	defer a.db.Close()
	defer a.root.Close()
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/archive/{key}", a.download)
	mux.HandleFunc("GET /api/preview/{key}", a.preview)
	s := http.Server{Addr: "127.0.0.1:18810", Handler: mux, ReadTimeout: 10 * time.Second, WriteTimeout: 90 * time.Second, IdleTimeout: 30 * time.Second}
	log.Fatal(s.ListenAndServe())
}
