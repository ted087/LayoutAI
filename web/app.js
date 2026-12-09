const get = id => document.getElementById(id);
const options = ["file", "source", "target", "engine", "mode", "mask", "gemini-key"].map(get).filter(Boolean);
const localBrowser = window.LayoutAIBrowser;
const samples = [...document.querySelectorAll("[data-file]")];
const tabs = [...document.querySelectorAll("[data-view]")];
const alignmentLabels = {left: "靠左", center: "置中", right: "靠右"};
const state = {image: "", original: "", regions: [], result: null, view: "compare", busy: false, gemini: false};
const png = data => "data:image/png;base64," + data;

function notice(text = "", error = false) {
  get("notice").textContent = text;
  get("notice").classList.toggle("error", error);
}

function actions() {
  for (const control of [...options, ...samples]) control.disabled = state.busy;
  get("run").disabled = state.busy || !state.image;
  get("rebuild").disabled = state.busy || !state.regions.length;
  get("download").hidden = state.busy || !state.result?.count;
  for (const field of document.querySelectorAll(".region textarea")) field.disabled = state.busy;
}

async function busy(action) {
  if (state.busy) return;
  state.busy = true;
  actions();
  try {
    await action();
  } catch (error) {
    notice(error.message || "處理失敗，請重試。", true);
  } finally {
    state.busy = false;
    actions();
  }
}

async function api(endpoint, data) {
  if (localBrowser) {
    return localBrowser[endpoint](data, {key: get("gemini-key").value.trim(), notice});
  }
  const response = await fetch("/api/" + endpoint, {
    method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(data)
  });
  const content = await response.json();
  if (!response.ok) throw Error(content.error);
  return content;
}

function setImage(element, source) {
  if (source && element.getAttribute("src") !== source) element.src = source;
  if (!source) element.removeAttribute("src");
  element.hidden = !source;
}

function previews() {
  const {view, result, regions} = state;
  for (const button of tabs) {
    const name = button.dataset.view;
    button.disabled = name === "ocr" ? !regions.length : ["repair", "mask"].includes(name) && !result;
    button.setAttribute("aria-pressed", String(name === view));
  }
  const showOCR = view === "ocr";
  const layer = get("ocr-layer");
  layer.hidden = !showOCR;
  if (showOCR) drawBoxes(layer);
  const label = {compare: "翻譯結果", repair: "背景修復後", mask: "遮罩（白色為修補區）", ocr: "翻譯結果"};
  get("label-a").textContent = showOCR ? "原始圖片 · OCR 座標" : "原始圖片";
  get("label-b").textContent = label[view];
  const output = result?.[{repair: "repaired", mask: "mask"}[view] || "result"];
  setImage(get("result"), output ? png(output) : "");
  setImage(get("original"), state.original);
  get("placeholder-a").hidden = Boolean(state.original);
  get("placeholder-b").hidden = Boolean(output);
  actions();
}

function drawBoxes(layer) {
  layer.width = state.width;
  layer.height = state.height;
  const context = layer.getContext("2d");
  const size = Math.max(12, Math.round(layer.width / 44));
  context.font = `bold ${size}px Segoe UI`;
  context.lineWidth = Math.max(2, layer.width / 330);
  for (const region of state.regions) {
    const [first, ...rest] = region.polygon;
    context.beginPath();
    context.moveTo(...first);
    for (const point of rest) context.lineTo(...point);
    context.closePath();
    context.strokeStyle = "#35a782";
    context.fillStyle = "#35a78233";
    context.fill();
    context.stroke();
    const y = Math.max(size + 6, Math.min(...region.polygon.map(point => point[1])));
    const width = context.measureText(region.id).width + 14;
    context.fillStyle = "#175643";
    context.fillRect(first[0], y - size - 6, width, size + 6);
    context.fillStyle = "#fff";
    context.fillText(region.id, first[0] + 7, y - 5);
  }
}

function resetOutput() {
  state.regions = [];
  state.result = null;
  state.view = "compare";
  get("review").hidden = true;
  get("trace").hidden = true;
  get("trace").open = false;
  get("evidence").textContent = "";
  previews();
}

async function load(file) {
  if (!file) return;
  if (file.size > 10 * 1024 * 1024 || !["image/jpeg", "image/png"].includes(file.type)) {
    throw Error("請選擇 10 MB 以內的 JPG 或 PNG。");
  }
  const url = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error("讀取檔案失敗。"));
    reader.readAsDataURL(file);
  });
  const preview = new Image();
  preview.src = url;
  await preview.decode().catch(() => { throw Error("無法讀取圖片，請確認檔案未損壞。"); });
  state.original = url;
  state.image = url.split(",")[1];
  state.filename = file.name;
  get("filename").textContent = file.name;
  get("info").textContent = `${preview.naturalWidth} × ${preview.naturalHeight} px`;
  resetOutput();
  notice("圖片已載入。");
}

function showRegions() {
  get("review").hidden = false;
  const list = get("regions");
  list.replaceChildren();
  for (const region of state.regions) {
    const row = document.createElement("label");
    row.className = "region";
    const label = document.createElement("strong");
    label.textContent = `${region.id} · ${region.text}`;
    const alignment = alignmentLabels[region.alignment];
    if (alignment) {
      const tag = document.createElement("small");
      tag.className = "align-note";
      tag.textContent = alignment;
      label.append(" ", tag);
    }
    const field = document.createElement("textarea");
    field.rows = 1;
    field.maxLength = 300;
    field.placeholder = "輸入譯文，留空保留原文";
    field.value = region.translation;
    field.addEventListener("input", () => {
      region.translation = field.value;
      get("download").hidden = true;
      state.result = null;
      state.view = "compare";
      previews();
      summary();
      notice("譯文已修改，請按「套用譯文」。");
    });
    row.append(label, field);
    list.append(row);
  }
  summary();
  actions();
}

function summary() {
  const missing = state.regions.filter(region => !region.translation.trim()).length;
  get("count").textContent = `${state.regions.length} 個區塊 · ${missing} 個待填譯文`;
}

async function rebuild() {
  notice("正在修復背景與重建文字…");
  if (localBrowser) {
    const fields = document.querySelectorAll(".region textarea");
    state.regions.forEach((region, index) => {
      const clean = localBrowser.normalizeTranslation(region.translation, get("target").value);
      if (clean !== region.translation) {
        region.translation = clean;
        fields[index].value = clean;
      }
    });
  }
  const response = await api("rebuild", {image: state.image, regions: state.regions, mask: get("mask").value});
  state.result = response;
  state.view = "compare";
  const download = get("download");
  download.href = png(response.result);
  download.download = state.filename.replace(/\.[^.]+$/, "") + "-layoutai.png";
  previews();
  summary();
  notice(`已重建 ${response.count}／${state.regions.length} 個區塊。` + (response.warnings.length ? " " + response.warnings.join(" ") : ""));
}

function modeHelp() {
  const key = get("gemini-key");
  if (key) {
    const showKey = get("mode").value === "gemini";
    get("key-fields").hidden = !showKey;
    get("mode-help").textContent = showKey
      ? "使用你自己的金鑰與 Gemini 額度。"
      : get("mode").value === "glossary"
        ? "適用英文範例與常見技術標籤，不需要金鑰。"
        : "辨識後自行填寫譯文，未填區塊會保留原文。";
    return;
  }
  get("mode-help").textContent = {
    glossary: "適用英文技術標籤，詞庫外的文字可手動補譯。",
    gemini: state.gemini ? "只會將 OCR 文字送至 Google，圖片在本機處理。" : "尚未設定伺服器端 GEMINI_API_KEY。",
    manual: "辨識後自行填寫譯文，未填區塊會保留原文。",
  }[get("mode").value];
}

get("file").addEventListener("change", event => {
  const file = event.target.files[0];
  event.target.value = "";
  busy(() => load(file));
});
const drop = document.querySelector(".upload");
drop.addEventListener("dragover", event => { event.preventDefault(); drop.classList.add("drag"); });
drop.addEventListener("dragleave", () => drop.classList.remove("drag"));
drop.addEventListener("drop", event => {
  event.preventDefault();
  drop.classList.remove("drag");
  busy(() => load(event.dataTransfer.files[0]));
});
for (const button of samples) {
  button.addEventListener("click", () => busy(async () => {
    const response = await fetch((localBrowser ? "./samples/" : "/samples/") + button.dataset.file);
    if (!response.ok) throw Error("範例載入失敗。");
    const blob = await response.blob();
    await load(new File([blob], button.dataset.file, {type: blob.type}));
  }));
}
for (const button of tabs) {
  button.addEventListener("click", () => { state.view = button.dataset.view; previews(); });
}
for (const name of ["source", "target", "engine", "mode"]) {
  get(name).addEventListener("change", () => {
    modeHelp();
    if (state.regions.length) {
      resetOutput();
      notice("設定已更新，請重新辨識與翻譯。");
    }
  });
}
get("mask").addEventListener("change", () => {
  if (state.regions.length) {
    state.result = null;
    state.view = "compare";
    previews();
    notice("遮罩已變更，請按「套用譯文」。");
  }
});
get("rebuild").addEventListener("click", () => busy(rebuild));
get("run").addEventListener("click", () => busy(async () => {
  const [source, target, engine, mode] = ["source", "target", "engine", "mode"].map(id => get(id).value);
  if (source === target) throw Error("請選擇不同的原文語言與目標語言。");
  if (mode === "glossary" && (source !== "en" || target !== "zh-TW")) throw Error("詞庫模式支援英文翻成繁體中文。");
  if (localBrowser && mode === "gemini" && !get("gemini-key").value.trim()) {
    throw Error("請先輸入你的 Gemini API Key，或選擇離線詞庫以試用。");
  }
  resetOutput();
  notice("正在辨識圖片文字與座標…");
  const data = await api("ocr", {image: state.image, source, engine});
  Object.assign(state, {regions: data.regions, original: png(data.original), width: data.width, height: data.height, view: "ocr"});
  const engineName = {"windows": "Windows OCR", "paddle": "PaddleOCR", "browser": "Tesseract.js"}[engine];
  get("info").textContent = `${data.width} × ${data.height} px · ${engineName}`;
  showRegions();
  previews();
  notice("正在取得譯文…");
  const {translations, alignments, evidence} = await api("translate", {source, target, mode, regions: state.regions});
  for (const region of state.regions) {
    region.translation = translations[region.id] || "";
    if (alignments) region.alignment = alignments[region.id];
  }
  showRegions();
  if (evidence) {
    get("trace").hidden = false;
    get("evidence").textContent = JSON.stringify(evidence, null, 2);
  }
  if (state.regions.some(region => region.translation)) await rebuild();
  else notice("辨識完成。請在文字區塊填寫譯文。");
}));

modeHelp();
if (!localBrowser) fetch("/api/config").then(response => response.json()).then(config => {
  state.gemini = config.gemini;
  if (!config.windows) {
    get("engine").options[0].disabled = true;
    get("engine").value = "paddle";
  }
  modeHelp();
}).catch(() => notice("無法連線到 LayoutAI 伺服器。", true));
