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
  clearMedia();
  for (const url of urls) URL.revokeObjectURL(url);
  urls.clear();
}
let reviewTimer, reviewState, reviewRequest = 0;
function clearReview() {
  clearTimeout(reviewTimer);
  reviewRequest++;
  reviewState = null;
  $("reviewDownload").hidden = $("reviewToggle").hidden = true;
  $("reviewStatus").textContent = "";
}
function welcome(text) {
  clearReview();
  generation++;
  reportSeq++;
  $("modal").close();
  revoke();
  $("detail").replaceChildren();
  photos = filtered = [];
  $("files").value = $("search").value = "";
  for (const id of ["album","author","month","grid","health","stats","who","total"]) $(id).replaceChildren();
  $("desk").hidden = $("exit").hidden = $("manage").hidden = true;
  $("welcome").hidden = false;
  $("notice").textContent = text;
}
async function api(path, post = false) {
  if (!server) throw Error("서버 전용 주소에서 열어 주세요.");
  const start = generation;
  const res = await fetch(path, {method: post ? "POST" : "GET", mode:"same-origin",
    headers: post ? {"X-Epphi":"1"} : {}, cache:"no-store", redirect:"error"});
  if (start !== generation) throw Error("화면이 바뀌었어요.");
  if ([401,403].includes(res.status)) {
    welcome(res.status === 403 ? "서버 가입 상태와 열람 역할을 확인해 주세요." : "서버 앨범을 보려면 Discord로 로그인해 주세요.");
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
$("modal").onclose = () => {
  if ($("modal").open) return;
  for (const video of $("detail").querySelectorAll("video")) stopVideo(video);
  $("detail").replaceChildren();
};
const access = "Discord 서버에서 !아카이브 명령을 입력한 뒤 에삐가 보내는 버튼으로 로그인하세요. 가입과 역할 확인을 마친 멤버만 볼 수 있어요.";
$("guide").onclick = () => dialog(el("h2","사진첩 이용 안내"),el("h3","내 백업 보기"),
  el("p","복구한 폴더에서 .jsonl 파일과 files 폴더가 함께 있는 위치 또는 그 상위 폴더를 선택하세요. 원본은 기기 안에서만 읽어요. 암호화된 저장소는 먼저 복구가 필요해요."),
  el("h3","GIF와 동영상"),el("p","GIF에 마우스를 올리거나 눌러 재생하세요. 동영상은 눌러서 열면 재생 위치와 음량을 조절할 수 있어요. 브라우저에서 지원하지 않는 형식은 원본 저장을 이용하세요."),
  el("h3","서버 앨범 보기"),el("p",access));
function ticketLogin() {
  const code = el("input"), submit = el("button","앨범 열기","primary");
  const note = el("p","서버에서 !아카이브 명령을 입력하고 ‘나만의 입장 코드 받기’를 눌러 주세요.");
  code.type="password";
  code.autocomplete="one-time-code";
  code.maxLength=16;
  code.placeholder="16자리 입장 코드";
  code.setAttribute("aria-label",code.placeholder);
  const actions=el("div",undefined,"actions");
  actions.append(code,submit);
  dialog(el("h2","앨범 입장 코드"),note,actions);
  code.focus();
  code.onkeydown=event=>{ if (event.key==="Enter") submit.click(); };
  submit.onclick=async()=>{
    if (!/^[0-9a-f]{16}$/i.test(code.value)) {
      note.textContent="Discord에서 받은 16자리 코드만 입력해 주세요.";
      return;
    }
    submit.disabled=true;
    try {
      const res=await fetch("/ticket",{method:"POST",headers:{"X-Epphi":"1","Content-Type":"text/plain"},body:code.value,mode:"same-origin",redirect:"error",cache:"no-store"});
      if (!res.ok) throw Error();
      location.replace("/");
    } catch {
      code.value="";
      note.textContent="만료되었거나 권한이 없어요. 새 코드를 받아 다시 시도해 주세요.";
      submit.disabled=false;
    }
  };
}
$("login").onclick = () => {
  if (server && document.body.dataset.login==="ticket") ticketLogin();
  else if (server) location.assign("/login");
  else dialog(el("h2","서버 앨범 열기"),el("p",access),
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
        const ext = /\.(jpe?g|png|gif|webp|avif|mp4|m4v|webm|mov)$/i.exec(a.filename);
        if (!ext || !/^\d+$/.test(a.id)) continue;
        const raw = paths.get(folder+"files/"+a.id);
        if (!raw || raw.size !== a.size) {missing++; continue;}
        const suffix = ext[1].toLowerCase();
        const type = types[suffix] || "image/" + suffix.replace(/^jpg$/,"jpeg");
        const kind = types[suffix] ? "video" : suffix === "gif" ? "gif" : "photo";
        list.push({id:String(a.id), album:name, date:kst(m.created_at), by:"기록자 "+String(m.author).slice(-6),
          tags:tags?.[a.id] || [], kind, ext:suffix, blob:raw.slice(0,raw.size,type), spoiler:a.filename.startsWith("SPOILER_")});
      }
    }
  }
  return {photos:list, name:"이 기기에서 열었어요", missing};
}
$("folder").onclick = () => $("files").click();
$("files").onchange = async () => {
  if (!$("files").files.length) return;
  $("notice").textContent = "이 기기에서 미디어 목록을 확인하고 있어요…";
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
  selectedKind = "";
  for (const p of data.photos) p.kind ||= "photo";
  photos = data.photos.sort((a,b)=>b.date.localeCompare(a.date));
  $("welcome").hidden = true;
  $("desk").hidden = $("exit").hidden = false;
  $("title").textContent = local ? "내 백업" : "서버 앨범";
  $("who").textContent = data.name + (data.pending ? " · 동기화 중" : "") + (data.missing ? " · 누락 "+data.missing+"개" : "");
  $("manage").hidden = !data.admin;
  options("album","모든 앨범",photos.map(p=>p.album));
  options("month","모든 달",photos.map(p=>p.date.slice(0,7)));
  options("author",local?"모든 기록자":"모든 기여자",photos.map(p=>p.by));
  section("gallery");
  filter();
}
function filter() {
  const words = $("search").value.trim().toLowerCase().split(/\s+/);
  const {album,month,author} = Object.fromEntries(["album","month","author"].map(k=>[k,$(k).value]));
  const matches = photos.filter(p => (!album || album === p.album) && p.date.startsWith(month) &&
    (!author || author === p.by) && words.every(t => [p.album,p.date,p.by,...p.tags.map(x=>"#"+x)].join(" ").toLowerCase().includes(t)));
  for (const btn of $("kinds").children) {
    const kind = btn.dataset.kind;
    const count = kind ? matches.filter(p=>p.kind===kind).length : matches.length;
    btn.setAttribute("aria-pressed",String(kind===selectedKind));
    btn.replaceChildren(labels[kind] || "전체",el("small",count.toLocaleString()));
  }
  filtered = selectedKind ? matches.filter(p=>p.kind===selectedKind) : matches;
  $("total").textContent = filtered.length ? filtered.length.toLocaleString()+"개 · 최신순" :
    photos.length ? "조건에 맞는 항목이 없어요." : "아직 열 수 있는 항목이 없어요.";
  $("random").disabled = !filtered.length;
  revoke();
  $("grid").replaceChildren();
  shown = 0;
  more();
}
function urlFor(p, query = "") {
  if (!local) return "/api/image/"+p.id+query;
  if (!urls.has(p.url)) { p.url = URL.createObjectURL(p.blob); urls.add(p.url); }
  return p.url;
}
const types = {mp4:"video/mp4",m4v:"video/mp4",mov:"video/quicktime",webm:"video/webm"};
const labels = {photo:"사진", gif:"GIF", video:"동영상"};
let selectedKind = "";
const lazyJobs = new WeakMap();
const observers = new IntersectionObserver(entries=>{
  for (const {target,isIntersecting} of entries) {
    if (!isIntersecting) continue;
    observers.unobserve(target);
    if (target.isConnected) lazyJobs.get(target)?.();
    lazyJobs.delete(target);
  }
}, {rootMargin:"150px"});
const pendingPreviews = new Set();
function clearMedia() {
  observers.disconnect();
  for (const stop of pendingPreviews) stop();
  for (const img of document.querySelectorAll(".motion")) img.removeAttribute("src");
  for (const video of $("detail").querySelectorAll("video")) stopVideo(video);
}
function stopVideo(v) {
  v.pause();
  v.removeAttribute("src");
  v.load();
}
function duration(seconds) {
  const s = Math.floor(seconds);
  return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].slice(s>=3600?0:1)
    .map((x,i)=>i?String(x).padStart(2,"0"):String(x)).join(":");
}
function frameCanvas(source,w,h) {
  const canvas = el("canvas");
  const ratio = Math.min(1,560/Math.max(w,h));
  canvas.width = Math.max(1,Math.round(w*ratio));
  canvas.height = Math.max(1,Math.round(h*ratio));
  canvas.getContext("2d").drawImage(source,0,0,canvas.width,canvas.height);
  return canvas;
}
function moviePoster(p, frame, badge) {
  const v = el("video");
  const cleanup = () => {
    pendingPreviews.delete(cleanup);
    clearTimeout(timeout);
    v.onloadedmetadata = v.onseeked = v.onloadeddata = v.onerror = null;
    stopVideo(v);
  };
  const timeout = setTimeout(cleanup,20000);
  pendingPreviews.add(cleanup);
  v.muted = true;
  v.playsInline = true;
  v.preload = "metadata";
  v.onloadedmetadata = () => {
    if (Number.isFinite(v.duration)) {
      badge.textContent = "▶ " + duration(v.duration);
      v.currentTime = Math.min(0.25, v.duration/3);
    }
  };
  v.onloadeddata = v.onseeked = () => {
    if (v.seeking || !v.videoWidth || v.readyState < 2) return;
    try { frame.prepend(frameCanvas(v,v.videoWidth,v.videoHeight)); }
    finally { cleanup(); }
  };
  v.onerror = cleanup;
  v.src = urlFor(p);
}
async function frozenGif(p,frame) {
  try {
    const bitmap = await createImageBitmap(p.blob);
    try { if (frame.isConnected) frame.prepend(frameCanvas(bitmap,bitmap.width,bitmap.height)); }
    finally { bitmap.close(); }
  } catch {
    if (frame.isConnected) frame.prepend("눌러서 재생");
  }
}
function gifHover(card,frame,p) {
  let motion, timer;
  const end = () => {
    clearTimeout(timer);
    if (motion) {
      motion.removeAttribute("src");
      motion.remove();
      motion = null;
    }
    frame.classList.remove("playing");
  };
  card.onpointerenter = e => {
    if (e.pointerType === "touch" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    timer = setTimeout(()=>{
      if (!card.isConnected || $("modal").open || !card.matches(":hover")) return;
      const img = motion = el("img",undefined,"motion");
      img.alt = "";
      img.onload = () => { if (img===motion) frame.classList.add("playing"); };
      img.onerror = () => { if (img===motion) end(); };
      frame.append(img);
      img.src = urlFor(p,"?play=1");
    },180);
  };
  card.onpointerleave = card.onpointercancel = end;
  card.addEventListener("click",end);
}
function previewCard(card,frame,p) {
  if (p.spoiler) {
    frame.textContent = labels[p.kind]+" 스포일러 · 눌러서 보기";
    return;
  }
  if (p.kind === "video") {
    const badge=el("b","▶ 동영상","badge");
    frame.classList.add("movie");
    const icon=el("i","▶","play");
    icon.setAttribute("aria-hidden","true");
    frame.append(icon,badge);
    lazyJobs.set(frame,()=>moviePoster(p,frame,badge));
    observers.observe(frame);
    return;
  }
  if (p.kind === "gif") {
    frame.append(el("b","GIF","badge"));
    gifHover(card,frame,p);
    if (local) {
      lazyJobs.set(frame,()=>frozenGif(p,frame));
      observers.observe(frame);
      return;
    }
  }
  const img = el("img");
  img.alt = p.kind==="gif" ? "" : p.album+" 사진";
  img.loading = "lazy";
  img.onerror = () => img.replaceWith("미리보기 없음");
  img.src = urlFor(p);
  frame.prepend(img);
}
function more() {
  for (const p of filtered.slice(shown,shown+24)) {
    const card = el("button",undefined,"card"), frame = el("div",undefined,"frame");
    previewCard(card,frame,p);
    card.append(frame,el("span",p.album+" · "+p.by),el("small",p.date.slice(0,10)));
    card.onclick = () => detail(p);
    $("grid").append(card);
    shown++;
  }
  $("more").hidden = shown >= filtered.length;
}
function detail(p, reveal = false) {
  const content = el("div"), caption = el("p",[labels[p.kind],p.album,p.date.slice(0,10),p.by,...p.tags.map(t=>"#"+t)].join(" · "));
  dialog(content,caption);
  $("modal").classList.add("photo");
  if (p.spoiler && !reveal) {
    const show = el("button","스포일러 보기");
    show.onclick = () => detail(p,true);
    content.append(show);
    return;
  }
  const link = el("a","원본 저장","link");
  link.href = urlFor(p,"?download=1&reveal=1");
  link.download = local ? (p.kind==="video"?"video-":"photo-")+p.id+"."+p.ext : "";
  $("detail").append(link);
  if (p.kind === "video") {
    const movie = el("video");
    movie.controls = movie.playsInline = true;
    movie.preload = "metadata";
    movie.setAttribute("aria-label",p.album+" 동영상");
    movie.onerror = () => {
      if (movie.hasAttribute("src")) content.replaceChildren("재생할 수 없어요. 원본을 저장해 기기의 플레이어에서 열어 주세요.");
    };
    content.append(movie);
    movie.src = urlFor(p,"?play=1&reveal=1");
    movie.play().catch(()=>{}); // Native controls remain usable if autoplay is blocked.
  } else {
    const img = el("img");
    img.alt = p.album+" "+labels[p.kind]+" 미리보기";
    img.onerror = () => content.replaceChildren("미리보기를 불러오지 못했어요. 원본 저장을 시도해 주세요.");
    img.src = urlFor(p,p.kind==="gif" ? "?play=1&reveal=1" : "?large=1&reveal=1");
    content.append(img);
  }
}
for (const btn of $("kinds").children) btn.onclick = () => {
  selectedKind = btn.dataset.kind;
  filter();
};
$("more").onclick = more;
$("random").onclick = () => detail(filtered[Math.floor(Math.random()*filtered.length)]);
$("search").oninput = filter;
async function report(period) {
  const seq = ++reportSeq;
  const periods = {last:"지난달",this:"이번달",recent:"최근30일"};
  for (const [id,label] of Object.entries(periods)) $(id).classList.toggle("active",period===label);
  const box = $("stats");
  box.textContent = "기록을 모으는 중이에요…";
  try {
    let row;
    if (local) {
      const end = Date.now(), now = new Date(end+32400000);
      now.setUTCDate(1);
      if (period==="지난달") now.setUTCMonth(now.getUTCMonth()-1);
      const month = period==="최근30일" ? "최근 30일" : now.toISOString().slice(0,7);
      const entries = photos.filter(p => {
        if (period!=="최근30일") return p.date.startsWith(month);
        const stamp = Date.parse(p.date);
        return stamp>=end-30*86400000 && stamp<end;
      });
      row = {month,files:entries.length,people:new Set(entries.map(p=>p.by)).size,
        albums:new Set(entries.map(p=>p.album)).size};
    } else row = await api("/api/month?period="+period);
    if (seq !== reportSeq) return;
    const metrics = el("div",undefined,"metrics");
    for (const [label,value] of [[local?"앨범":"메시지",row.albums ?? row.messages],
        [local?"미디어":"첨부 파일",row.files],[local?"기록자":"참여자",row.people]]) {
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
const currentYear = new Date(Date.now()+32400000).getUTCFullYear();
for (let year=currentYear;year>=2015;year--) $("reviewYear").append(new Option(year+"년",year));
async function refreshReview(action="") {
  if (local || $("manage").hidden || $("admin").hidden) return;
  const request = ++reviewRequest;
  clearTimeout(reviewTimer);
  const start = $("reviewStart"), toggle = $("reviewToggle"), download = $("reviewDownload");
  start.disabled = toggle.disabled = download.disabled = true;
  try {
    const state = await api("/api/admin/recap"+action,!!action);
    if (request!==reviewRequest) return;
    reviewState = state;
    const selected = state.year===Number($("reviewYear").value);
    $("reviewStatus").textContent = state.year ?
      state.year+"년 · "+(state.enabled ? "검토한 인기글을 고정했어요." : state.status) : "";
    start.disabled = !!state.busy;
    $("reviewYear").disabled = !!state.busy;
    toggle.hidden = !selected || !state.ready || !state.version || !state.can_pin;
    toggle.textContent = state.enabled ? "인기글 고정 해제" : "검토한 인기글 고정";
    download.hidden = !selected || !state.ready;
    toggle.disabled = download.disabled = false;
    if (state.busy) reviewTimer = setTimeout(()=>refreshReview(),8000);
  } catch (err) {
    if (request!==reviewRequest) return;
    $("reviewStatus").textContent = err.message;
    start.disabled = $("reviewYear").disabled = false;
    toggle.hidden = download.hidden = true;
  }
}
$("reviewYear").onchange = ()=>refreshReview();
$("reviewStart").onclick = ()=>refreshReview("/start?year="+$("reviewYear").value);
$("reviewDownload").onclick = async()=>{
  const seq = ++reviewRequest;
  $("reviewDownload").disabled = $("reviewToggle").disabled = $("reviewStart").disabled = true;
  $("reviewStatus").textContent = "검토용 파일을 만들고 있어요.";
  try {
    const res = await fetch("/api/admin/recap.zip",{mode:"same-origin",cache:"no-store",redirect:"error"});
    if (!res.ok || !res.headers.get("Content-Type")?.startsWith("application/zip")) throw Error();
    const data = await res.blob();
    if (seq!==reviewRequest) return;
    const a=el("a");
    a.href=URL.createObjectURL(data);
    a.download="epphi-review-"+reviewState.year+".zip";
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    await refreshReview();
  } catch {
    if (seq!==reviewRequest) return;
    $("reviewStatus").textContent="검토본을 받을 수 없어요. 로그인과 채널 권한을 확인해 주세요.";
    $("reviewDownload").disabled=$("reviewStart").disabled=false;
  }
};
$("reviewToggle").onclick = ()=>{
  if (!reviewState?.version) return;
  if (!reviewState.enabled && !confirm(reviewState.year+"년 결산에 검토한 인기글을 고정할까요? 해당 글을 표시할 수 없게 되면 통계만 보여줍니다.")) return;
  refreshReview((reviewState.enabled?"/disable":"/enable")+"?version="+encodeURIComponent(reviewState.version));
};
function section(id) {
  clearReview();
  for (const btn of $("nav").children) {
    const active = btn.dataset.section === id;
    btn.classList.toggle("active",active);
    $(btn.dataset.section).hidden = !active;
  }
  if (id === "report") report("이번달");
  if (id === "admin" && !$("manage").hidden) { health(); refreshReview(); }
}
for (const btn of $("nav").children) btn.onclick = () => section(btn.dataset.section);
$("recent").onclick = () => report("최근30일");
$("last").onclick = () => report("지난달");
$("this").onclick = () => report("이번달");
$("backup").onclick = () => health("/backup");
$("verify").onclick = () => health("/verify");
$("refresh").onclick = () => health();
if (server) {
  $("login").textContent = document.body.dataset.login==="ticket" ? "입장 코드 입력" : "Discord로 로그인";
  $("folder").disabled = true;
  api("/api/album").then(data=>openAlbum(data,false)).catch(()=>{
    if (!generation) $("notice").textContent = "서버 상태를 확인해 주세요.";
  }).finally(()=>{ $("folder").disabled = false; });
  window.addEventListener("pageshow",event=>{ if (event.persisted && !local) location.reload(); });
}
