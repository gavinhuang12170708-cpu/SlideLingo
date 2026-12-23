"use strict";
const $ = (s) => document.querySelector(s);
const video = $("video"),
  screenBox = $("#screen"),
  layer = $("#layer"),
  list = $("#list"),
  title = $("#title");
const paths = {
  link: "M10 14l4-4m-6 2-2 2a4 4 0 0 0 6 6l3-3m1-5 2-2a4 4 0 0 0-6-6L9 7",
  folder: "M3 19V5h7l2 3h9v11Z M3 11h18",
  panel: "M3 4h18v16H3z M15 4v16",
  play: "M6 4l13 8-13 8Z",
  pause: "M7 4v16M17 4v16",
  next: "M5 5l10 7-10 7zM19 5v14",
  back: "M19 5L9 12l10 7zM5 5v14",
  volume: "M3 9h4l5-5v16l-5-5H3z M16 8q4 4 0 8 M19 5q7 7 0 14",
  mute: "M3 9h4l5-5v16l-5-5H3z M16 9l6 6m0-6-6 6",
  cc: "M2 5h20v14H2z M10 10H7v4h3M18 10h-3v4h3",
  full: "M3 9V4h6m6 0h6v5m0 6v5h-6m-6 0H3v-5",
  translate: "M2 5h12M8 2v3m3 0q-1 9-9 12M5 9q2 4 6 6m1 6 5-13 5 13m-8-4h6",
  tag: "M3 3h9l10 10-9 9L3 12z M8 8h.01",
  scan: "M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5m0-4h18",
  star: "M12 2l3 6.6 7 1-5 5 1.2 7-6.2-3.4-6.2 3.4 1.2-7-5-5 7-1z",
  download: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
};
function icon(el, key) {
  el.querySelector("svg")?.remove();
  el.insertAdjacentHTML(
    "afterbegin",
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="' +
      (key === "play" ? "currentColor" : "none") +
      '" stroke="currentColor" stroke-width="' +
      (key === "pause" ? 4 : 1.8) +
      '" stroke-linecap="round" stroke-linejoin="round"><path d="' +
      paths[key] +
      '"/></svg>',
  );
}
document
  .querySelectorAll("[data-icon]")
  .forEach((b) => icon(b, b.dataset.icon));
const statusText = (t) => ($("#status").textContent = t);
const savedJSON = (key, d) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? d;
  } catch {
    return d;
  }
};
function persist(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    statusText("浏览器存储已满，请先导出笔记");
  }
}
const fixes = new Map(savedJSON("sl-fixes", []));
const translate = (b) => fixes.get(b.text) || b.zh;
let mode = "hover",
  tab = "read",
  blocks = [],
  marks = [],
  stamp = 0,
  key = "",
  fileURL = "",
  start = 0;
let epoch = 0,
  busy = false,
  queued = false,
  last = null,
  cues = [],
  captions = true;
const format = (s) =>
  new Date(Math.max(0, Math.floor(s || 0)) * 1000)
    .toISOString()
    .slice(s >= 3600 ? 11 : 14, 19);
const small = document.createElement("canvas");
small.width = 144;
small.height = 81;
const tiny = small.getContext("2d", { willReadFrequently: true });
function fingerprint() {
  tiny.drawImage(video, 0, 0, 144, 81);
  return tiny.getImageData(0, 0, 144, 81).data;
}
function changed(a, b) {
  if (!a || !b) return true;
  let count = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (Math.abs(a[i + 1] - b[i + 1]) > 31) count++;
  }
  return count > 140;
}
function invalidate() {
  epoch++;
  last = null;
  blocks = [];
  layer.replaceChildren();
  renderList();
}
function colors(ctx, b) {
  const w = ctx.canvas.width,
    h = ctx.canvas.height,
    px = [];
  for (let k = 0; k < 9; k++) {
    for (const y of [b.y - 0.004, b.y + b.h + 0.004]) {
      const x = Math.min(w - 1, Math.max(0, w * (b.x + (k * b.w) / 9)));
      px.push(
        ctx.getImageData(x, Math.min(h - 1, Math.max(0, h * y)), 1, 1).data,
      );
    }
  }
  const median = [0, 1, 2].map(
    (i) => px.map((p) => p[i]).sort((a, b) => a - b)[9],
  );
  b.bg = "rgb(" + median.join(",") + ")";
  b.fg =
    median[0] * 0.3 + median[1] * 0.59 + median[2] * 0.11 > 145
      ? "#161b22"
      : "#f5f7fa";
}
async function scanLocal(frame) {
  const blob = await new Promise((resolve) =>
    frame.toBlob(resolve, "image/jpeg", 0.94),
  );
  const res = await fetch("/scan", {
    method: "POST",
    body: blob,
    headers: source === "share" ? { "X-Private-Frame": "1" } : {},
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw Error("scan");
  return res.json();
}
async function scan(force = false) {
  if (source === "site" || source === "youtube") return;
  if (video.readyState < 2 || video.seeking || !video.videoWidth) return;
  if (window.slideSite && !window.slideSite.ready()) {
    statusText("已打开视频 · 启用本地翻译后可识别英文");
    return;
  }
  if (busy) {
    if (force) queued = true;
    return;
  }
  const sig = fingerprint();
  if (!force && !changed(sig, last)) return;
  if (last && changed(sig, last)) {
    layer.replaceChildren();
    blocks = [];
    renderList();
  }
  busy = true;
  const gen = epoch,
    at = video.currentTime;
  const frame = document.createElement("canvas");
  frame.width = Math.min(
    1920,
    video.videoWidth,
    Math.round((1920 * video.videoWidth) / video.videoHeight),
  );
  frame.height = Math.round(
    (frame.width * video.videoHeight) / video.videoWidth,
  );
  const ctx = frame.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, frame.width, frame.height);
  statusText("正在本机识别并翻译…");
  try {
    const result = window.slideSite
      ? await window.slideSite.recognize(frame)
      : await scanLocal(frame);
    if (gen !== epoch) return;
    if (
      !video.paused &&
      changed(sig, fingerprint()) &&
      video.currentTime - at > 1.8
    ) {
      queued = true;
      return;
    }
    result.forEach((b) => colors(ctx, b));
    blocks = result;
    stamp = at;
    last = sig;
    overlay();
    renderList();
    statusText(
      window.slideSite?.demo()
        ? "示例课 · 预置译文 · 点击右侧译文可修订"
        : blocks.length
          ? "已翻译 " + blocks.length + " 处 · 点击右侧文字可修订"
          : "未发现可翻译的英文，可暂停后重新识别",
    );
  } catch {
    if (gen === epoch)
      statusText(
        window.slideSite
          ? "浏览器识别失败，请暂停后点「重新识别」"
          : "识别失败，请检查本地服务并点「重新识别」",
      );
  } finally {
    busy = false;
    if (queued) {
      queued = false;
      setTimeout(() => scan(true), 80);
    }
  }
}
function overlay() {
  layer.replaceChildren();
  if (mode === "off" || !video.videoWidth) return;
  const scale = Math.min(
    screenBox.clientWidth / video.videoWidth,
    screenBox.clientHeight / video.videoHeight,
  );
  const W = video.videoWidth * scale,
    H = video.videoHeight * scale;
  const ox = (screenBox.clientWidth - W) / 2,
    oy = (screenBox.clientHeight - H) / 2;
  blocks.forEach((b, i) => {
    const e = document.createElement("button");
    e.className = "chip " + mode;
    if (mode !== "hover") e.title = b.text;
    else e.setAttribute("aria-label", b.text + " · " + translate(b));
    e.textContent = translate(b);
    const left = Math.max(0, b.x * W - 2),
      width = Math.min(W - left, b.w * W + 5);
    let top = b.y * H - 1,
      height = b.h * H + 3;
    const note = mode === "note";
    if (note) {
      top = Math.min(H - 19, top + height - 2);
      height = 18;
      e.textContent = String(i + 1);
      e.dataset.zh = translate(b);
      e.classList.toggle("right", b.x > 0.62);
      e.classList.toggle("top", b.y < 0.2);
      e.title = b.text + " · " + translate(b);
      e.setAttribute("aria-label", e.title);
    } else {
      e.style.background = b.bg;
      e.style.color = b.fg;
    }
    Object.assign(e.style, {
      left: ox + left + "px",
      top: oy + top + "px",
      width: note ? "auto" : width + "px",
      height: height + "px",
    });
    let size = note ? 11 : Math.max(8, Math.round(b.line * H * 0.91));
    e.style.fontSize = size + "px";
    layer.append(e);
    if (!note)
      while (
        size > 7 &&
        (e.scrollHeight > height + 1 || e.scrollWidth > width + 1)
      )
        e.style.fontSize = --size + "px";
    e.onclick = (ev) => {
      ev.stopPropagation();
      focusLine(i);
    };
  });
}
function focusLine(i) {
  $("main").classList.remove("wide");
  tab = "read";
  renderList();
  const row = list.children[i];
  row?.scrollIntoView({ block: "nearest" });
  row?.classList.add("focus");
}
new ResizeObserver(overlay).observe(screenBox);
function markIndex() {
  return marks.findIndex((m) => Math.abs(m.at - stamp) < 1);
}
function renderList() {
  list.replaceChildren();
  $("#count").textContent = marks.length;
  $("#save").classList.toggle("on", markIndex() >= 0);
  $("#save").disabled = source === "share" || !blocks.length;
  $("#read").classList.toggle("active", tab === "read");
  $("#saved").classList.toggle("active", tab === "saved");
  const items = tab === "read" ? blocks : marks;
  if (!items.length) {
    const p = document.createElement("p");
    p.className = "empty";
    p.textContent =
      tab === "saved"
        ? "收藏当前画面，随时跳转复习"
        : key
          ? "等待识别画面中的英文"
          : "打开视频后，这里会显示中英对照";
    list.append(p);
    return;
  }
  items.forEach((b, i) => {
    const div = document.createElement("div");
    div.className = "item";
    div.tabIndex = 0;
    div.role = "button";
    const a = document.createElement("b"),
      s = document.createElement("small");
    if (tab === "read") {
      a.textContent = (mode === "note" ? i + 1 + " · " : "") + translate(b);
      s.textContent = b.text;
      div.title = "点击修订翻译";
      div.onclick = () => edit(b);
      div.onmouseenter = () => layer.children[i]?.classList.add("focus");
      div.onmouseleave = () => layer.children[i]?.classList.remove("focus");
    } else {
      const tm = document.createElement("time");
      tm.textContent = format(b.at) + "  ";
      div.append(tm);
      a.textContent = b.label || translate(b.lines[0]);
      s.textContent = b.lines.length + " 条译文 · 点击跳转";
      div.onclick = () => {
        video.pause();
        video.currentTime = b.at;
        tab = "read";
        renderList();
      };
      const remove = document.createElement("button");
      remove.textContent = "移除";
      remove.className = "remove";
      remove.onclick = (ev) => {
        ev.stopPropagation();
        marks.splice(i, 1);
        persist(key, marks);
        renderList();
      };
      div.append(remove);
    }
    div.onkeydown = (e) => {
      if (e.target === div && e.key === "Enter") div.click();
    };
    div.append(a, s);
    list.append(div);
  });
}
function edit(b) {
  video.pause();
  const dlg = $("#edit"),
    field = $("textarea");
  $("#original").textContent = b.text;
  field.value = translate(b);
  dlg.returnValue = "cancel";
  dlg.onclose = () => {
    if (dlg.returnValue === "ok" && field.value.trim())
      fixes.set(b.text, field.value.trim());
    else if (dlg.returnValue === "reset") fixes.delete(b.text);
    else return;
    persist("sl-fixes", [...fixes]);
    overlay();
    renderList();
  };
  dlg.showModal();
  field.focus();
}
$("#save").onclick = () => {
  if (!blocks.length) return;
  const i = markIndex();
  if (i >= 0) marks.splice(i, 1);
  else
    marks.push({
      at: stamp,
      label: translate(blocks.reduce((a, b) => (a.line > b.line ? a : b))),
      lines: blocks.map(({ text, zh }) => ({ text, zh })),
    });
  marks.sort((a, b) => a.at - b.at);
  persist(key, marks);
  renderList();
  statusText(i >= 0 ? "已取消收藏" : "已收藏 " + format(stamp) + " 的画面译文");
};
$("#read").onclick = () => {
  tab = "read";
  renderList();
};
$("#saved").onclick = () => {
  tab = "saved";
  renderList();
};
$("#export").onclick = () => {
  const entries = tab === "saved" ? marks : [{ at: stamp, lines: blocks }];
  if (!entries.length || !entries[0].lines.length)
    return statusText("暂无可导出的内容");
  const txt = entries
    .map(
      (m) =>
        "## " +
        format(m.at) +
        "\n\n" +
        m.lines.map((b) => translate(b) + "\n\n> " + b.text).join("\n\n"),
    )
    .join("\n\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["# " + title.textContent + "\n\n" + txt], {
      type: "text/markdown",
    }),
  );
  a.download = title.textContent + ".md";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
let library = [],
  available = [],
  subRequest = 0,
  currentName = "",
  waitingForLibrary = false;
function matchedSubtitle(name, files) {
  const normalized = (t) => t.normalize("NFC").toLowerCase();
  const base = normalized(name.replace(/\.[^.]+$/, ""));
  for (const suffix of [
    ".zh.srt",
    ".zh-cn.srt",
    ".zh-hans.srt",
    ".chs.srt",
    ".cn.srt",
    ".srt",
    ".en.srt",
  ]) {
    const file = files.find((f) => normalized(f.name) === base + suffix);
    if (file) return file;
  }
}
function autoSub() {
  const sub = matchedSubtitle(currentName, [...available, ...library]);
  waitingForLibrary = !sub;
  if (sub) loadSub(sub);
}
let source = "local",
  shareStream = null,
  requested = 0;
const online = $("#online"),
  embed = $("#embed"),
  linkDialog = $("#links");
function switchSource(next) {
  requested++;
  source = next;
  $("#sitePrompt").hidden = next !== "site";
  $("#saved").hidden =
    next === "site" || next === "share" || next === "youtube";
  $("#save").hidden = $("#saved").hidden;
  if (next === "local") $("#outside").removeAttribute("href");
  if (shareStream) {
    shareStream.getTracks().forEach((t) => t.stop());
    shareStream = null;
  }
  embed.hidden = true;
  embed.removeAttribute("src");
  video.pause();
  video.srcObject = null;
  video.removeAttribute("src");
  video.removeAttribute("crossorigin");
  video.load();
  if (fileURL) URL.revokeObjectURL(fileURL);
  fileURL = "";
  currentName = "";
  waitingForLibrary = false;
  subRequest++;
  cues = [];
  marks = [];
  key = "";
  tab = "read";
  start = 0;
  $("#caption").textContent = "";
  video.muted = false;
  icon($("#sound"), "volume");
  online.hidden = next === "local";
  $("#outside").hidden = next === "local" || next === "share";
  $("#share").hidden = next === "share";
  $("#stop").hidden = next !== "share";
  $(".controls").hidden = next === "site" || next === "youtube";
  $("#player").classList.toggle("sharing", next === "share");
  $("#blank").hidden = true;
  $("#again").disabled = next === "site" || next === "youtube";
  invalidate();
}
function describe() {
  let message =
    "支持允许跨域的 HTTPS 视频直链。视频网站请在原站播放，再共享对应的浏览器标签页。";
  $("#go").textContent = "打开";
  if ($("#url").value.trim()) {
    try {
      const x = parseLink($("#url").value, $("#direct").checked);
      if (x.kind === "youtube") {
        message =
          "使用 YouTube 官方播放器。翻译画面时请在原站另开标签页，再回来选择共享。";
        $("#go").textContent = "嵌入播放";
      } else if (x.kind === "media") {
        message = "浏览器直接读取视频。若来源限制跨域访问，可改用标签页共享。";
        $("#go").textContent = "载入视频";
      } else {
        message =
          "将在新标签页打开 " +
          x.label +
          "。开始播放后返回这里，选择共享该标签页。受保护的画面可能为黑屏。";
        $("#go").textContent = "打开原站 ↗";
      }
    } catch {
      message = "请输入完整的 HTTPS 视频网址。";
    }
  }
  $("#guide").textContent = message;
}
function showLink(value = "") {
  $("#url").value = value;
  $("#direct").checked = false;
  describe();
  linkDialog.showModal();
  $("#url").focus();
}
$("#link").onclick = () => showLink();
$("#url").oninput = $("#direct").onchange = describe;
$("#cancelLink").onclick = () => linkDialog.close();
document.addEventListener("paste", (ev) => {
  if ($("dialog[open]") || ev.target.matches("input,textarea")) return;
  const raw = ev.clipboardData?.getData("text/plain").trim();
  if (/^https:\/\/\S+$/i.test(raw)) {
    ev.preventDefault();
    showLink(raw);
  }
});
$("#linkForm").onsubmit = (ev) => {
  ev.preventDefault();
  let x;
  try {
    x = parseLink($("#url").value, $("#direct").checked);
  } catch {
    $("#guide").textContent = "无法识别，请检查 HTTPS 地址和视频编号。";
    return;
  }
  linkDialog.close();
  $("#url").value = "";
  $("#outside").href = x.url;
  if (x.kind === "media") {
    loadVideo(x.url, x.label, 0, true);
    $("#onlineMsg").textContent = "视频直链 · 在本机识别";
    return;
  }
  switchSource(x.kind);
  title.textContent = x.label;
  if (x.embed) {
    embed.src = x.embed;
    embed.hidden = false;
    $("#onlineMsg").textContent = "如需翻译或无法嵌入，请先点「原站播放」。";
  } else {
    window.open(x.url, "_blank", "noopener,noreferrer");
    $("#onlineMsg").textContent = "在原站开始播放后，选择对应标签页。";
  }
  statusText("网站播放器不能直接读取画面。请仅共享视频所在的标签页。");
  list.replaceChildren();
  const tip = document.createElement("p");
  tip.className = "empty";
  tip.textContent =
    "共享视频标签页后，这里会显示画面译文。网站的字幕、音量和进度由原站控制。";
  list.append(tip);
};
function stopShare() {
  switchSource("local");
  $("#blank").hidden = false;
  title.textContent = "视频工作台";
  statusText("已停止共享");
}
async function shareVideo() {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    const msg = "此浏览器不支持共享标签页。请用桌面版 Chrome 打开映译。";
    if (linkDialog.open) $("#guide").textContent = msg;
    else $("#onlineMsg").textContent = msg;
    return;
  }
  const id = ++requested;
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: "browser", frameRate: { ideal: 24, max: 30 } },
      audio: false,
      selfBrowserSurface: "exclude",
      monitorTypeSurfaces: "exclude",
      surfaceSwitching: "exclude",
    });
    const track = stream.getVideoTracks()[0];
    if (id !== requested) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    if (track.getSettings().displaySurface !== "browser") {
      stream.getTracks().forEach((t) => t.stop());
      const msg =
        "为保护隐私，仅支持选择浏览器标签页。请在 Chrome 中选择视频所在标签页。";
      if (linkDialog.open) $("#guide").textContent = msg;
      else $("#onlineMsg").textContent = msg;
      return;
    }
    linkDialog.close();
    switchSource("share");
    shareStream = stream;
    track.onended = () => {
      if (shareStream === stream) stopShare();
    };
    title.textContent = "网页画面翻译";
    $("#onlineMsg").textContent =
      "正在共享标签页 · 请在原站控制播放。黑屏可能是受保护的内容。";
    video.muted = true;
    video.srcObject = stream;
    await video.play();
  } catch {
    if (stream && stream === shareStream) stopShare();
    const msg = "未开始共享。请允许浏览器共享，并选择播放视频的标签页。";
    if (linkDialog.open) $("#guide").textContent = msg;
    else $("#onlineMsg").textContent = msg;
  }
}
$("#shareSite").onclick =
  $("#share").onclick =
  $("#shareNow").onclick =
    shareVideo;
$("#stop").onclick = stopShare;
window.addEventListener("pagehide", () => {
  if (shareStream) stopShare();
});
function loadVideo(src, name, at = 0, remote = false) {
  switchSource(remote ? "media" : "local");
  if (remote) video.crossOrigin = "anonymous";
  fileURL = src.startsWith("blob:") ? src : "";
  start = at;
  currentName = name;
  subRequest++;
  $("#cc").title = "载入 SRT 字幕";
  $("#cc").setAttribute("aria-pressed", "false");
  title.textContent = name.replace(/\.[^.]+$/, "");
  document.title = title.textContent + " · 映译";
  key = "";
  tab = "read";
  marks = [];
  cues = [];
  $("#caption").textContent = "";
  $("#cc").classList.remove("on");
  $("#blank").hidden = true;
  invalidate();
  statusText("正在载入视频…");
  video.src = src;
  autoSub();
}
function openFiles(files) {
  const movie = files.find(
    (f) => f.type.startsWith("video/") || /\.(mp4|m4v|mov|webm)$/i.test(f.name),
  );
  const subs = files.filter((f) => /\.srt$/i.test(f.name));
  available = [
    ...subs,
    ...available.filter((old) => !subs.some((f) => f.name === old.name)),
  ];
  if (movie) loadVideo(URL.createObjectURL(movie), movie.name);
  else if (subs.length === 1 && currentName) loadSub(subs[0]);
  else if (subs.length) {
    statusText("已加入 " + subs.length + " 个字幕文件，按片名自动匹配");
    if (currentName) autoSub();
  }
}
$("#open").onclick = $("#pick").onclick = () => $("#file").click();
$("#file").onchange = $("#subtitle").onchange = (e) => {
  openFiles([...e.target.files]);
  e.target.value = "";
};
document.ondragover = (e) => e.preventDefault();
document.ondrop = (e) => {
  e.preventDefault();
  openFiles([...e.dataTransfer.files]);
};
video.onloadedmetadata = () => {
  if (source === "share") {
    key = "sl-sharing";
    renderList();
    return;
  }
  key = "sl-notes:" + title.textContent + ":" + video.duration;
  marks = savedJSON(key, []);
  $("#seek").max = video.duration;
  video.playbackRate = parseFloat($("#rate").value);
  if (start > 0) video.currentTime = Math.min(start, video.duration);
  renderList();
  progress();
};
video.onloadeddata = () => scan();
video.onerror = () => {
  if (source === "media") {
    $("#onlineMsg").textContent =
      "直链不可用或未授权跨域。请在原站打开后共享标签页。";
    statusText("未能载入此直链");
    return;
  }
  $("#blank").hidden = false;
  statusText("当前浏览器无法播放，请换用 H.264 编码的 MP4");
};
video.onseeking = () => {
  invalidate();
  statusText("正在定位画面…");
};
video.onseeked = () => scan(true);
video.onplay = () => icon($("#play"), "pause");
video.onpause = () => {
  icon($("#play"), "play");
  scan();
};
function toggle() {
  if (source === "share" || source === "site" || source === "youtube") return;
  if (!video.src) return $("#file").click();
  if (video.paused) video.play().catch(() => statusText("无法播放此视频"));
  else video.pause();
}
$("#play").onclick = toggle;
screenBox.onclick = (e) => {
  if ($("#blank").hidden) toggle();
};
$("#seek").oninput = (e) => {
  if (video.src) video.currentTime = Number(e.target.value);
};
function jump(delta) {
  if (video.src)
    video.currentTime = Math.max(
      0,
      Math.min(video.duration, video.currentTime + delta),
    );
}
$("#next").onclick = () => jump(5);
$("#back").onclick = () => jump(-5);
$("#sound").onclick = () => {
  video.muted = !video.muted;
  icon($("#sound"), video.muted ? "mute" : "volume");
};
$("#rate").onchange = (e) => (video.playbackRate = parseFloat(e.target.value));
$("#full").onclick = async () => {
  const player = $("#player");
  if (player.classList.contains("expanded")) {
    player.classList.remove("expanded");
    return;
  }
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await player.requestFullscreen();
  } catch {
    if (!document.fullscreenElement) player.classList.add("expanded");
  }
};
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") $("#player").classList.remove("expanded");
});
$("#panel").onclick = () => $("main").classList.toggle("wide");
$("#again").onclick = () => scan(true);
document.querySelectorAll("[data-mode]").forEach(
  (b) =>
    (b.onclick = () => {
      mode = b.dataset.mode;
      $(".hint").textContent = {
        hover: "移到英文上看中文 · Shift 原画",
        cover: "移到中文上看英文 · Shift 原画",
        note: "移到编号上看中文 · Shift 原画",
        off: "原画模式",
      }[mode];
      document
        .querySelectorAll("[data-mode]")
        .forEach((el) => el.setAttribute("aria-pressed", String(el === b)));
      overlay();
      renderList();
    }),
);
function progress() {
  if (source === "share") return;
  const now = video.currentTime;
  $("#time").innerHTML =
    format(now) + " <em>/ " + format(video.duration) + "</em>";
  $("#seek").value = now;
  $("#seek").style.setProperty(
    "--pos",
    100 * (now / video.duration || 0) + "%",
  );
  $("#caption").textContent = captions
    ? cues.find((c) => now >= c.a && now < c.b)?.text || ""
    : "";
}
video.ontimeupdate = progress;
async function loadSub(file) {
  const parse = (t) =>
    t.split(":").reduce((n, s) => n * 60 + Number(s.replace(",", ".")), 0);
  waitingForLibrary = false;
  const id = ++subRequest;
  let txt;
  try {
    const source = file.url ? await fetch(file.url) : file;
    if (file.url && !source.ok) throw Error();
    txt = (await source.text()).replace(/\r/g, "");
  } catch {
    if (id === subRequest) statusText("无法读取字幕，请重新选择 SRT 文件");
    return;
  }
  if (id !== subRequest) return;
  cues = [
    ...txt.matchAll(/([\d:.,]+) --> ([\d:.,]+).*\n([\s\S]*?)(?=\n\s*\n|$)/g),
  ].map((m) => ({
    a: parse(m[1]),
    b: parse(m[2]),
    text: m[3].replace(/<[^>]*>/g, ""),
  }));
  captions = true;
  $("#cc").title = cues.length
    ? file.name + " · 点击开关字幕，Shift + 点击更换"
    : "载入 SRT 字幕";
  $("#cc").setAttribute("aria-pressed", String(!!cues.length));
  $("#cc").classList.toggle("on", !!cues.length);
  progress();
  statusText(
    cues.length
      ? "已加载 " + cues.length + " 条字幕"
      : "无法解析，请使用 UTF-8 SRT 字幕",
  );
}
$("#cc").onclick = (e) => {
  if (!cues.length || e.shiftKey) return $("#subtitle").click();
  captions = !captions;
  $("#cc").setAttribute("aria-pressed", String(captions));
  $("#cc").classList.toggle("on", captions);
  progress();
};
document.addEventListener("click", (e) => {
  if (e.detail && e.target.closest("button")) e.target.closest("button").blur();
});
document.onkeydown = (e) => {
  if (
    $("dialog[open]") ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey ||
    e.target.matches("select,textarea")
  )
    return;
  if (e.key === "Shift") document.body.classList.add("peek");
  if (e.code === "Space" && !e.target.matches("button")) {
    e.preventDefault();
    toggle();
  }
  if (e.target.matches("input")) return;
  if (e.key === "ArrowLeft") jump(-5);
  if (e.key === "ArrowRight") jump(5);
  if (e.key.toLowerCase() === "f") $("#full").click();
  if (e.key.toLowerCase() === "r") scan(true);
};
window.onblur = () => document.body.classList.remove("peek");
document.onkeyup = (e) => {
  if (e.key === "Shift") document.body.classList.remove("peek");
};
setInterval(() => {
  if (!video.paused && !document.hidden) scan();
}, 850);
renderList();
if (window.slideSite) window.slideSite.init();
else
  fetch("/config")
    .then((r) => r.json())
    .then((c) => {
      library = c.subtitles || [];
      if (c.src && !video.src && source === "local" && requested === 0)
        loadVideo(c.src, c.name, c.at);
      else if (currentName && waitingForLibrary) autoSub();
    })
    .catch(() => statusText("请重新启动本地服务"));
