// Basit global state yöneticisi

const AppState = {
  token: null,
  email: null,
  sessionReady: false,
  promptContextStart: null,
  promptReady: false,
  promptSessionId: null,
  promptBrief: null,
  history: [],
  incompleteResponse: false,
  incompleteMode: null,
  incompleteFiles: [],
};

const CHAT_HISTORY_STORAGE_VERSION = 1;
const CHAT_HISTORY_MAX_MESSAGES = 80;
const CHAT_HISTORY_MAX_CHARS = 100000;
const CHAT_USAGE_PROVIDERS = new Set(["tavily", "gemini", "groq"]);

function conversationScope(item) {
  const mode = ["normal", "crazy", "prompt"].includes(item.mode) ? item.mode : undefined;
  const promptSession = typeof item.promptSession === "string" && /^[a-zA-Z0-9-]{1,64}$/.test(item.promptSession) ? item.promptSession : undefined;
  return { ...(mode ? {mode} : {}), ...(mode === "prompt" && promptSession ? {promptSession, ...(item.promptIncludesPrelude === true ? {promptIncludesPrelude: true} : {})} : {}) };
}

function normalizeChatUsage(value) {
  if (!value || typeof value !== "object") return null;
  const provider = (item) => CHAT_USAGE_PROVIDERS.has(item) ? item : null;
  const production = Array.isArray(value.production)
    ? [...new Set(value.production.map(provider).filter(Boolean))].slice(0, 4)
    : [];
  const usage = {
    mode: ["crazy", "prompt"].includes(value.mode) ? value.mode : "normal",
    research: ["tavily", "unavailable", "not_used"].includes(value.research) ? value.research : "not_used",
    brief: provider(value.brief),
    production,
  };
  return usage.brief || usage.production.length || usage.research !== "not_used" ? usage : null;
}

function normalizeCompletedFiles(value) {
  if (!Array.isArray(value)) return [];
  const allowedExtension = /\.(?:html?|css|mjs|cjs|js|jsx|ts|tsx|json|py|java|cs|cpp|c|h|hpp|go|rs|php|rb|vue|svelte|md|ya?ml|toml|sql|sh|txt)$/i;
  const names = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const name = item.trim().replace(/\\/g, "/").replace(/^\.\//, "");
    const segments = name.split("/");
    if (!name || name.length > 180 || segments.some((part) => !part || part === "." || part === "..") || /[\x00-\x1f<>:"|?*]/.test(name) || !allowedExtension.test(name)) continue;
    if (!names.some((saved) => saved.toLowerCase() === name.toLowerCase())) names.push(name);
    if (names.length >= 30) break;
  }
  return names;
}

function retainChatHistory(history) {
  if (!Array.isArray(history) || history.length <= CHAT_HISTORY_MAX_MESSAGES) return history || [];
  const recent = history.slice(-(CHAT_HISTORY_MAX_MESSAGES - 1));
  const firstUser = history.find((item) => item?.role === "user");
  return firstUser && !recent.includes(firstUser) ? [firstUser, ...recent] : recent;
}

function chatHistoryStorageKey(email) {
  let hash = 2166136261;
  for (const char of String(email || "").trim().toLowerCase()) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return `haking_chat_history_v${CHAT_HISTORY_STORAGE_VERSION}_${(hash >>> 0).toString(16)}`;
}

function loadChatHistory(email) {
  try {
    const saved = JSON.parse(localStorage.getItem(chatHistoryStorageKey(email)) || "null");
    if (saved?.version !== CHAT_HISTORY_STORAGE_VERSION || !Array.isArray(saved.history)) {
      return { history: [], incompleteResponse: false, incompleteMode: null, incompleteFiles: [] };
    }
    const history = saved.history
      .filter((item) => item && ["user", "assistant"].includes(item.role) && typeof item.content === "string")
      .map((item) => item.role === "assistant"
        ? { role: item.role, content: item.content, ...conversationScope(item), ...(normalizeChatUsage(item.usage) ? { usage: normalizeChatUsage(item.usage) } : {}) }
        : { role: item.role, content: item.content, ...conversationScope(item) })
      .slice(-CHAT_HISTORY_MAX_MESSAGES);
    return {
      history,
      promptBrief: saved.promptBrief && typeof saved.promptBrief === "object" ? saved.promptBrief : null,
      promptSessionId: typeof saved.promptSessionId === "string" ? saved.promptSessionId : null,
      promptReady: saved.promptReady === true,
      incompleteResponse: saved.incompleteResponse === true,
      incompleteMode: ["normal", "crazy", "prompt"].includes(saved.incompleteMode) ? saved.incompleteMode : null,
      incompleteFiles: normalizeCompletedFiles(saved.incompleteFiles),
    };
  } catch {
    return { history: [], incompleteResponse: false, incompleteMode: null, incompleteFiles: [] };
  }
}

function saveChatHistory(
  email,
  history = AppState.history,
  incompleteResponse = AppState.incompleteResponse,
  incompleteMode = AppState.incompleteMode,
  incompleteFiles = AppState.incompleteFiles
) {
  if (!email) return false;
  const bounded = [];
  let totalChars = 0;
  for (const item of [...retainChatHistory(history)].reverse()) {
    if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string") continue;
    const remaining = CHAT_HISTORY_MAX_CHARS - totalChars;
    if (remaining <= 0) break;
    const content = item.content.length > remaining ? item.content.slice(-remaining) : item.content;
    bounded.unshift({
      role: item.role,
      content,
      ...conversationScope(item),
      ...(item.role === "assistant" && normalizeChatUsage(item.usage) ? { usage: normalizeChatUsage(item.usage) } : {}),
    });
    totalChars += content.length;
  }
  try {
    localStorage.setItem(chatHistoryStorageKey(email), JSON.stringify({
      version: CHAT_HISTORY_STORAGE_VERSION,
      history: bounded,
      incompleteResponse: incompleteResponse === true,
      incompleteMode: ["normal", "crazy", "prompt"].includes(incompleteMode) ? incompleteMode : null,
      incompleteFiles: normalizeCompletedFiles(incompleteFiles),
      promptBrief: AppState.promptBrief,
      promptSessionId: AppState.promptSessionId,
      promptReady: AppState.promptReady,
      updatedAt: Date.now(),
    }));
    return true;
  } catch {
    return false;
  }
}

function clearChatHistory(email) {
  if (!email) return;
  try {
    localStorage.removeItem(chatHistoryStorageKey(email));
  } catch {
    // The visible conversation can still be cleared if browser storage is unavailable.
  }
}

function handleProjectCard(email, message) {
  const match = /^\/proje (kaydet|çağır|sil)(?:\s+([\s\S]+))?$/i.exec(message);
  if (!email || !match) return null;
  const [, rawAction, rawValue = ""] = match;
  const action = rawAction.toLocaleLowerCase("tr");
  const value = rawValue.trim();
  const key = `haking_project_card_v1_${email.trim().toLowerCase()}`;
  try {
    if (action === "kaydet") {
      if (!value || value.length > 2000) {
        return { notice: "Proje kararlarını /proje kaydet komutundan sonra en fazla 2000 karakterle yaz." };
      }
      localStorage.setItem(key, value);
      return { notice: "Proje kartı bu tarayıcıya kaydedildi. /proje çağır ile mesaj alanına getirebilirsin." };
    }
    if (value) return { notice: "Komutu ek metin olmadan kullan." };
    if (action === "sil") {
      localStorage.removeItem(key);
      return { notice: "Proje kartı bu tarayıcıdan silindi." };
    }
    const card = localStorage.getItem(key);
    return card
      ? { draft: `Onayladığım proje kararları:\n${card}\n\nYeni isteğim: `, notice: "Proje kartı taslağa eklendi. Yeni isteğini ekleyip gönderebilirsin." }
      : { notice: "Bu tarayıcıda kayıtlı proje kartı yok." };
  } catch {
    return { notice: "Tarayıcı depolamasına erişilemedi.", keepInput: true };
  }
}

function loadSession() {
  try {
    AppState.token = localStorage.getItem("haking_token");
    // Remove the legacy persisted email; the API returns it after session validation.
    localStorage.removeItem("haking_email");
  } catch {
    AppState.token = null;
  }
  AppState.email = null;
}

function saveSession(token, email) {
  AppState.token = token;
  AppState.email = email;
  try {
    localStorage.setItem("haking_token", token);
  } catch {
    // Keep the session in memory for this tab when browser storage is blocked.
  }
}

function clearSession() {
  AppState.promptContextStart = null;
  AppState.promptSessionId = null;
  AppState.promptBrief = null;
  AppState.promptReady = false;
  AppState.token = null;
  AppState.email = null;
  AppState.sessionReady = false;
  try {
    localStorage.removeItem("haking_token");
    localStorage.removeItem("haking_email");
  } catch {
    // The in-memory session is cleared even if browser storage is unavailable.
  }
}

loadSession();
