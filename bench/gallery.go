// Read-only gallery query experiment. Run behind loopback only.
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"time"
)

type variant struct {
	ID  int
	URL string
}
type photo struct {
	Base               json.RawMessage
	Preview, Kind, URL string
	Variants           []variant
}
type member struct {
	ID           any
	Name, Search string
	Values       []string
	Photos       []photo
}

var data struct {
	Keys, Dims  []string
	Dict, Order [][]string
}
var rows []member

type obj = map[string]any
type set = map[string]bool
type hit struct {
	m                 *member
	p                 *photo
	src, meta, choice int
}

func (h hit) render(source, types bool) obj {
	p := h.p
	s, v, c := data.Dict[p.Variants[h.src].ID], data.Dict[p.Variants[h.meta].ID], data.Dict[p.Variants[h.choice].ID]
	kind, t := p.Kind, s[1]
	if types {
		kind, t = c[7], c[1]
	} else if source {
		kind = s[7]
	}
	url := p.Variants[h.src].URL
	if s[0] == v[0] {
		url = p.Variants[h.meta].URL
	}
	if url == "" {
		url = p.URL
	}
	var o obj
	json.Unmarshal(p.Base, &o)
	o["kind"], o["source"], o["preview"], o["type"] = kind, s[0], p.Preview, t
	if url != "" {
		o["url"] = url
	}
	o["year"] = v[2]
	for i := 3; i < 7; i++ {
		o[data.Dims[i]] = v[i]
	}
	return o
}
func gallery(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	id := q.Get("id")
	mode := q.Get("mode")
	square := mode == "square" && id == ""
	term := strings.ToLower(strings.Join(strings.Fields(q.Get("q")), ""))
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
	byYear := map[string][]hit{}
	items := []obj{}
	page, _ := strconv.Atoi(q.Get("page"))
	total := 0
	for mi := range rows {
		m := &rows[mi]
		available := false
		for i := range m.Photos {
			if mode != "archive" || m.Photos[i].URL == "" {
				available = true
				break
			}
		}
		if !available {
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
		if miss != -1 || id != "" && fmt.Sprint(m.ID) != id || !strings.Contains(m.Search, term) {
			continue
		}
		count := 0
		cover := ""
		avatar := false
		photos := []obj{}
		for pi := range m.Photos {
			p := &m.Photos[pi]
			if mode == "archive" && p.URL != "" {
				continue
			}
			src, choice, dated := -1, -1, -1
			for i, x := range p.Variants {
				v := data.Dict[x.ID]
				if src < 0 && (filter[0] == nil || filter[0][v[0]]) {
					src = i
				}
				if dated < 0 && v[2] != "" {
					dated = i
				}
			}
			for i, x := range p.Variants {
				v := data.Dict[x.ID]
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
					for _, y := range p.Variants {
						seen[n][data.Dict[y.ID][0]] = true
					}
				}
				for j := 1; j < 7; j++ {
					if bad == -1 || bad == j {
						seen[n+j][v[j]] = true
					}
				}
			}
			if choice < 0 {
				continue
			}
			meta := choice
			if !details && dated >= 0 {
				meta = dated
			}
			h := hit{m, p, src, meta, choice}
			if square {
				year := data.Dict[p.Variants[meta].ID][2]
				byYear[year] = append(byYear[year], h)
				total++
				continue
			}
			kind := p.Kind
			if filter[1] != nil {
				kind = data.Dict[p.Variants[choice].ID][7]
			} else if filter[0] != nil {
				kind = data.Dict[p.Variants[src].ID][7]
			}
			if count == 0 || !avatar && kind == "avatar" {
				cover = p.Preview
				avatar = kind == "avatar"
			}
			count++
			if id != "" {
				photos = append(photos, h.render(filter[0] != nil, filter[1] != nil))
			}
		}
		if count > 0 {
			o := obj{"id": m.ID, "name": m.Name, "group": m.Values[0], "cover": cover, "count": count}
			if id != "" {
				o["photos"] = photos
			}
			items = append(items, o)
			total++
		}
	}
	pages := (total + 19) / 20
	page = max(1, min(pages, page))
	start := (page - 1) * 20
	if square {
		years := []string{}
		for y := range byYear {
			years = append(years, y)
		}
		sort.Sort(sort.Reverse(sort.StringSlice(years)))
		for _, y := range years {
			for _, h := range byYear[y] {
				if start > 0 {
					start--
					continue
				}
				if len(items) == 20 {
					break
				}
				items = append(items, obj{"id": h.m.ID, "name": h.m.Name, "group": h.m.Values[0], "photo": h.render(filter[0] != nil, filter[1] != nil)})
			}
		}
	} else {
		items = items[start:min(total, start+20)]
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
func main() {
	f, err := os.Open("local/bench.json")
	if err != nil {
		log.Fatal(err)
	}
	d := json.NewDecoder(f)
	if err = d.Decode(&data); err != nil {
		log.Fatal(err)
	}
	for {
		var m member
		err = d.Decode(&m)
		if err == io.EOF {
			break
		}
		if err != nil {
			log.Fatal(err)
		}
		rows = append(rows, m)
	}
	f.Close()
	runtime.GC()
	http.HandleFunc("GET /api/gallery", gallery)
	s := http.Server{Addr: "127.0.0.1:18828", ReadHeaderTimeout: 5 * time.Second}
	log.Fatal(s.ListenAndServe())
}
