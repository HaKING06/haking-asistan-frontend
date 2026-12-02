// Uygulama başlangıç noktası

const chatInputEl = document.getElementById("chat-input");
const sendBtnEl = document.getElementById("send-btn");
const newChatBtnEl = document.getElementById("new-chat-btn");
const fileInputEl = document.getElementById("file-input");
const attachFileBtnEl = document.getElementById("attach-file-btn");
const removeFileBtnEl = document.getElementById("remove-file-btn");
const fileSelectionEl = document.getElementById("file-selection");
const fileSelectionNameEl = document.getElementById("file-selection-name");
const aiModeSelectEl = document.getElementById("ai-mode");
const requestedMode = new URLSearchParams(location.search).get("mode");
if (["prompt", "crazy"].includes(requestedMode)) aiModeSelectEl.value = requestedMode;
const modePickerTriggerEl = document.getElementById("mode-picker-trigger");
const modePickerMenuEl = document.getElementById("mode-picker-menu");
const modePickerLabelEl = document.getElementById("mode-picker-label");
const crazyModePickerTitleEl = document.getElementById("mode-option-crazy-title");
const aiCreditsStatusEl = document.getElementById("ai-credits-status");
const lowCreditAlertEl = document.getElementById("low-credit-alert");
const lowCreditAlertDismissEl = document.getElementById("low-credit-alert-dismiss");
const BACKEND_KEEPALIVE_INTERVAL_MS = 10 * 60 * 1000;
const CHAT_CONTEXT_MAX_MESSAGES = 24;
const CHAT_CONTEXT_MAX_CHARS = 24000;
const MAX_SOURCE_FILE_BYTES = 64 * 1024;
const ALLOWED_SOURCE_FILE_EXTENSIONS = new Set([
  "html", "htm", "css", "js", "mjs", "cjs", "ts", "tsx", "jsx", "py", "java",
  "cs", "c", "h", "cpp", "hpp", "go", "rs", "php", "rb", "json", "md", "txt",
  "xml", "yaml", "yml", "sql", "sh", "vue", "svelte", "toml", "ini",
]);
const EMBEDDED_SECRET_PATTERN = /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----|(?:AIza[\w-]{30,}|AQ\.[\w-]{30,})|\b(?:sk-(?:live|test|proj)-[\w-]{12,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{20,})\b|\bpostgres(?:ql)?:\/\/[^/\s:]+:[^@\s/]+@/;
let backendKeepaliveTimer = null;
let selectedSourceFile = null;
let isReadingSourceFile = false;
let lowCreditAlertDismissed = false;

lowCreditAlertDismissEl?.addEventListener("click", () => {
  lowCreditAlertDismissed = true;
  lowCreditAlertEl?.classList.add("hidden");
  lowCreditAlertEl?.setAttribute("aria-hidden", "true");
});

function syncModePickerSelection() {
  if (!aiModeSelectEl || !modePickerMenuEl || !modePickerLabelEl) return;
  const selectedMode = ["crazy", "prompt"].includes(aiModeSelectEl.value) ? aiModeSelectEl.value : "normal";
  for (const option of modePickerMenuEl.querySelectorAll("[data-mode]")) {
    option.setAttribute("aria-selected", String(option.dataset.mode === selectedMode));
  }
  const selectedNativeOption = aiModeSelectEl.querySelector(
    `option[value="${selectedMode}"]`
  );
  modePickerLabelEl.textContent = selectedMode === "crazy"
    ? (crazyModePickerTitleEl?.textContent || selectedNativeOption?.textContent || "Çılgın Mod")
    : selectedMode === "prompt" ? "Prompt Modu · 5 kredi" : "Normal · kredi harcamaz";
  const modeInfo = document.getElementById("composer-mode-info");
  if (modeInfo) {
    modeInfo.href = selectedMode === "crazy" ? "./crazy.html" : "./prompt-yaz.html";
    modeInfo.setAttribute("aria-label", selectedMode === "crazy" ? "Çılgın Mod hakkında" : "Prompt Modu hakkında");
  }
  document.getElementById("prompt-workshop-bar").hidden = selectedMode !== "prompt";
  chatInputEl.placeholder = selectedMode === "prompt" ? "Ne üretmek istediğini ve kullanacağın AI aracını yaz…" : "Bir fikir veya kod paylaş…";
  if (selectedMode === "prompt" && AppState.promptContextStart == null) {
    const previous = [...AppState.history].reverse().find(item => item.role === "user" && item.mode === "prompt" && item.promptSession);
    AppState.promptSessionId = previous?.promptSession || crypto.randomUUID();
    AppState.promptContextStart = 0;
    AppState.promptReady = false;
    AppState.promptBrief = null;
    document.getElementById("prompt-generate-btn").disabled = true;
    document.getElementById("prompt-workshop-status").textContent = "İsteğini anlat; soruları sohbetten yanıtla. Keşif ücretsiz.";
  }
  if (selectedMode === "prompt" && AppState.promptBrief && !sendBtnEl.disabled) {
    document.getElementById("prompt-generate-btn").disabled = !AppState.promptReady;
    document.getElementById("prompt-workshop-status").textContent = AppState.promptReady ? `Hazır: ${AppState.promptBrief.goal}` : "Kaldığımız yerden devam edelim; cevaplarını yaz.";
  }
}

function closeModePicker(restoreFocus = false) {
  if (!modePickerMenuEl || !modePickerTriggerEl) return;
  modePickerMenuEl.hidden = true;
  modePickerTriggerEl.setAttribute("aria-expanded", "false");
  if (restoreFocus) modePickerTriggerEl.focus();
}

function openModePicker() {
  if (!modePickerMenuEl || !modePickerTriggerEl) return;
  modePickerMenuEl.hidden = false;
  modePickerTriggerEl.setAttribute("aria-expanded", "true");
  const selected = modePickerMenuEl.querySelector('[aria-selected="true"]');
  (selected || modePickerMenuEl.querySelector("[data-mode]"))?.focus();
}

modePickerTriggerEl?.addEventListener("click", () => {
  if (modePickerMenuEl?.hidden) openModePicker();
  else closeModePicker();
});

modePickerTriggerEl?.addEventListener("keydown", (event) => {
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    openModePicker();
  } else if (event.key === "Escape") {
    closeModePicker();
  }
});

modePickerMenuEl?.addEventListener("click", (event) => {
  const option = event.target.closest("[data-mode]");
  if (!option || !aiModeSelectEl) return;
  aiModeSelectEl.value = ["crazy", "prompt"].includes(option.dataset.mode) ? option.dataset.mode : "normal";
  aiModeSelectEl.dispatchEvent(new Event("change", { bubbles: true }));
  syncModePickerSelection();
  closeModePicker(true);
});

modePickerMenuEl?.addEventListener("keydown", (event) => {
  const options = [...modePickerMenuEl.querySelectorAll("[data-mode]")];
  const currentIndex = options.indexOf(document.activeElement);
  let nextIndex = currentIndex;
  if (event.key === "ArrowDown") nextIndex = (currentIndex + 1) % options.length;
  else if (event.key === "ArrowUp") nextIndex = (currentIndex - 1 + options.length) % options.length;
  else if (event.key === "Home") nextIndex = 0;
  else if (event.key === "End") nextIndex = options.length - 1;
  else if (event.key === "Escape") {
    event.preventDefault();
    closeModePicker(true);
    return;
  } else {
    return;
  }
  event.preventDefault();
  options[nextIndex]?.focus();
});

document.addEventListener("pointerdown", (event) => {
  if (!event.target.closest("#mode-picker")) closeModePicker();
});

syncModePickerSelection();

async function refreshAiCreditBalance() {
  if (!AppState.token || !aiCreditsStatusEl) return;
  aiCreditsStatusEl.textContent = "Kredi bakiyesi yükleniyor…";
  aiCreditsStatusEl.setAttribute("aria-label", "Kredi bakiyesi yükleniyor");
  aiCreditsStatusEl.removeAttribute("title");
  try {
    const balance = await apiGetAiCredits(AppState.token);
    if (!balance.ok) throw new Error(balance.message);
    aiCreditsStatusEl.textContent = `${balance.total_credits} aktif kredi · Ayrıntılar`;
    aiCreditsStatusEl.setAttribute("aria-label", `${balance.total_credits} aktif kredi. Kredi yenilenme ve bitiş tarihlerini ayarlarda görüntüle.`);
    aiCreditsStatusEl.dataset.low = String(balance.total_credits <= 30);
    aiCreditsStatusEl.title = "Aylık yenilenme ve satın alınan kredi paketlerinin bitiş tarihlerini ayarlarda gör.";
    if (lowCreditAlertEl) {
      const isLow = balance.total_credits <= 30;
      if (!isLow) lowCreditAlertDismissed = false;
      const hideAlert = !isLow || lowCreditAlertDismissed;
      lowCreditAlertEl.classList.toggle("hidden", hideAlert);
      lowCreditAlertEl.setAttribute("aria-hidden", String(hideAlert));
    }
    AppState.credits = balance;
    const crazyOption = aiModeSelectEl?.querySelector('option[value="crazy"]');
    if (crazyOption) crazyOption.textContent = "Çılgın Mod · " + balance.crazy_mode_cost + " kredi";
    if (crazyModePickerTitleEl) crazyModePickerTitleEl.textContent = "Çılgın Mod · " + balance.crazy_mode_cost + " kredi";
    syncModePickerSelection();
  } catch (error) {
    aiCreditsStatusEl.textContent = "Kredi bakiyesi şu an alınamadı";
    aiCreditsStatusEl.title = error.message;
  }
}

function setFileSelectionMessage(message, isError = false) {
  fileSelectionNameEl.textContent = message;
  fileSelectionEl.classList.remove("hidden", "has-error");
  if (isError) fileSelectionEl.classList.add("has-error");
  removeFileBtnEl.classList.toggle("hidden", isError || !selectedSourceFile);
}

function clearSelectedSourceFile() {
  selectedSourceFile = null;
  isReadingSourceFile = false;
  fileInputEl.value = "";
  fileSelectionNameEl.textContent = "";
  fileSelectionEl.classList.add("hidden");
  fileSelectionEl.classList.remove("has-error");
  removeFileBtnEl.classList.remove("hidden");
}

function formatFileSize(bytes) {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

async function readSourceFile(file) {
  selectedSourceFile = null;
  isReadingSourceFile = false;
  const name = file.name;
  const extension = name.split(".").pop()?.toLowerCase();
  if (!name || name.length > 120 || /[\\/:\u0000-\u001f]/.test(name) || !name.includes(".")) {
    setFileSelectionMessage("Dosya adı geçersiz.", true);
    return;
  }
  if (name.toLowerCase().startsWith(".env") || ["id_rsa.txt", "credentials.txt", "secrets.json"].includes(name.toLowerCase())) {
    setFileSelectionMessage("Gizli bilgi içerebilecek bu dosya türü yüklenemez.", true);
    return;
  }
  if (!ALLOWED_SOURCE_FILE_EXTENSIONS.has(extension)) {
    setFileSelectionMessage("Bu dosya türüne izin verilmiyor. Yalnızca kaynak kod ve metin dosyaları seç.", true);
    return;
  }
  if (file.size > MAX_SOURCE_FILE_BYTES) {
    setFileSelectionMessage("Dosya 64 KB sınırını aşıyor. Daha küçük bir dosya seç.", true);
    return;
  }

  isReadingSourceFile = true;
  setFileSelectionMessage(`${name} okunuyor…`);
  try {
    const bytes = await file.arrayBuffer();
    const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
    if (content.includes("\u0000") || /[\u0001-\u0008\u000B\u000C\u000E-\u001F]/.test(content)) {
      throw new Error("Dosya geçerli bir metin/kaynak kod dosyası değil.");
    }
    if (EMBEDDED_SECRET_PATTERN.test(content)) {
      throw new Error("Dosyada gizli anahtar olabilecek bir değer bulundu. Güvenliğin için önce bu değeri kaldır.");
    }
    selectedSourceFile = { name, content, size: file.size };
    setFileSelectionMessage(`${name} · ${formatFileSize(file.size)} · gönderildiğinde AI sağlayıcısına iletilir.`);
  } catch (error) {
    setFileSelectionMessage(error instanceof TypeError ? "Dosya UTF-8 metni olarak okunamadı." : error.message, true);
  } finally {
    isReadingSourceFile = false;
    fileInputEl.value = "";
  }
}

attachFileBtnEl.addEventListener("click", () => {
  if (!sendBtnEl.disabled && !isReadingSourceFile) fileInputEl.click();
});
fileInputEl.addEventListener("change", () => {
  const [file] = fileInputEl.files || [];
  if (file) void readSourceFile(file);
});
removeFileBtnEl.addEventListener("click", clearSelectedSourceFile);

function stopBackendKeepAlive() {
  if (backendKeepaliveTimer !== null) {
    window.clearInterval(backendKeepaliveTimer);
    backendKeepaliveTimer = null;
  }
}

function startBackendKeepAlive() {
  stopBackendKeepAlive();
  if (!AppState.token || !AppState.email || document.visibilityState !== "visible") return;

  backendKeepaliveTimer = window.setInterval(() => {
    if (
      !AppState.token ||
      !AppState.email ||
      document.visibilityState !== "visible" ||
      !navigator.onLine ||
      sendBtnEl.disabled
    ) {
      return;
    }

    void apiKeepAlive().catch((error) => {
      console.info("Hafif sunucu kontrolü başarısız; sonraki kontrolde tekrar denenecek.", error.message);
    });
  }, BACKEND_KEEPALIVE_INTERVAL_MS);
}

let sessionValidationPending = false;
async function restoreSession() {
  if (sessionValidationPending) return;
  if (!AppState.token) { uiShowLogin(); return; }
  const token = AppState.token;
  sessionValidationPending = true;
  AppState.sessionReady = false;
  uiShowSessionShell();
  try {
    const session = await apiValidateSession(token);
    if (AppState.token !== token) return;
    if (!session.ok) {
      if (session.unauthorized) {
        clearSession(); uiShowLogin();
        showAuthError("Oturumun sona erdi. Yeniden giriş yapabilirsin.");
      } else {
        uiShowSessionShell("Sunucuya henüz ulaşılamadı. Oturumun korunuyor.", true);
      }
      return;
    }
    saveSession(token, session.email);
    uiShowChat(session.email, session.name);
    startBackendKeepAlive();
    void apiWarmup().catch(() => {});
  } catch {
    if (AppState.token === token) uiShowSessionShell("Bağlantı bekleniyor. Yeniden deneyebilirsin.", true);
  } finally { sessionValidationPending = false; }
}

document.addEventListener("DOMContentLoaded", restoreSession);
document.getElementById("session-retry").addEventListener("click", restoreSession);
document.getElementById("session-signin").addEventListener("click", () => { clearSession(); uiShowLogin(); });

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    stopBackendKeepAlive();
    return;
  }

  if (AppState.email && AppState.token) {
    void apiWarmup()
      .then(startBackendKeepAlive)
      .catch((error) => console.info("Backend hazırlanıyor:", error.message));
  }
});

window.addEventListener("online", () => {
  if (!AppState.email || !AppState.token || document.visibilityState !== "visible") return;
  void apiWarmup()
    .then(startBackendKeepAlive)
    .catch((error) => console.info("Backend bağlantısı yeniden deneniyor:", error.message));
});

sendBtnEl.addEventListener("click", sendMessageFromUI);
chatInputEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessageFromUI();
  }
});

chatInputEl.addEventListener("input", () => {
  chatInputEl.style.height = "auto";
  chatInputEl.style.height = `${Math.min(chatInputEl.scrollHeight, 170)}px`;
});

function startNewConversation() {
  if (sendBtnEl.disabled) return;
  uiShowTyping(false);
  chatInputEl.value = "";
  chatInputEl.style.height = "auto";
  clearSelectedSourceFile();
  uiStartNewChat();
  chatInputEl.focus();
}
newChatBtnEl.addEventListener("click", startNewConversation);
document.getElementById("mobile-new-chat-btn").addEventListener("click", startNewConversation);

document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    newChatBtnEl.click();
  }
});

document.getElementById("chat-window").addEventListener("click", (event) => {
  if (event.target.closest("[data-continue-partial]")) {
    event.target.closest(".continue-response-row")?.remove();
    if (AppState.incompleteMode && aiModeSelectEl) {
      aiModeSelectEl.value = AppState.incompleteMode;
      aiModeSelectEl.dispatchEvent(new Event("change", { bubbles: true }));
      syncModePickerSelection();
    }
    chatInputEl.value = "Kaldığın yerden devam et. Önceki yanıtında tamamladığın kodu veya açıklamayı tekrarlama; son eksik satırdan sürdür, tüm dosyaları ve kapanışları tamamla.";
    sendMessageFromUI();
    return;
  }
  const promptCard = event.target.closest("[data-prompt]");
  if (!promptCard) return;
  chatInputEl.value = promptCard.dataset.prompt;
  sendMessageFromUI();
});

document.getElementById("clear-chat-history-btn")?.addEventListener("click", () => {
  if (!AppState.email || !window.confirm("Bu cihazda saklanan aktif sohbet geçmişi silinsin mi?")) return;
  uiStartNewChat();
  const status = document.getElementById("chat-history-status");
  if (status) status.textContent = "Bu cihazdaki sohbet geçmişi silindi.";
});

function buildPromptContext(history, message) {
  const belongs = item => item.mode === "prompt" && item.promptSession === AppState.promptSessionId;
  const first = history.findIndex(belongs);
  const planReference = /bu plan|önceki plan|normal mod/i;
  const importedPlan = planReference.test(message) || history.some(item => belongs(item) && item.role === "user" && planReference.test(item.content));
  const prelude = first >= 0 && history[first].promptIncludesPrelude;
  const start = importedPlan || prelude ? 0 : first >= 0 ? first : (AppState.promptContextStart ?? 0);
  return buildChatContext(history.filter((item, index) =>
    belongs(item) || (index >= start && (!item.mode || item.mode === "normal"))
  ));
}

function buildChatContext(history) {
  const entries = Array.isArray(history) ? history : [];
  if (!entries.length) return [];
  const recent = entries.slice(-(CHAT_CONTEXT_MAX_MESSAGES - 1));
  const firstUser = entries.find((item) => item.role === "user");
  const anchor = firstUser && (!recent.includes(firstUser) || recent.reduce((size, item) => size + item.content.length, 0) > CHAT_CONTEXT_MAX_CHARS)
    ? { role: "user", content: `[Projenin ilk isteği]\n${firstUser.content.slice(0, 3500)}` }
    : null;
  let budget = CHAT_CONTEXT_MAX_CHARS - (anchor?.content.length || 0);
  const selected = [];
  for (const item of recent.slice().reverse()) {
    if (anchor && item === firstUser) continue;
    if (budget <= 0) break;
    const itemBudget = Math.min(budget, 12000);
    const content = item.content.length > itemBudget ? item.content.slice(-itemBudget) : item.content;
    selected.unshift({ role: item.role, content, ...(item.mode ? {mode: item.mode} : {}) });
    budget -= content.length;
  }
  return anchor ? [anchor, ...selected].slice(-CHAT_CONTEXT_MAX_MESSAGES) : selected;
}

function extractCompletedCodeFiles(content) {
  const completed = [];
  let openFilename = "";
  let inCodeBlock = false;
  let pendingFilename = "";
  for (const line of String(content || "").split(/\r?\n/)) {
    if (inCodeBlock) {
      if (/^\s*```\s*$/.test(line)) {
        if (openFilename) completed.push(openFilename);
        openFilename = "";
        inCodeBlock = false;
      }
      continue;
    }
    const opening = line.match(/^\s*```([^\s`]*)?(?:\s+(.+?))?\s*$/);
    if (opening) {
      openFilename = uiExtractProjectFilename(`${opening[1] || ""} ${opening[2] || ""}`) || pendingFilename;
      pendingFilename = "";
      inCodeBlock = true;
      continue;
    }
    if (/^\s*(?:dosya(?:\s+adı)?|file)\s*[:=-]/i.test(line)) {
      pendingFilename = uiExtractProjectFilename(line) || "";
    }
  }
  return normalizeCompletedFiles(completed);
}

function rememberIncompleteCodeFiles(content, isContinuation) {
  const previous = isContinuation ? AppState.incompleteFiles : [];
  AppState.incompleteFiles = normalizeCompletedFiles([...previous, ...extractCompletedCodeFiles(content)]);
}

function setSendButtonBusy(busy) {
  sendBtnEl.classList.toggle("is-busy", busy);
  sendBtnEl.setAttribute("aria-busy", String(busy));
  sendBtnEl.setAttribute("aria-label", busy ? "Yanıt hazırlanıyor" : "Mesajı gönder");
  sendBtnEl.title = busy ? "Yanıt hazırlanıyor" : "Mesajı gönder";
}

async function sendMessageFromUI(promptAction = "clarify") {
  if (!AppState.sessionReady) return;
  if (typeof promptAction !== "string") promptAction = "clarify";
  const attachment = selectedSourceFile;
  if (promptAction === "generate" && !chatInputEl.value.trim() && !attachment && !AppState.history.some(item => item.role === "user")) {
    document.getElementById("prompt-workshop-status").textContent = "Önce ne yapmak istediğini mesaj alanına yaz.";
    chatInputEl.focus();
    return;
  }
  const message = chatInputEl.value.trim() || (promptAction === "generate" ? "Konuşmada netleştirdiğimiz amaç, kararlar ve özel talimatlarla nihai agent promptunu üret." : "") || (attachment ? "Yüklediğim dosyayı incele ve varsa hataları açıkla; gerekirse düzeltilmiş kodu öner." : "");
  if ((!message && !attachment) || sendBtnEl.disabled || isReadingSourceFile) return;

  if (!AppState.email || !AppState.token) {
    uiShowLogin();
    loginErrorEl.textContent = "Sohbeti kullanmak için hesabına giriş yapmalısın.";
    return;
  }

  const projectCard = promptAction === "clarify" && !attachment && handleProjectCard(AppState.email, message);
  if (projectCard) {
    if (!projectCard.keepInput) chatInputEl.value = projectCard.draft ?? "";
    chatInputEl.dispatchEvent(new Event("input"));
    uiAddAssistantMessage(projectCard.notice);
    chatInputEl.focus();
    return;
  }

  const mode = ["crazy", "prompt"].includes(aiModeSelectEl?.value) ? aiModeSelectEl.value : "normal";
  if (mode === "prompt" && promptAction === "clarify" && /prompt(?:u|unu)?[\s\S]{0,40}(?:hazırla|üret|oluştur)/i.test(message)) promptAction = "generate";
  if (mode === "prompt" && !AppState.promptSessionId) AppState.promptSessionId = crypto.randomUUID();

  const generateButton = document.getElementById("prompt-generate-btn");
  if (generateButton) generateButton.disabled = true;
  document.getElementById("prompt-new-task-btn").disabled = true;
  const displayedMessage = attachment
    ? `${message}\n\nEklenen dosya: ${attachment.name}`
    : message;
  uiAddUserMessage(displayedMessage);
  chatInputEl.value = "";
  chatInputEl.style.height = "auto";
  sendBtnEl.disabled = true;
  setSendButtonBusy(true);
  newChatBtnEl.disabled = true;
  document.getElementById("mobile-new-chat-btn").disabled = true;
  attachFileBtnEl.disabled = true;
  removeFileBtnEl.disabled = true;
  uiShowTyping(true, mode);

  let assistantBubble = null;
  let hasReceivedChunk = false;
  let assistantReply = "";
  const continueIntent = mode !== "prompt" && AppState.history.some((item) => item.role === "assistant") && /^(?:lütfen\s+)?(?:devam(?:\s+et)?|kaldığın\s+yerden(?:\s+devam\s+et)?|sürdür)(?:[.!\s]|$)/i.test(message);
  const previousUsage = continueIntent
    ? [...AppState.history].reverse().find((item) => item.role === "assistant")?.usage
    : null;
  const providerUsage = previousUsage
    ? { ...previousUsage, mode, production: [...(previousUsage.production || [])] }
    : { mode, research: "not_used", brief: null, production: [] };
  const completedFileNote = continueIntent && AppState.incompleteFiles.length
    ? ` Tamamlanan dosyalar: ${AppState.incompleteFiles.join(", ")}. Bunları yeniden üretme.`
    : "";
  const historyUserMessage = displayedMessage;
  let draftPersistTimer = null;
  const persistStreamingDraft = () => {
    if (draftPersistTimer !== null) return;
    draftPersistTimer = window.setTimeout(() => {
      draftPersistTimer = null;
      rememberIncompleteCodeFiles(assistantReply, continueIntent);
      saveChatHistory(
        AppState.email,
        [...AppState.history, { role: "user", content: historyUserMessage, mode, ...(mode === "prompt" ? {promptSession: AppState.promptSessionId, promptIncludesPrelude: AppState.promptContextStart === 0} : {}) }, { role: "assistant", content: assistantReply, usage: providerUsage, mode, ...(mode === "prompt" ? {promptSession: AppState.promptSessionId} : {}) }],
        true,
        mode
      );
    }, 700);
  };
  const requestMessage = continueIntent
    ? `${message}\n\n[DEVAM TALİMATI: Önceki assistant mesajı yarıda kaldı. Yalnızca tamamlanmayan kısmı, önceki çıktının son satırından itibaren sürdür. Daha önce tamamlanmış kodu, dosyaları veya açıklamaları yeniden yazma. Ürettiğin her dosyayı eksiksiz kapat ve yanıtı tamamla.${completedFileNote}]`
    : message;
  try {
    const result = await apiChat(
      requestMessage,
      AppState.email,
      AppState.token,
      mode === "prompt" ? buildPromptContext(AppState.history, message) : buildChatContext(AppState.history),
      (chunk) => {
        assistantReply += chunk;
        persistStreamingDraft();
        if (!hasReceivedChunk) {
          hasReceivedChunk = true;
          if (mode === "crazy") uiSetTypingStage("writing");
          else uiShowTyping(false);
          assistantBubble = uiCreateAssistantStreamMessage();
        }
        uiAppendAssistantStream(assistantBubble, chunk);
      },
      attachment,
      mode,
      (stage) => {
        if (stage === "researching_tavily") providerUsage.research = "tavily";
        else if (stage === "research_unavailable") providerUsage.research = "unavailable";
        else if (stage === "briefing_gemini") providerUsage.brief = "gemini";
        else if (stage === "briefing_groq") providerUsage.brief = "groq";
        else if (stage === "answering_gemini") providerUsage.production.push("gemini");
        else if (stage === "answering_groq") providerUsage.production.push("groq");
        uiSetTypingStage(stage);
      },
      (usage) => {
        if (mode === "prompt" && usage?.phase === "prompt_brief") {
          AppState.promptReady = usage.ready === true;
          AppState.promptBrief = usage.brief || null;
          document.getElementById("prompt-workshop-status").textContent = AppState.promptReady ? `Hazır: ${usage.goal}` : "Soruları sohbetten yanıtla; kredi harcanmaz.";
        }
        if (usage?.phase === "research" && usage.provider === "tavily") providerUsage.research = "tavily";
        if (usage?.phase === "production" && ["gemini", "groq"].includes(usage.provider)) {
          providerUsage.production.push(usage.provider);
        }
      },
      promptAction
    );

    const openCodeBlock = assistantReply.split(/\r?\n/).filter(line => /^\s*```/.test(line)).length % 2 === 1;
    if (result.ok && openCodeBlock) {
      result.ok = false;
      result.message = "Kod bloğu yarım kaldı. Kaldığın yerden devam et düğmesini kullanabilirsin.";
    }
    if (!result.ok) {
      if (result.unauthorized) {
        stopBackendKeepAlive();
        clearSession();
        clearSelectedSourceFile();
        uiShowLogin();
        loginErrorEl.textContent = result.message || "Oturumun sona erdi. Lütfen tekrar giriş yap.";
        return;
      }
      if (hasReceivedChunk) {
        rememberIncompleteCodeFiles(assistantReply, continueIntent);
        AppState.history.push(
          { role: "user", content: historyUserMessage, mode, ...(mode === "prompt" ? {promptSession: AppState.promptSessionId, promptIncludesPrelude: AppState.promptContextStart === 0} : {}) },
          { role: "assistant", content: assistantReply, usage: providerUsage, mode, ...(mode === "prompt" ? {promptSession: AppState.promptSessionId} : {}) }
        );
        AppState.history = retainChatHistory(AppState.history);
        AppState.incompleteResponse = true;
        AppState.incompleteMode = mode;
        saveChatHistory(AppState.email);
      }
      uiAddAssistantMessage(result.message || "Mesaj gönderilemedi. Lütfen tekrar deneyin.");
      if ((hasReceivedChunk || AppState.incompleteResponse) && !document.querySelector("[data-continue-partial]")) {
        uiAddContinuationAction();
      }
    } else if (!hasReceivedChunk) {
      uiAddAssistantMessage("Asistan boş bir yanıt verdi. Lütfen tekrar deneyin.");
    } else {
      clearSelectedSourceFile();
      AppState.history.push(
        { role: "user", content: historyUserMessage, mode, ...(mode === "prompt" ? {promptSession: AppState.promptSessionId, promptIncludesPrelude: AppState.promptContextStart === 0} : {}) },
        { role: "assistant", content: assistantReply, usage: providerUsage, mode, ...(mode === "prompt" ? {promptSession: AppState.promptSessionId} : {}) }
      );
      AppState.history = retainChatHistory(AppState.history);
      AppState.incompleteResponse = false;
      AppState.incompleteMode = null;
      AppState.incompleteFiles = [];
      saveChatHistory(AppState.email);
      document.querySelectorAll("#chat-window .continue-response-row").forEach((row) => row.remove());
    }
  } catch (err) {
    console.error(err);
    if (hasReceivedChunk) {
      rememberIncompleteCodeFiles(assistantReply, continueIntent);
      AppState.history.push(
        { role: "user", content: historyUserMessage, mode, ...(mode === "prompt" ? {promptSession: AppState.promptSessionId, promptIncludesPrelude: AppState.promptContextStart === 0} : {}) },
        { role: "assistant", content: assistantReply, usage: providerUsage, mode, ...(mode === "prompt" ? {promptSession: AppState.promptSessionId} : {}) }
      );
      AppState.history = retainChatHistory(AppState.history);
      AppState.incompleteResponse = true;
      AppState.incompleteMode = mode;
      saveChatHistory(AppState.email);
    }
    uiAddAssistantMessage(
      err.message?.startsWith("Yanıt bekleme süresi")
        ? err.message
        : "Asistana bağlanırken bir sorun oldu. Lütfen tekrar deneyin."
    );
    if ((hasReceivedChunk || AppState.incompleteResponse) && !document.querySelector("[data-continue-partial]")) {
      uiAddContinuationAction();
    }
  } finally {
    if (draftPersistTimer !== null) window.clearTimeout(draftPersistTimer);
    if (assistantBubble) uiFinishAssistantStream(assistantBubble, providerUsage);
    uiShowTyping(false);
    sendBtnEl.disabled = false;
    if (generateButton) generateButton.disabled = !AppState.promptReady;
    document.getElementById("prompt-new-task-btn").disabled = false;
    setSendButtonBusy(false);
    newChatBtnEl.disabled = false;
    document.getElementById("mobile-new-chat-btn").disabled = false;
    attachFileBtnEl.disabled = false;
    removeFileBtnEl.disabled = false;
    if (["crazy", "prompt"].includes(mode)) void refreshAiCreditBalance();
  }
}

document.getElementById("prompt-generate-btn")?.addEventListener("click", () => sendMessageFromUI("generate"));
document.getElementById("prompt-new-task-btn")?.addEventListener("click", () => {
  if (sendBtnEl.disabled) return;
  AppState.promptContextStart = AppState.history.length;
  AppState.promptSessionId = crypto.randomUUID();
  AppState.promptBrief = null;
  AppState.promptReady = false;
  document.getElementById("prompt-generate-btn").disabled = true;
  document.getElementById("prompt-workshop-status").textContent = "Yeni görev açıldı";
  uiAddAssistantMessage("Aklındaki işi nasıl anlatıyorsan öyle yaz. Bir fikrin, mevcut bir planın ya da düzeltmek istediğin bir prompt varsa oradan başlayabiliriz.");
  chatInputEl.focus();
});
