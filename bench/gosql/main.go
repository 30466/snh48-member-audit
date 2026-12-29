// Local experiment: SQLite holds the search index and all card payloads.
// Only filter dimensions, sort order and member labels persist in Go.
package main

import (
	"database/sql"
	"encoding/binary"
	"encoding/json"
	"fmt"
	_ "github.com/mattn/go-sqlite3"
	"log"
	"net/http"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"
)

type member struct {
	ID                any
	Name              string
	Values            []string
	First             int
	Visible, Archived bool
}

var data struct {
	Keys, Dims  []string
	Dict, Order [][]string
	Groups      [][]int
	Members     []member
}
var db *sql.DB

type obj = map[string]any
type set = map[string]bool
type match struct {
	src, meta, choice int
	kind, year        string
	seen              bool
}
type hit struct{ mid, pid, code int }
type detail struct {
	Preview  string
	Key      *string
	URLs     []string
	State    string
	Day      *string
	Official *bool
}

func (d detail) render(m match, code int, types bool) obj {
	g := data.Groups[code]
	s, v, c := data.Dict[g[m.src]], data.Dict[g[m.meta]], data.Dict[g[m.choice]]
	t := s[1]
	if types {
		t = c[1]
	}
	o := obj{"kind": m.kind, "type": t, "source": s[0], "year": m.year, "state": d.State, "key": d.Key, "preview": d.Preview}
	if d.Day != nil {
		o["day"] = *d.Day
	}
	if d.Official != nil {
		o["official"] = *d.Official
	}
	if d.Key == nil {
		pos := m.src
		if s[0] == v[0] {
			pos = m.meta
		}
		url := d.Preview
		if pos < len(d.URLs) && d.URLs[pos] != "" {
			url = d.URLs[pos]
		}
		o["url"] = url
	}
	for i := 3; i < 7; i++ {
		o[data.Dims[i]] = v[i]
	}
	return o
}

// Source may come from a sibling variant. All other criteria must hold on one variant.
func classify(g []int, filter [7]set, details bool, seen []set) match {
	src, choice, dated := -1, -1, -1
	for i, x := range g {
		v := data.Dict[x]
		if src < 0 && (filter[0] == nil || filter[0][v[0]]) {
			src = i
		}
		if dated < 0 && v[2] != "" {
			dated = i
		}
	}
	for i, x := range g {
		v := data.Dict[x]
		bad := -1
		if src < 0 {
			bad = 0
		}
		for j := 1; j < 7; j++ {
			if filter[j] != nil && !filter[j][v[j]] {
				if bad >= 0 {
					bad = -2
					break
				}
				bad = j
			}
		}
		if bad == -2 {
			continue
		}
		if bad == -1 && choice == -1 {
			choice = i
		}
		if bad <= 0 {
			for _, y := range g {
				seen[0][data.Dict[y][0]] = true
			}
		}
		for j := 1; j < 7; j++ {
			if bad == -1 || bad == j {
				seen[j][v[j]] = true
			}
		}
	}
	meta := choice
	if !details && dated >= 0 {
		meta = dated
	}
	m := match{src: src, meta: meta, choice: choice, seen: true}
	if choice >= 0 {
		m.year = data.Dict[g[meta]][2]
		m.kind = data.Dict[g[src]][7]
		if filter[1] != nil {
			m.kind = data.Dict[g[choice]][7]
		}
	}
	return m
}
func gallery(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	id := q.Get("id")
	mode := q.Get("mode")
	square := mode == "square" && id == ""
	n := len(data.Keys)
	seen := make([]set, n+7)
	for i := range seen {
		seen[i] = set{}
	}
	var filter [7]set
	details := false
	for i, k := range data.Dims {
		for _, x := range strings.Split(q.Get(k), "|") {
			if x != "" {
				if filter[i] == nil {
					filter[i] = set{}
				}
				filter[i][x] = true
				if i > 0 {
					details = true
				}
			}
		}
	}
	for _, m := range data.Members {
		if !m.Visible || mode == "archive" && !m.Archived {
			continue
		}
		miss := -1
		for i, k := range data.Keys {
			if x := q.Get(k); x != "" && x != m.Values[i] {
				if miss != -1 {
					miss = -2
					break
				}
				miss = i
			}
		}
		for i, x := range m.Values {
			if i == 0 || miss == -1 || miss == i {
				seen[i][x] = true
			}
		}
	}
	sqlText := "SELECT mid,codes FROM members WHERE 1"
	args := []any{}
	if id != "" {
		sqlText += " AND public_id=?"
		args = append(args, id)
	}
	if mode == "archive" {
		sqlText += " AND archived=1"
	}
	if term := strings.ToLower(strings.Join(strings.Fields(q.Get("q")), "")); term != "" {
		sqlText += " AND instr(search,?)>0"
		args = append(args, term)
	}
	for i, k := range data.Keys {
		if v := q.Get(k); v != "" {
			sqlText += fmt.Sprintf(" AND f%d=?", i)
			args = append(args, v)
		}
	}
	fail := func() { http.Error(w, "query failed", 500) }
	rows, err := db.QueryContext(r.Context(), sqlText+" ORDER BY mid", args...)
	if err != nil {
		fail()
		return
	}
	defer rows.Close()
	matches := make([]match, len(data.Groups))
	counts := make([]int, len(data.Members))
	byYear := map[string][]hit{}
	hits := []hit{}
	for rows.Next() {
		var mid int
		var codes sql.RawBytes
		if rows.Scan(&mid, &codes) != nil {
			fail()
			return
		}
		cover := -1
		avatar := false
		for i := 0; i < len(codes); i += 4 {
			code := int(int32(binary.LittleEndian.Uint32(codes[i:])))
			if code < 0 {
				code = ^code
			} else if mode == "archive" {
				continue
			}
			m := &matches[code]
			if !m.seen {
				*m = classify(data.Groups[code], filter, details, seen[n:])
			}
			if m.choice < 0 {
				continue
			}
			h := hit{mid, data.Members[mid].First + i/4, code}
			if square {
				byYear[m.year] = append(byYear[m.year], h)
				continue
			}
			if cover < 0 || !avatar && m.kind == "avatar" {
				cover = len(hits)
				avatar = m.kind == "avatar"
			}
			counts[mid]++
			if id != "" {
				hits = append(hits, h)
			} else if cover == len(hits) {
				if counts[mid] == 1 {
					hits = append(hits, h)
				} else {
					hits[len(hits)-1] = h
				}
			}
		}
	}
	if rows.Err() != nil {
		fail()
		return
	}
	if square {
		years := []string{}
		for y := range byYear {
			years = append(years, y)
		}
		sort.Sort(sort.Reverse(sort.StringSlice(years)))
		for _, y := range years {
			hits = append(hits, byYear[y]...)
		}
	}
	total := len(hits)
	if id != "" && total > 0 {
		total = 1
	}
	pages := (total + 19) / 20
	page, _ := strconv.Atoi(q.Get("page"))
	page = max(1, min(pages, page))
	start, limit := (page-1)*20, 20
	if id != "" {
		limit = len(hits)
	}
	items := []obj{}
	if len(hits) > 0 {
		ids := make([]int, len(hits))
		for i, h := range hits {
			ids[i] = h.pid
		}
		raw, _ := json.Marshal(ids)
		pageRows, err := db.QueryContext(r.Context(), "WITH page AS MATERIALIZED (SELECT key,value FROM json_each(?) ORDER BY key LIMIT ? OFFSET ?) SELECT page.key,body FROM page JOIN details ON pid=page.value ORDER BY page.key", string(raw), limit, start)
		if err != nil {
			fail()
			return
		}
		defer pageRows.Close()
		album := []obj{}
		var entry obj
		hasAvatar := false
		for pageRows.Next() {
			var pos int
			var body []byte
			var d detail
			if pageRows.Scan(&pos, &body) != nil || json.Unmarshal(body, &d) != nil {
				fail()
				return
			}
			h := hits[pos]
			m := data.Members[h.mid]
			v := matches[h.code]
			if id == "" || entry == nil {
				entry = obj{"id": m.ID, "name": m.Name, "group": m.Values[0]}
				items = append(items, entry)
			}
			if square {
				entry["photo"] = d.render(v, h.code, filter[1] != nil)
				continue
			}
			entry["count"] = counts[h.mid]
			if id == "" || len(album) == 0 || !hasAvatar && v.kind == "avatar" {
				entry["cover"] = d.Preview
				hasAvatar = v.kind == "avatar"
			}
			if id != "" {
				album = append(album, d.render(v, h.code, filter[1] != nil))
			}
		}
		if pageRows.Err() != nil {
			fail()
			return
		}
		if id != "" && entry != nil {
			entry["photos"] = album
		}
	}
	opts, photoOpts := obj{}, obj{}
	for i, list := range data.Order {
		a := []string{}
		for _, x := range list {
			if seen[i][x] {
				a = append(a, x)
			}
		}
		if i < n {
			opts[data.Keys[i]] = a
		} else {
			photoOpts[data.Dims[i-n]] = a
		}
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(obj{"total": total, "items": items, "pages": pages, "page": page, "options": opts, "photoOptions": photoOpts})
}
func openCatalog() {
	var err error
	db, err = sql.Open("sqlite3", "file:local/gallery-bench.sqlite?mode=ro&immutable=1&_cache_size=-2048")
	if err != nil {
		log.Fatal(err)
	}
	db.SetMaxOpenConns(2)
	db.SetMaxIdleConns(2)
	var b []byte
	if err = db.QueryRow("SELECT body FROM metadata").Scan(&b); err != nil {
		log.Fatal(err)
	}
	if err = json.Unmarshal(b, &data); err != nil {
		log.Fatal(err)
	}
	http.HandleFunc("GET /api/gallery", gallery)
}
func main() {
	addr := "127.0.0.1:18828"
	if os.Getenv("ARCHIVE_ONLY") != "1" {
		openCatalog()
	} else {
		addr = "127.0.0.1:18830"
	}
	if path := os.Getenv("BENCH_ARCHIVE"); path != "" {
		a, err := newArchive(path)
		if err != nil {
			log.Fatal(err)
		}
		http.HandleFunc("POST /api/archive/{key}", a.download)
	}
	s := http.Server{Addr: addr, ReadHeaderTimeout: 5 * time.Second, WriteTimeout: 90 * time.Second}
	log.Fatal(s.ListenAndServe())
}
