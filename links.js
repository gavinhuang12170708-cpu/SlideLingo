"use strict";
function parseLink(raw, forceMedia = false) {
  const url = new URL(raw.trim());
  if (url.protocol !== "https:" || url.username || url.password)
    throw Error("请使用不含账号密码的 HTTPS 链接");
  const host = url.hostname.toLowerCase();
  const on = (name) => host === name || host.endsWith("." + name);
  if (on("youtube.com") || on("youtu.be") || on("youtube-nocookie.com")) {
    const [route, param] = url.pathname.split("/").slice(1);
    const id = on("youtu.be")
      ? route
      : ["embed", "shorts", "live"].includes(route)
        ? param
        : url.searchParams.get("v");
    if (!/^[a-zA-Z0-9_-]{11}$/.test(id || ""))
      throw Error("请粘贴单条 YouTube 视频链接");
    const rawTime =
      url.searchParams.get("t") || url.searchParams.get("start") || "0";
    const t = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(rawTime);
    const start = t
      ? Number(t[1] || 0) * 3600 + Number(t[2] || 0) * 60 + Number(t[3] || 0)
      : 0;
    return {
      kind: "youtube",
      label: "YouTube",
      url: url.href,
      embed:
        "https://www.youtube.com/embed/" + id + "?playsinline=1&start=" + start,
    };
  }
  if (on("iqiyi.com") || on("iq.com") || on("qiyi.com"))
    return { kind: "site", label: "爱奇艺", url: url.href };
  if (forceMedia || /\.(mp4|webm|mov|m4v)$/i.test(url.pathname)) {
    let label = url.pathname.split("/").pop() || "在线视频";
    try {
      label = decodeURIComponent(label);
    } catch {}
    return { kind: "media", label, url: url.href };
  }
  return { kind: "site", label: host, url: url.href };
}
if (typeof module !== "undefined") module.exports = { parseLink };
