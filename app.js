"use strict";
const $ = id => document.getElementById(id);
const onlineHost = location.protocol === "https:" && !location.hostname.endsWith(".github.io");
const server = onlineHost && ["/", "/index.html"].includes(location.pathname);
let photos = [], filtered = [], shown = 0, local = false, generation = 0, reportSeq = 0;
const urls = new Set();
function el(tag, text, css) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (css) node.className = css;
  return node;
}
function revoke() {
  for (const url of urls) URL.revokeObjectURL(url);
  urls.clear();
}
function welcome(text) {
  generation++;
  reportSeq++;
  $("modal").close();
  $("detail").replaceChildren();
  revoke();
  photos = filtered = [];
  $("files").value = $("search").value = "";
  for (const id of ["album","author","month","grid","ranking","health","stats","who","total"]) $(id).replaceChildren();
  $("desk").hidden = $("exit").hidden = $("manage").hidden = true;
  $("welcome").hidden = false;
  $("notice").textContent = text;
}
async function api(path, post = false) {
  if (!server) throw Error("길드 전용 주소에서 열어 주세요.");
  const start = generation;
  const res = await fetch(path, {method: post ? "POST" : "GET", mode:"same-origin",
    headers: post ? {"X-Epphi":"1"} : {}, cache:"no-store", redirect:"error"});
  if (start !== generation) throw Error("화면이 바뀌었어요.");
  if ([401,403].includes(res.status)) {
    welcome(res.status === 403 ? "길드 가입 상태와 열람 역할을 확인해 주세요." : "길드 앨범을 보려면 Discord로 로그인해 주세요.");
    throw Error("접근 권한을 확인해 주세요.");
  }
  if (res.status === 409) throw Error("작업이 진행 중이거나 백업 설정이 필요해요.");
  if (!res.ok) throw Error("잠시 후 다시 시도해 주세요.");
  return res.json();
}
function dialog(...nodes) {
  $("modal").classList.remove("photo");
  $("detail").replaceChildren(...nodes);
  $("modal").showModal();
}
$("close").onclick = () => $("modal").close();
$("modal").onclose = () => $("detail").replaceChildren();
const access = "길드 Discord에서 !아카이브 를 입력한 뒤 에삐가 보내는 버튼으로 로그인하세요. 가입과 역할 확인을 마친 길드원만 볼 수 있어요.";
$("guide").onclick = () => dialog(el("h2","사진첩 이용 안내"),el("h3","내 백업 보기"),
  el("p","복구한 폴더에서 .jsonl 파일과 files 폴더가 함께 있는 위치 또는 그 상위 폴더를 선택하세요. 원본은 기기 안에서만 읽어요. 암호화된 저장소는 먼저 복구가 필요해요."),
  el("h3","길드 사진 보기"),el("p",access));
$("login").onclick = () => {
  if (server) location.assign("/login");
  else dialog(el("h2","길드 앨범 열기"),el("p",access),
    el("p","여기서는 로그인 정보나 디스코드 토큰을 받지 않아요. 서버 초대도 이루어지지 않아요."));
};
$("exit").onclick = async () => {
  if (!local) {
    try { await api("/logout",true); }
    catch { welcome("로그아웃을 확인하지 못했어요. 공용 기기에서는 사이트 쿠키를 지워 주세요."); return; }
  }
  welcome("사진첩을 닫았어요.");
};
// Preserve Discord snowflakes when parsing the JSONL produced by the backup tool.
function parse(text) {
  return JSON.parse(text.replace(/("(?:author|id)"\s*:\s*)(\d{15,22})(?=\s*[,}])/g, '$1"$2"'));
}
function kst(date) {
  return new Date(new Date(date).getTime() + 32400000).toISOString().slice(0,19);
}
async function offline(files) {
  const paths = new Map(), manifests = new Map();
  for (const file of files) {
    const path = file.webkitRelativePath;
    paths.set(path,file);
    if (!path.endsWith(".jsonl")) continue;
    const folder = path.slice(0, path.lastIndexOf("/")+1);
    if (!manifests.has(folder) || manifests.get(folder).name < file.name) manifests.set(folder,file);
  }
  if (!manifests.size) throw Error("복구한 폴더에 .jsonl 파일이 있는지 확인해 주세요.");
  const list = [];
  let missing = 0;
  for (const [folder,file] of manifests) {
    const meta = paths.get(folder + "album.json");
    const name = meta ? parse(await meta.text()).name : folder.split("/").at(-2);
    const state = paths.get(folder.split("/").slice(0,-2).join("/")+"/state.json");
    const tags = state ? parse(await state.text()).tags : {};
    for (const line of (await file.text()).split("\n")) {
      if (!line.trim()) continue;
      const m = parse(line);
      for (const a of m.attachments) {
        const ext = /\.(jpe?g|png|gif|webp|avif)$/i.exec(a.filename);
        if (!ext || !/^\d+$/.test(a.id)) continue;
        const raw = paths.get(folder+"files/"+a.id);
        if (!raw || raw.size !== a.size) {missing++; continue;}
        const type = "image/" + ext[1].toLowerCase().replace(/^jpg$/,"jpeg");
        list.push({id:String(a.id), album:name, date:kst(m.created_at), by:"기록자 "+String(m.author).slice(-6),
          tags:tags?.[a.id] || [], blob:raw.slice(0,raw.size,type), spoiler:a.filename.startsWith("SPOILER_")});
      }
    }
  }
  return {photos:list, name:"이 기기에서 열었어요", missing};
}
$("folder").onclick = () => $("files").click();
$("files").onchange = async () => {
  if (!$("files").files.length) return;
  $("notice").textContent = "이 기기에서 사진 목록을 확인하고 있어요…";
  try { openAlbum(await offline($("files").files), true); }
  catch { $("notice").textContent = "복구한 .jsonl과 files 폴더가 있는지 확인해 주세요."; }
  $("files").value = "";
};
function options(id, label, values) {
  const unique = [...new Set(values)].sort((a,b) => a.localeCompare(b,"ko"));
  if (id === "month") unique.reverse();
  $(id).replaceChildren(new Option(label,""),...unique.map(v => new Option(v,v)));
  $(id).onchange = filter;
}
function openAlbum(data, fromDisk) {
  generation++;
  local = fromDisk;
  photos = data.photos.sort((a,b)=>b.date.localeCompare(a.date));
  $("welcome").hidden = true;
  $("desk").hidden = $("exit").hidden = false;
  $("title").textContent = local ? "내 백업" : "길드 앨범";
  $("who").textContent = data.name + (data.pending ? " · 동기화 중" : "") + (data.missing ? " · 누락 "+data.missing+"장" : "");
  $("manage").hidden = !data.admin;
  document.querySelector('[data-section="ranking"]').hidden = local;
  const list = el("ol");
  for (const [name,level,title,tries] of data.ranks || []) list.append(el("li",name+" · +"+level+" "+title+" · "+tries+"번 도전"));
  $("ranking").replaceChildren(el("h2","강화 순위"),list.children.length ? list : el("p","아직 도전한 사람이 없어요."));
  options("album","모든 앨범",photos.map(p=>p.album));
  options("month","모든 달",photos.map(p=>p.date.slice(0,7)));
  options("author",local?"모든 기록자":"모든 기여자",photos.map(p=>p.by));
  section("gallery");
  filter();
}
function filter() {
  const words = $("search").value.trim().toLowerCase().split(/\s+/);
  const {album,month,author} = Object.fromEntries(["album","month","author"].map(k=>[k,$(k).value]));
  filtered = photos.filter(p => (!album || album === p.album) && p.date.startsWith(month) &&
    (!author || author === p.by) && words.every(t => [p.album,p.date,p.by,...p.tags.map(x=>"#"+x)].join(" ").toLowerCase().includes(t)));
  $("total").textContent = filtered.length ? filtered.length.toLocaleString()+"장 · 최신순" :
    photos.length ? "조건에 맞는 사진이 없어요." : "아직 열 수 있는 사진이 없어요.";
  $("random").disabled = !filtered.length;
  $("grid").replaceChildren();
  revoke();
  shown = 0;
  more();
}
function urlFor(p, query = "") {
  if (!local) return "/api/image/"+p.id+query;
  if (!urls.has(p.url)) { p.url = URL.createObjectURL(p.blob); urls.add(p.url); }
  return p.url;
}
function more() {
  for (const p of filtered.slice(shown,shown+24)) {
    const card = el("button",undefined,"card"), frame = el("div",undefined,"frame");
    if (p.spoiler) frame.textContent = "스포일러 · 눌러서 보기";
    else {
      const img = el("img");
      img.alt = p.album+" 사진";
      img.loading = "lazy";
      img.onerror = () => frame.replaceChildren("미리보기 없음");
      img.src = urlFor(p);
      frame.append(img);
    }
    card.append(frame,el("span",p.album+" · "+p.by),el("small",p.date.slice(0,10)));
    card.onclick = () => detail(p);
    $("grid").append(card);
    shown++;
  }
  $("more").hidden = shown >= filtered.length;
}
function detail(p, reveal = false) {
  const content = el("div"), caption = el("p",[p.album,p.date.slice(0,10),p.by,...p.tags.map(t=>"#"+t)].join(" · "));
  dialog(content,caption);
  $("modal").classList.add("photo");
  if (p.spoiler && !reveal) {
    const show = el("button","스포일러 보기");
    show.onclick = () => detail(p,true);
    content.append(show);
    return;
  }
  const img = el("img"), link = el("a","원본 저장","link");
  img.alt = p.album+" 원본 미리보기";
  img.onerror = () => content.replaceChildren("사진을 불러오지 못했어요.");
  img.src = urlFor(p,"?large=1&reveal=1");
  link.href = urlFor(p,"?download=1&reveal=1");
  link.download = "photo-"+p.id+(local ? "."+p.blob.type.slice(6) : "");
  content.append(img);
  $("detail").append(link);
}
$("more").onclick = more;
$("random").onclick = () => detail(filtered[Math.floor(Math.random()*filtered.length)]);
$("search").oninput = filter;
async function report(current) {
  const seq = ++reportSeq;
  $("last").classList.toggle("active",!current);
  $("this").classList.toggle("active",current);
  const box = $("stats");
  box.textContent = "기록을 모으는 중이에요…";
  try {
    let row;
    if (local) {
      const now = new Date(Date.now()+32400000);
      now.setUTCDate(1);
      if (!current) now.setUTCMonth(now.getUTCMonth()-1);
      const month = now.toISOString().slice(0,7);
      const entries = photos.filter(p => p.date.startsWith(month));
      row = {month,files:entries.length,people:new Set(entries.map(p=>p.by)).size,
        albums:new Set(entries.map(p=>p.album)).size};
    } else row = await api("/api/month?period="+(current ? "이번달" : "지난달"));
    if (seq !== reportSeq) return;
    const metrics = el("div",undefined,"metrics");
    for (const [label,value] of [[local?"앨범":"메시지",row.albums ?? row.messages],
        [local?"사진":"첨부 파일",row.files],[local?"기록자":"참여자",row.people]]) {
      const item = el("p",label);
      item.append(el("b",value.toLocaleString()));
      metrics.append(item);
    }
    box.replaceChildren(el("h2",row.month+" 월간결산"),metrics);
    if (!local) {
      box.append(el("p","모두에게 공개된 일반 채널 기준 · 앨범과 봇 메시지 제외"));
      for (const [title,values] of [["많이 쓴 말",row.words],["자주 쓴 이모지",row.emoji]]) {
        if (!values.length) continue;
        box.append(el("h3",title),el("p",values.map(([s,n])=>s+" × "+n).join("　")));
      }
      box.append(el("h3","시간대별 대화량 · 한국 시간"));
      for (let h=0;h<24;h++) {
        const bar = el("progress"), line = el("div",String(h).padStart(2,"0")+"시");
        bar.max = Math.max(...row.hours,1);
        bar.value = row.hours[h];
        line.append(bar,String(bar.value));
        box.append(line);
      }
    }
  } catch (err) { if (seq === reportSeq) box.textContent = err.message; }
}
async function health(action = "") {
  if (local) return;
  $("backup").disabled = $("verify").disabled = true;
  try {
    const r = await api("/api/admin"+action,!!action);
    const field = (label,v) => el("p",label+" · "+(v ?? "기록 없음"));
    $("health").replaceChildren(el("h2",!r.enabled?"백업 설정 필요":r.busy?"작업 중":"백업 관리"),
      field("데이터",r.store),field("최근 확인",r.success),field("커밋",r.commit),
      field("첨부 용량",r.bytes == null ? null : (r.bytes/1048576).toFixed(1)+" MiB"),
      field("검증 시각",r.verified),field("검증한 파일",r.verified_files),field("오류",r.error || "없음"));
    $("backup").disabled = $("verify").disabled = !r.enabled || r.busy;
  } catch(err) { $("health").textContent = err.message; }
}
function section(id) {
  for (const btn of $("nav").children) {
    const active = btn.dataset.section === id;
    btn.classList.toggle("active",active);
    $(btn.dataset.section).hidden = !active;
  }
  if (id === "report") report(true);
  if (id === "admin") health();
}
for (const btn of $("nav").children) btn.onclick = () => section(btn.dataset.section);
$("last").onclick = () => report(false);
$("this").onclick = () => report(true);
$("backup").onclick = () => health("/backup");
$("verify").onclick = () => health("/verify");
$("refresh").onclick = () => health();
if (server) {
  $("login").textContent = "Discord로 로그인";
  $("folder").disabled = true;
  api("/api/album").then(data=>openAlbum(data,false)).catch(()=>{
    if (!generation) $("notice").textContent = "서버 상태를 확인해 주세요.";
  }).finally(()=>{ $("folder").disabled = false; });
  window.addEventListener("pageshow",event=>{ if (event.persisted && !local) location.reload(); });
}
