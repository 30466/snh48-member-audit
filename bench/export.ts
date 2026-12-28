import { index } from "../server.ts";
import { dims } from "../src/photoFilters.ts";
import { readFileSync,writeFileSync } from "node:fs";
const {people,files}=index(JSON.parse(readFileSync("local/catalog.json","utf8")));
const keys=Object.keys(people[0].values);
const sets=[...keys,...dims].map(()=>new Set<string>());
const dict:string[][]=[];
const ids=new Map<string,number>();
function entry(fields:string[]){
 const key=JSON.stringify(fields);
 if(!ids.has(key)){ids.set(key,dict.length);dict.push(fields)}
 return ids.get(key)!;
}
const rows=people.map(m=>{
 const values=keys.map((k,i)=>{const x=m.values[k]||"";if(x)sets[i].add(x);return x});
 const photos=m.photos.filter(p=>p.state==="live"||p.key&&files.has(p.key)).map(({variants,source,year,url,kind,preview,...base})=>({
 base,preview,kind,url: url||"",variants:variants.map(v=>{
 const fields=dims.map((k,i)=>{if(v[k])sets[keys.length+i].add(v[k]);return v[k]});
 return {id:entry([...fields,v.kind]),url:v.url===url?"":v.url||""}
 })
 }));
 return {id:m.id,name:m.name,search:m.search,values,photos}
});
const order=sets.map((s,i)=>[...s].sort((a,b)=>dims[i-keys.length]==="era"?Number(b)-Number(a):a.localeCompare(b,"zh-CN",{numeric:true})));
writeFileSync("local/bench.json",[{keys,dims,dict,order},...rows].map(x=>JSON.stringify(x)).join("\n"),{mode:0o600})
