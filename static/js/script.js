const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const STATUS = {VERIFIED:["INTEGRITY VERIFIED","ok"],MODIFIED:["FILE MODIFIED","bad"],MISSING:["FILE MISSING","warn"],NO_BASELINE:["NO BASELINE FOUND","warn"],UNCHECKED:["NOT CHECKED","info"]};
const badge = s => { const [t,c] = STATUS[s] || [s,"info"]; return `<span class="badge ${c}">${t}</span>`; };
const size = n => n < 1024 ? n + " B" : n < 1048576 ? (n/1024).toFixed(1) + " KB" : n < 1073741824 ? (n/1048576).toFixed(1) + " MB" : (n/1073741824).toFixed(2) + " GB";
const hashCell = h => h ? `<span class="hash">${esc(h)}</span>` : "<span class='hint'>n/a</span>";

async function api(url, opt = {}) {
  try {
    const r = await fetch(url, {headers:{"Content-Type":"application/json"}, ...opt, body: opt.body ? JSON.stringify(opt.body) : undefined});
    let d = {}; try { d = await r.json(); } catch {}
    d._ok = r.ok; d._status = r.status; return d;
  } catch { return {_ok:false, error:"Cannot reach the server. Is app.py running?"}; }
}
function toast(msg, type = "") {
  const t = document.createElement("div"); t.className = "t " + type; t.textContent = msg;
  $("#toast").appendChild(t); setTimeout(() => t.remove(), 4000);
}
function modal(html, confirm = true) {
  return new Promise(res => {
    $("#mbody").innerHTML = html; $("#myes").style.display = confirm ? "" : "none";
    $("#mno").textContent = confirm ? "Cancel" : "Close"; $("#modal").classList.add("open");
    const done = v => { $("#modal").classList.remove("open"); $("#myes").onclick = $("#mno").onclick = null; res(v); };
    $("#myes").onclick = () => done(true); $("#mno").onclick = () => done(false);
  });
}
const ask = msg => modal(`<p>${esc(msg)}</p>`);
function copy(text) {
  (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject())
    .catch(() => { const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); })
    .finally(() => toast("Hash copied to clipboard", "ok"));
}

/* navigation */
const loaders = {dashboard:loadDash, baselines:loadBase, history:loadHist, demo:loadDemo};
function show(p) {
  $$(".page").forEach(e => e.classList.toggle("active", e.id === "p-" + p));
  $$("nav button").forEach(b => b.classList.toggle("active", b.dataset.page === p));
  (loaders[p] || (() => {}))();
}
$$("nav button").forEach(b => b.onclick = () => show(b.dataset.page));

/* dashboard */
async function loadDash() {
  const d = await api("/api/dashboard"); if (!d._ok) return toast(d.error, "bad");
  $("#c-total").textContent = d.total; $("#c-ok").textContent = d.verified; $("#c-bad").textContent = d.modified;
  $("#c-miss").textContent = d.missing; $("#c-checks").textContent = d.checks; $("#donutNum").textContent = d.total;
  const seg = [["var(--green)",d.verified],["var(--red)",d.modified],["var(--orange)",d.missing],["#3b4a6b",d.unchecked]];
  let acc = 0, parts = [];
  seg.forEach(([c,n]) => { parts.push(`${c} ${acc/d.total*100}% ${(acc+n)/d.total*100}%`); acc += n; });
  $("#donut").style.background = d.total ? `conic-gradient(${parts.join(",")})` : "#1c2540";
  $("#recent").innerHTML = d.recent.length ? d.recent.map(h => `<tr><td>${esc(h.file_name)}</td><td>${esc(h.checked_at)}</td><td>${badge(h.status)}</td></tr>`).join("")
    : `<tr><td colspan="3" class="empty">No activity yet. Save a baseline and verify it.</td></tr>`;
}

/* scanner */
let scan = [];
function renderScan() {
  $("#scanEmpty").style.display = scan.length ? "none" : "";
  $("#scanBody").innerHTML = scan.map((f, i) => f.error
    ? `<tr><td>${esc(f.name)}</td><td colspan="5" style="color:#f87171">${esc(f.error)}</td><td><button class="btn sm" data-act="rm" data-i="${i}">Remove</button></td></tr>`
    : `<tr><td>${esc(f.name)}</td><td>${esc(f.extension)}</td><td>${size(f.size)}</td><td>${esc(f.modified)}</td><td class="hash">${esc(f.location)}</td>
      <td>${f.hash ? hashCell(f.hash) + ` <button class="btn sm" data-act="cp" data-i="${i}">Copy</button>` : "<span class='hint'>not generated</span>"}</td>
      <td><button class="btn sm" data-act="bl" data-i="${i}">Save baseline</button> <button class="btn sm" data-act="rm" data-i="${i}">Remove</button></td></tr>`).join("");
}
function addFiles(list) { list.forEach(f => { if (!scan.some(s => s.path === f.path)) scan.push(f); }); renderScan(); }
$("#pickBtn").onclick = async () => { const d = await api("/api/pick-files", {method:"POST", body:{}}); d._ok ? addFiles(d.files) : toast(d.error, "bad"); };
$("#addPath").onclick = async () => {
  const p = $("#pathIn").value.trim(); if (!p) return toast("Enter a file path first.", "bad");
  const d = await api("/api/fileinfo", {method:"POST", body:{paths:[p]}}); if (!d._ok) return toast(d.error, "bad");
  addFiles(d.files); $("#pathIn").value = "";
};
$("#pathIn").onkeydown = e => { if (e.key === "Enter") $("#addPath").click(); };
$("#clearScan").onclick = () => { scan = []; renderScan(); };
$("#algo").onchange = () => { scan.forEach(f => delete f.hash); renderScan(); };
async function hashOne(f) {
  const d = await api("/api/hash", {method:"POST", body:{path:f.path, algorithm:$("#algo").value}});
  if (d._ok) f.hash = d.hash; else { f.error = d.error; }
}
$("#hashAll").onclick = async () => {
  if (!scan.length) return toast("Select files first.", "bad");
  toast("Calculating..."); for (const f of scan.filter(f => !f.error)) await hashOne(f); renderScan();
};
async function saveBaseline(path, algo) {
  const d = await api("/api/baseline/create", {method:"POST", body:{path, algorithm:algo}});
  if (d._status === 409) {
    if (await ask("A baseline already exists for this file. Replace it with the file's CURRENT hash?")) {
      const u = await api("/api/baseline/update/" + d.id, {method:"POST", body:{confirm:true}}); toast(u.message || u.error, u._ok ? "ok" : "bad");
    }
  } else toast(d.message || d.error, d._ok ? "ok" : "bad");
}
$("#scanBody").onclick = async e => {
  const b = e.target.closest("button"); if (!b) return; const f = scan[b.dataset.i];
  if (b.dataset.act === "rm") { scan.splice(b.dataset.i, 1); renderScan(); }
  if (b.dataset.act === "cp") copy(f.hash);
  if (b.dataset.act === "bl") { await saveBaseline(f.path, $("#algo").value); }
};

/* baselines */
async function loadBase() {
  const d = await api(`/api/baselines?q=${encodeURIComponent($("#bq").value)}&status=${$("#bs").value}`);
  if (!d._ok) return toast(d.error, "bad");
  $("#baseEmpty").style.display = d.length ? "none" : "";
  $("#baseBody").innerHTML = d.map(r => `<tr><td>${esc(r.file_name)}<br><span class="hint hash">${esc(r.file_path)}</span></td><td>${r.algorithm.toUpperCase()}</td>
    <td>${hashCell(r.baseline_hash)}</td><td>${esc(r.created_at)}</td><td>${badge(r.last_status)}</td>
    <td><button class="btn sm" data-act="info" data-id="${r.id}">Details</button> <button class="btn sm" data-act="recalc" data-id="${r.id}">Recalculate</button>
    <button class="btn sm" data-act="upd" data-id="${r.id}">Update</button> <button class="btn sm danger" data-act="del" data-id="${r.id}">Delete</button></td></tr>`).join("");
}
$("#bq").oninput = loadBase; $("#bs").onchange = loadBase;
$("#baseBody").onclick = async e => {
  const b = e.target.closest("button"); if (!b) return; const id = b.dataset.id;
  if (b.dataset.act === "del" && await ask("Delete this baseline record? The file itself will NOT be deleted.")) {
    const r = await api(`/api/baseline/${id}?confirm=true`, {method:"DELETE"}); toast(r.message || r.error, r._ok ? "ok" : "bad"); loadBase();
  }
  if (b.dataset.act === "upd" && await ask("Replace the saved baseline with the file's CURRENT hash? Only do this if you trust the file's current contents.")) {
    const r = await api("/api/baseline/update/" + id, {method:"POST", body:{confirm:true}}); toast(r.message || r.error, r._ok ? "ok" : "bad"); loadBase();
  }
  if (b.dataset.act === "recalc") {
    const r = await api(`/api/baseline/${id}/recalculate`); if (!r._ok) return toast(r.error, "bad");
    modal(`<h2>Recalculated hash</h2><p>Current:</p>${hashCell(r.current_hash)}<p>Baseline:</p>${hashCell(r.baseline_hash)}<p>${r.matches ? badge("VERIFIED") : badge("MODIFIED")}</p><p class="hint">This does not change the baseline or the history.</p>`, false);
  }
  if (b.dataset.act === "info") {
    const r = await api("/api/baseline/" + id); if (!r._ok) return toast(r.error, "bad");
    modal(`<h2>${esc(r.file_name)}</h2><dl class="kv"><dt>Record ID</dt><dd>${r.id}</dd><dt>Path</dt><dd>${esc(r.file_path)}</dd><dt>Size at baseline</dt><dd>${size(r.file_size)}</dd>
      <dt>Algorithm</dt><dd>${r.algorithm.toUpperCase()}</dd><dt>Baseline hash</dt><dd class="hash">${esc(r.baseline_hash)}</dd><dt>Created</dt><dd>${esc(r.created_at)}</dd>
      <dt>Last updated</dt><dd>${esc(r.updated_at || "never")}</dd><dt>Last checked</dt><dd>${esc(r.last_checked || "never")}</dd><dt>Status</dt><dd>${badge(r.last_status)}</dd>
      <dt>File exists now</dt><dd>${r.file_exists ? "Yes (" + size(r.current_info.size) + ", modified " + esc(r.current_info.modified) + ")" : "No"}</dd></dl>`, false);
  }
};

/* verify */
let vRows = [];
function renderV() {
  $("#vEmpty").style.display = vRows.length ? "none" : "";
  $("#vBody").innerHTML = vRows.map(r => `<tr><td>${esc(r.file_name)}</td><td>${esc((r.algorithm || "").toUpperCase())}</td><td>${hashCell(r.baseline_hash)}</td><td>${hashCell(r.current_hash)}</td><td>${r.status ? badge(r.status) : `<span style="color:#f87171">${esc(r.error)}</span>`}</td></tr>`).join("");
}
async function verifyBody(body, name) {
  const r = await api("/api/verify", {method:"POST", body});
  vRows.unshift(r._ok ? r : {file_name:name, error:r.error}); return r;
}
$("#vAll").onclick = async () => {
  const list = await api("/api/baselines"); if (!list.length) return toast("No baselines to verify yet.", "bad");
  vRows = []; for (const b of list) await verifyBody({id:b.id}, b.file_name); renderV(); toast("Verification complete", "ok");
};
$("#vPick").onclick = async () => {
  const d = await api("/api/pick-files", {method:"POST", body:{}}); if (!d._ok) return toast(d.error, "bad");
  for (const f of d.files) await verifyBody({path:f.path, algorithm:$("#valgo").value}, f.name); renderV();
};

/* history */
async function loadHist() {
  const d = await api(`/api/history?q=${encodeURIComponent($("#hq").value)}&status=${$("#hs").value}`);
  if (!d._ok) return toast(d.error, "bad");
  $("#histEmpty").style.display = d.length ? "none" : "";
  $("#histBody").innerHTML = d.map(h => `<tr><td>${esc(h.file_name)}</td><td>${esc(h.checked_at)}</td><td>${h.algorithm.toUpperCase()}</td><td>${hashCell(h.baseline_hash)}</td><td>${hashCell(h.current_hash)}</td><td>${badge(h.status)}</td></tr>`).join("");
}
$("#hq").oninput = loadHist; $("#hs").onchange = loadHist;

/* demo */
let demoPath = "";
async function loadDemo() { const d = await api("/api/demo"); demoPath = d.path || ""; }
$("#d1").onclick = async () => {
  const d = await api("/api/demo/reset", {method:"POST", body:{}}); if (!d._ok) return toast(d.error, "bad");
  demoPath = d.path; $("#d3out").innerHTML = "";
  $("#d1out").textContent = `File: ${d.path}\n\nContent:\n${d.content}\nSHA-256 baseline:\n${d.hash}`; toast("Demo file and baseline created", "ok");
};
$("#d2a").onclick = async () => { const d = await api("/api/demo/open", {method:"POST", body:{}}); toast(d.message || d.error, d._ok ? "ok" : "bad"); };
$("#d2b").onclick = async () => { const d = await api("/api/demo/modify", {method:"POST", body:{}}); toast(d.message || d.error, d._ok ? "ok" : "bad"); };
$("#d3").onclick = async () => {
  if (!demoPath) return toast("Run Step 1 first.", "bad");
  const r = await api("/api/verify", {method:"POST", body:{path:demoPath, algorithm:"sha256"}});
  if (!r._ok) return $("#d3out").innerHTML = `<div class="alert warn">${esc(r.error)}</div>`;
  const bad = r.status === "MODIFIED", ok = r.status === "VERIFIED";
  $("#d3out").innerHTML = `<div class="alert ${bad ? "bad" : ok ? "ok" : "warn"}"><h2>${bad ? "FILE MODIFICATION DETECTED!" : esc(r.label)}</h2>
    <p>Original (baseline) hash:</p>${hashCell(r.baseline_hash)}<p>Current hash:</p>${hashCell(r.current_hash)}
    <p>${bad ? "The hashes are different, so the file contents changed." : ok ? "The hashes match, so the file is unchanged. Try Step 2, then verify again." : ""}</p></div>`;
};
loadDash();
