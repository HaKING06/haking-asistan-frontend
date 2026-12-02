"use strict";

function deliveryPath(value) {
  const path = value.trim().replace(/^\.\//, "");
  if (path.length > 180 || /[\x00-\x1f<>:"|?*\\]/.test(path)) return "";
  const invalidSegment = (part) => !part || part === "." || /[. ]$/.test(part);
  return path.split("/").some(invalidSegment) ? "" : path;
}

function inspectDelivery(expected, markdown) {
  const paths = [...new Set(expected.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))];
  const files = new Map();
  const portableNames = new Set();
  let unnamed = 0;
  let duplicates = 0;
  let fence = null;
  for (const line of markdown.split(/\r?\n/)) {
    if (!fence) {
      const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (!opening) continue;
      const info = /^\s*[\w#+.-]+\s+(.+?)\s*$/.exec(opening[2]);
      fence = { marker: opening[1], path: deliveryPath(info?.[1] || ""), hasContent: false };
      continue;
    }
    const marker = line.trim();
    if (marker.length >= fence.marker.length && marker === fence.marker[0].repeat(marker.length)) {
      const portableName = fence.path.toLowerCase();
      if (!fence.path) unnamed += 1;
      else if (portableNames.has(portableName)) duplicates += 1;
      else {
        portableNames.add(portableName);
        files.set(fence.path, fence.hasContent);
      }
      fence = null;
    } else if (marker) {
      fence.hasContent = true;
    }
  }

  const checks = [
    { id: "files", label: "Adlandırılmış, kapanmış dosya bloğu", pass: files.size > 0, detail: `${files.size} dosya bulundu.` },
    { id: "fences", label: "Kod blokları kapalı", pass: !fence, detail: fence ? "Son blok yarım kaldı." : "" },
    { id: "paths", label: "Kod bloklarında geçerli dosya yolu var", pass: unnamed === 0, detail: unnamed ? `${unnamed} adsız veya geçersiz blok.` : "" },
    { id: "duplicates", label: "Dosya yolları benzersiz", pass: duplicates === 0, detail: duplicates ? `${duplicates} tekrar bulundu.` : "" },
    { id: "content", label: "Dosyalar boş değil", pass: [...files.values()].every(Boolean), detail: [...files].filter(([, filled]) => !filled).map(([path]) => path).join(", ") },
  ];
  for (const path of paths) {
    const normalized = deliveryPath(path);
    checks.push({
      id: `expected:${path}`,
      label: path,
      pass: Boolean(normalized && files.get(normalized)),
      detail: !normalized ? "Geçersiz göreli yol." : !files.has(normalized) ? "Dosya eksik." : !files.get(normalized) ? "Dosya boş." : "",
    });
  }
  return { expected: paths.sort(), checks };
}

function compareDeliveries(baseline, report) {
  if (JSON.stringify(baseline.expected) !== JSON.stringify(report.expected)) return null;
  const previous = new Map(baseline.checks.map((check) => [check.id, check.pass]));
  return report.checks.reduce((changes, check) => {
    if (previous.get(check.id) === true && !check.pass) changes.regressions += 1;
    if (previous.get(check.id) === false && check.pass) changes.fixes += 1;
    return changes;
  }, { regressions: 0, fixes: 0 });
}

if (typeof module !== "undefined") module.exports = { inspectDelivery, compareDeliveries };

function setupDeliveryLab() {
  const form = document.querySelector("#delivery-form");
  const paths = document.querySelector("#delivery-paths");
  const source = document.querySelector("#delivery-source");
  const results = document.querySelector("#delivery-results");
  const status = document.querySelector("#delivery-status");
  const comparison = document.querySelector("#delivery-comparison");
  const baselineButton = document.querySelector("#delivery-baseline");
  const exportButton = document.querySelector("#delivery-export");
  const baselineKey = "haking_delivery_baseline_v1";
  let report = null;
  let baseline = null;

  try {
    const imported = sessionStorage.getItem("haking_delivery_import_v1");
    sessionStorage.removeItem("haking_delivery_import_v1");
    if (imported && imported.length <= 250000) source.value = imported;
    const saved = JSON.parse(sessionStorage.getItem(baselineKey) || "null");
    if (Array.isArray(saved?.expected) && Array.isArray(saved?.checks)) {
      baseline = saved;
      paths.value = baseline.expected.join("\n");
    }
  } catch {
    // The same-page workflow is available without browser storage.
  }

  const renderComparison = () => {
    comparison.hidden = !baseline;
    if (!baseline) return;
    const changes = compareDeliveries(baseline, report);
    comparison.textContent = changes
      ? `Referansa göre ${changes.fixes} düzeltme, ${changes.regressions} gerileme.`
      : "Beklenen dosyalar değişti. Karşılaştırmak için aynı listeyi kullan veya yeni referans kaydet.";
  };

  form.addEventListener("input", () => {
    if (!report) return;
    report = null;
    results.replaceChildren();
    comparison.hidden = true;
    baselineButton.disabled = true;
    exportButton.disabled = true;
    status.textContent = "Teslim düzenlendi. Güncel sonuçlar için kontrolü tekrar çalıştır.";
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    report = inspectDelivery(paths.value, source.value);
    const passed = report.checks.filter((check) => check.pass).length;
    status.textContent = `${report.checks.length} kontrolden ${passed} tanesi geçti.`;
    results.replaceChildren(...report.checks.map((check) => {
      const item = document.createElement("li");
      const state = document.createElement("strong");
      state.textContent = check.pass ? "Geçti" : "İncele";
      item.dataset.state = check.pass ? "pass" : "fail";
      item.append(state, check.label, check.detail ? ` · ${check.detail}` : "");
      return item;
    }));
    baselineButton.disabled = false;
    exportButton.disabled = false;
    renderComparison();
  });

  baselineButton.addEventListener("click", () => {
    baseline = report;
    // Keep only check results so subsequent revisions can be compared in this tab.
    try { sessionStorage.setItem(baselineKey, JSON.stringify(baseline)); } catch { /* Same page only. */ }
    comparison.hidden = false;
    comparison.textContent = "Referans kaydedildi. Yeni teslimi aynı dosya listesiyle kontrol et.";
  });

  exportButton.addEventListener("click", () => {
    const data = { ...report, comparison: baseline ? compareDeliveries(baseline, report) : null };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "haking-teslim-raporu.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  document.querySelector("#delivery-example").addEventListener("click", () => {
    paths.value = "index.html\nassets/app.js";
    source.value = "~~~html index.html\n<h1>Merhaba</h1>\n<script src=\"assets/app.js\"></script>\n~~~";
    form.requestSubmit();
  });
}

if (typeof document !== "undefined") setupDeliveryLab();
