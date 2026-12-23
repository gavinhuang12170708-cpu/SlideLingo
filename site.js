"use strict";
// This adapter is only loaded on the static site. The desktop app uses /scan.
window.slideSite = (() => {
  const sample = new URL("sample.mp4", location.href).href;
  const demo = () => video.src === sample && !video.srcObject;
  const page = () => Math.min(2, Math.floor(video.currentTime / 8));
  const options = { sourceLanguage: "en", targetLanguage: "zh" };
  let worker,
    translator,
    creating,
    pageNo = -1;
  const cache = new Map();

  async function startOCR() {
    const base = new URL("ocr/", location.href).href;
    const w = await Tesseract.createWorker("eng", 1, {
      workerPath: base + "worker.min.js",
      corePath: base,
      langPath: base,
      workerBlobURL: false,
    });
    await w.setParameters({ tessedit_pageseg_mode: "11" });
    return w;
  }

  // Isolate red lettering that grayscale segmentation loses on busy slides.
  async function readLines(engine, frame) {
    const read = async canvas => {
      const { data } = await engine.recognize(canvas, {}, { blocks: true });
      return (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines));
    };
    const lines = await read(frame);
    const { width, height } = frame;
    const pixels = frame.getContext("2d").getImageData(0, 0, width, height);
    const a = pixels.data;
    let count = 0;
    for (let i = 0; i < a.length; i += 4) {
      const red = a[i] - Math.max(a[i+1], a[i+2]) > 65 && a[i+1] < 150;
      if (red) count++;
      a[i] = a[i+1] = a[i+2] = red ? 0 : 255;
    }
    if (count < width * height * 0.0005 || count > width * height * 0.12)
      return lines;
    const mask = document.createElement("canvas");
    mask.width = width;
    mask.height = height;
    mask.getContext("2d").putImageData(pixels, 0, 0);
    for (const extra of await read(mask)) {
      if (extra.confidence < 75 || !/[a-z]{2}/i.test(extra.text)) continue;
      const box = extra.bbox;
      const match = lines.findIndex(({ bbox: b }) => {
        const dx = Math.min(b.x1, box.x1) - Math.max(b.x0, box.x0);
        const dy = Math.min(b.y1, box.y1) - Math.max(b.y0, box.y0);
        return dx > 0 && dy > 0 &&
          dx * dy > 0.5 * (box.x1-box.x0) * (box.y1-box.y0);
      });
      if (match < 0) lines.push(extra);
      else if (lines[match].confidence < extra.confidence) lines[match] = extra;
    }
    return lines.sort((a,b) => a.bbox.y0 - b.bbox.y0);
  }

  async function recognize(frame) {
    if (demo()) {
      pageNo = page();
      return window.samplePages[pageNo].map((b) => ({ ...b }));
    }
    if (!translator) throw Error("请点击「启用本地翻译」");
    if (!worker)
      worker = startOCR().catch((err) => {
        worker = null;
        throw err;
      });
    const engine = await worker;
    const lines = await readLines(engine, frame);
    const result = [];
    for (const { text: raw, bbox, confidence } of lines) {
      const text = raw.trim();
      if (confidence < 45 || !/[a-z]{2}/i.test(text)) continue;
      if (!cache.has(text)) {
        const value = await translator.translate(text);
        if (cache.size >= 500) cache.delete(cache.keys().next().value);
        cache.set(text, value);
      }
      const { x0, x1, y0, y1 } = bbox,
        W = frame.width,
        H = frame.height;
      const h = (y1 - y0) / H;
      result.push({
        text,
        zh: cache.get(text),
        x: x0 / W,
        y: y0 / H,
        w: (x1 - x0) / W,
        h,
        line: h,
      });
      if (result.length >= 45) break;
    }
    return result;
  }

  function controls() {
    pageNo = -1;
    $("#enable").hidden =
      demo() || !!translator || (!video.src && !video.srcObject);
    $("#sample").hidden = demo();
    $("#tip").textContent = demo()
      ? "悬停或轻点英文看中文，点「中文覆盖」翻译整页。"
      : "视频在浏览器内处理。翻译自己的视频需要支持本地翻译的桌面版 Chrome。";
  }
  function showSample() {
    loadVideo(sample, "示例课 · AI 智能体如何工作.mp4");
    controls();
  }
  function init() {
    $("#sample").onclick = showSample;
    $("#enable").onclick = async () => {
      if (creating || translator) return;
      if (!("Translator" in window)) {
        $("#tip").textContent =
          "当前浏览器未提供本地翻译。请用新版桌面 Chrome，或点「示例课」体验。";
        return;
      }
      creating = true;
      const button = $("#enable");
      button.disabled = true;
      button.textContent = "准备语言包…";
      try {
        translator = await Translator.create({
          ...options,
          monitor(m) {
            m.addEventListener("downloadprogress", (e) => {
              if (e.loaded > 0)
                button.textContent =
                  "下载语言包 " + Math.round(e.loaded * 100) + "%";
            });
          },
        });
        controls();
        if (!demo()) scan(true);
      } catch {
        $("#tip").textContent =
          "语言包不可用。请检查桌面 Chrome 的网络和语言设置，或切回示例课。";
      } finally {
        creating = false;
        button.disabled = false;
        button.textContent = "启用本地翻译";
      }
    };
    video.addEventListener("loadstart", controls);
    video.addEventListener("loadeddata", async () => {
      controls();
      if (demo() || translator || creating || !window.Translator) return;
      try {
        if (await Translator.availability(options) === "available" &&
            !demo() && !creating && !translator) $("#enable").click();
      } catch {
        // Keep manual activation available on browsers without availability().
      }
    });
    video.addEventListener("timeupdate", () => {
      if (demo() && page() !== pageNo && !busy) scan(true);
    });
    layer.addEventListener("click", (event) => {
      const chip = event.target.closest(".chip.hover");
      if (!chip || !matchMedia("(hover: none)").matches) return;
      layer.querySelectorAll(".tap").forEach((b) => {
        if (b !== chip) b.classList.remove("tap");
      });
      chip.classList.toggle("tap");
    });
    showSample();
  }
  return { init, demo, recognize, ready: () => demo() || !!translator };
})();
