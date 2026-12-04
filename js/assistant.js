// ================= 智能助手：会话历史、流式对话、工具上下文 =================
import { state, tagsOf } from "./store.js";
import { localFetch } from "./api.js";

const $ = id => document.getElementById(id);
const els = {};
let ready = false;
let loading = false;
let config = null;
let conversations = [];
let currentId = null;
let messages = [];
let busy = false;
let controller = null;
let nearBottom = true;

export function initAssistant() {
  els.fab = $("asstFab");
  els.drawer = $("asstDrawer");
  els.close = $("asstCloseBtn");
  els.historyToggle = $("asstHistoryToggle");
  els.history = $("asstHistory");
  els.historyList = $("asstHistoryList");
  els.clearAll = $("asstClearAll");
  els.newChat = $("asstNewChat");
  els.messages = $("asstMessages");
  els.error = $("asstError");
  els.form = $("asstForm");
  els.input = $("asstInput");
  els.send = $("asstSend");
  els.settingsBtn = $("asstSettingsBtn");
  els.settingsModal = $("asstSettingsModal");
  els.baseUrl = $("asstBaseUrl");
  els.model = $("asstModel");
  els.apiKey = $("asstApiKey");
  els.keyHint = $("asstKeyHint");
  els.saveSettings = $("asstSaveSettings");
  els.clearKey = $("asstClearKeyBtn");
  if (!els.fab || !els.drawer) return;

  els.fab.addEventListener("click", openDrawer);
  els.close.addEventListener("click", closeDrawer);
  els.historyToggle.addEventListener("click", () => els.history.classList.toggle("open"));
  els.newChat.addEventListener("click", newConversation);
  els.clearAll.addEventListener("click", clearAll);
  els.settingsBtn.addEventListener("click", openSettings);
  els.saveSettings.addEventListener("click", saveSettings);
  els.clearKey.addEventListener("click", clearKey);
  els.form.addEventListener("submit", event => {
    event.preventDefault();
    if (busy) stopStreaming();
    else send();
  });
  els.input.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (!busy) send();
    }
  });
  els.input.addEventListener("input", updateSendState);
  els.messages.addEventListener("scroll", () => {
    nearBottom = els.messages.scrollHeight - els.messages.scrollTop - els.messages.clientHeight < 60;
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    if (els.settingsModal && els.settingsModal.classList.contains("show")) {
      els.settingsModal.classList.remove("show");
    } else if (els.drawer.classList.contains("open")) {
      closeDrawer();
    }
  });
  updateSendState();
  renderWelcome();
}

function updateSendState() {
  if (!els.send) return;
  els.send.disabled = busy ? false : !els.input.value.trim();
}

async function openDrawer() {
  els.drawer.classList.add("open");
  els.drawer.setAttribute("aria-hidden", "false");
  els.fab.classList.add("hidden");
  if (!ready && !loading) {
    loading = true;
    try {
      await loadConfig();
      await loadConversations();
      if (conversations.length) await selectConversation(conversations[0].id, true);
      else renderWelcome();
      ready = true;
    } catch (err) {
      showError(err.message || "助手初始化失败");
    } finally {
      loading = false;
    }
  }
  setTimeout(() => { if (els.input) els.input.focus(); }, 260);
}

function closeDrawer() {
  els.drawer.classList.remove("open");
  els.drawer.setAttribute("aria-hidden", "true");
  els.fab.classList.remove("hidden");
  els.history.classList.remove("open");
}

async function loadConfig() {
  const resp = await localFetch("/assistant/config");
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json || !json.ok) throw new Error((json && json.error) || "读取助手设置失败");
  config = json;
  return config;
}

async function loadConversations() {
  const resp = await localFetch("/assistant/conversations");
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json || !json.ok) throw new Error((json && json.error) || "读取历史会话失败");
  conversations = Array.isArray(json.conversations) ? json.conversations : [];
  renderHistory();
}

async function createConversation() {
  const resp = await localFetch("/assistant/conversations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}"
  });
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json || !json.ok || !json.conversation) {
    throw new Error((json && json.error) || "创建新对话失败");
  }
  return json.conversation;
}

async function selectConversation(id, silent) {
  if (!id) return;
  try {
    const resp = await localFetch("/assistant/conversations/" + encodeURIComponent(id));
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json || !json.ok || !json.conversation) {
      throw new Error((json && json.error) || "读取会话失败");
    }
    currentId = id;
    messages = Array.isArray(json.conversation.messages) ? json.conversation.messages.slice() : [];
    renderHistory();
    renderMessages(true);
    clearError();
    if (window.innerWidth <= 900) els.history.classList.remove("open");
  } catch (err) {
    if (!silent) showError(err.message || "读取会话失败");
  }
}

async function newConversation() {
  if (busy) return;
  currentId = null;
  messages = [];
  clearError();
  renderHistory();
  renderWelcome();
  els.history.classList.remove("open");
  els.input.focus();
}

async function clearAll() {
  if (busy) return;
  if (!conversations.length) return;
  if (!confirm("确定清空全部历史对话？此操作不可恢复。")) return;
  try {
    const resp = await localFetch("/assistant/conversations", { method: "DELETE" });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json || !json.ok) throw new Error((json && json.error) || "清空失败");
    conversations = [];
    currentId = null;
    messages = [];
    renderHistory();
    renderWelcome();
    clearError();
  } catch (err) {
    showError(err.message || "清空失败");
  }
}

async function deleteConversation(id) {
  if (busy) return;
  if (!confirm("删除这条对话？")) return;
  try {
    const resp = await localFetch("/assistant/conversations/" + encodeURIComponent(id), { method: "DELETE" });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json || !json.ok) throw new Error((json && json.error) || "删除失败");
    conversations = conversations.filter(item => item.id !== id);
    if (currentId === id) {
      currentId = null;
      messages = [];
      renderWelcome();
    }
    renderHistory();
  } catch (err) {
    showError(err.message || "删除失败");
  }
}

function renderHistory() {
  if (!els.historyList) return;
  els.historyList.innerHTML = "";
  if (!conversations.length) {
    const empty = document.createElement("div");
    empty.className = "asst-history-empty";
    empty.textContent = "暂无历史对话";
    els.historyList.appendChild(empty);
    return;
  }
  conversations.forEach(item => {
    const row = document.createElement("div");
    row.className = "asst-hitem" + (item.id === currentId ? " active" : "");
    row.setAttribute("role", "button");
    row.tabIndex = 0;

    const title = document.createElement("div");
    title.className = "asst-hitem-title";
    title.textContent = item.title || "新对话";
    row.appendChild(title);

    const meta = document.createElement("div");
    meta.className = "asst-hitem-meta";
    const count = document.createElement("span");
    count.textContent = (item.count || 0) + " 条";
    const time = document.createElement("span");
    time.textContent = relativeTime(item.updated_at);
    meta.appendChild(count);
    meta.appendChild(time);
    row.appendChild(meta);

    const del = document.createElement("button");
    del.type = "button";
    del.className = "asst-hitem-del";
    del.title = "删除这条对话";
    del.textContent = "✕";
    del.addEventListener("click", event => {
      event.stopPropagation();
      deleteConversation(item.id);
    });
    row.appendChild(del);

    row.addEventListener("click", () => selectConversation(item.id));
    row.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        selectConversation(item.id);
      }
    });
    els.historyList.appendChild(row);
  });
}

function renderWelcome() {
  if (!els.messages) return;
  els.messages.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "asst-welcome";

  const mark = document.createElement("div");
  mark.className = "asst-welcome-mark";
  mark.textContent = "R";
  wrap.appendChild(mark);

  const title = document.createElement("h4");
  title.textContent = "需要我帮你选工具吗？";
  wrap.appendChild(title);

  const desc = document.createElement("p");
  desc.innerHTML = config && config.has_key
    ? "我可以根据你的需求推荐工具、解释参数、帮你写提示词。<br>直接输入问题，或点下面的示例开始。"
    : "我可以根据你的需求推荐工具、解释参数、帮你写提示词。<br>先点右上角 ⚙ 填写大模型 API Key 即可开始。";
  wrap.appendChild(desc);

  const suggestions = document.createElement("div");
  suggestions.className = "asst-suggestions";
  [
    "我想做一张写实人像，用哪个工具？",
    "帮我把这段中文提示词改得更适合出图",
    "这个工具的参数该怎么填？",
    "生成失败了，可能是什么原因？"
  ].forEach(text => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.addEventListener("click", () => {
      els.input.value = text;
      els.input.focus();
    });
    suggestions.appendChild(button);
  });
  wrap.appendChild(suggestions);
  els.messages.appendChild(wrap);
}

function renderMessages(forceScroll) {
  if (!els.messages) return;
  if (!messages.length) {
    renderWelcome();
    return;
  }
  els.messages.innerHTML = "";
  messages.forEach(message => {
    els.messages.appendChild(messageElement(message));
  });
  if (forceScroll || nearBottom) scrollToBottom();
}

function messageElement(message) {
  const article = document.createElement("article");
  article.className = "asst-msg " + (message.role === "user" ? "user" : "assistant");
  if (message.id) article.dataset.mid = message.id;

  const role = document.createElement("div");
  role.className = "asst-role";
  role.textContent = message.role === "user" ? "你" : "工具箱助手";
  article.appendChild(role);

  const bubble = document.createElement("div");
  bubble.className = "asst-bubble";
  if (message.role === "assistant") {
    if (message.content) {
      bubble.innerHTML = renderMarkdown(message.content);
      if (message.streaming) bubble.innerHTML += '<span class="asst-cursor">▍</span>';
    } else if (message.streaming) {
      bubble.classList.add("thinking");
      bubble.textContent = "正在思考…";
    }
  } else {
    bubble.textContent = message.content || "";
  }
  article.appendChild(bubble);
  return article;
}

function updateStreamingBubble(message) {
  const article = els.messages && els.messages.querySelector('[data-mid="' + cssEscape(message.id) + '"]');
  if (!article) return;
  const bubble = article.querySelector(".asst-bubble");
  if (!bubble) return;
  bubble.classList.toggle("thinking", !message.content);
  bubble.innerHTML = message.content
    ? renderMarkdown(message.content) + '<span class="asst-cursor">▍</span>'
    : "正在思考…";
  if (nearBottom) scrollToBottom();
}

async function send() {
  const text = (els.input.value || "").trim();
  if (!text || busy) return;
  if (!config || !config.has_key) {
    showError("请先在助手设置中填写大模型 API Key");
    openSettings();
    return;
  }
  if (!currentId) {
    try {
      const conversation = await createConversation();
      currentId = conversation.id;
      conversations.unshift(conversation);
      renderHistory();
    } catch (err) {
      showError(err.message || "创建对话失败");
      return;
    }
  }
  clearError();
  els.input.value = "";
  messages.push({ id: "u-" + Date.now(), role: "user", content: text });
  const assistant = { id: "a-" + Date.now(), role: "assistant", content: "", streaming: true };
  messages.push(assistant);
  nearBottom = true;
  renderMessages(true);
  setBusy(true);

  controller = new AbortController();
  let reader = null;
  try {
    const resp = await localFetch("/assistant/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        conversation_id: currentId,
        message: text,
        context: buildContext()
      }),
      signal: controller.signal
    });
    if (!resp.ok) {
      let detail = "请求失败（HTTP " + resp.status + "）";
      try {
        const json = await resp.json();
        if (json && json.error) detail = json.error;
      } catch (e) { /* 非 JSON 错误响应 */ }
      throw new Error(detail);
    }
    if (!resp.body) throw new Error("浏览器不支持流式读取");
    reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finished = false;
    while (!finished) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      let index;
      while ((index = buffer.indexOf("\n\n")) >= 0) {
        const raw = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        const event = parseSse(raw);
        if (!event) continue;
        if (event.type === "meta" && event.conversation_id) {
          currentId = event.conversation_id;
        } else if (event.type === "delta") {
          assistant.content += event.text || "";
          updateStreamingBubble(assistant);
        } else if (event.type === "error") {
          throw new Error(event.error || "助手请求失败");
        } else if (event.type === "done") {
          finished = true;
        }
      }
    }
    assistant.streaming = false;
    if (!assistant.content.trim()) {
      removeMessage(assistant.id);
      throw new Error("模型没有返回内容，请重试或更换模型");
    }
    renderMessages(true);
    await refreshConversations();
  } catch (err) {
    assistant.streaming = false;
    if (!assistant.content.trim()) removeMessage(assistant.id);
    if (err && err.name === "AbortError") {
      showError("已停止生成");
    } else {
      showError(err && err.message ? err.message : "助手请求失败");
    }
    await refreshConversations().catch(() => {});
  } finally {
    if (reader) {
      try { reader.cancel(); } catch (e) { /* 已结束 */ }
    }
    controller = null;
    setBusy(false);
  }
}

function stopStreaming() {
  if (controller) {
    try { controller.abort(); } catch (e) { /* 忽略 */ }
  }
}

function removeMessage(id) {
  messages = messages.filter(message => message.id !== id);
  const article = els.messages && els.messages.querySelector('[data-mid="' + cssEscape(id) + '"]');
  if (article) article.remove();
}

async function refreshConversations() {
  const resp = await localFetch("/assistant/conversations");
  const json = await resp.json().catch(() => null);
  if (resp.ok && json && json.ok) {
    conversations = Array.isArray(json.conversations) ? json.conversations : [];
    renderHistory();
  }
}

function setBusy(value) {
  busy = value;
  els.input.disabled = value;
  els.send.classList.toggle("busy", value);
  els.send.title = value ? "停止生成" : "发送（Enter）";
  updateSendState();
}

function buildContext() {
  const slim = tool => ({
    name: String(tool.name || "").slice(0, 80),
    desc: String(tool.desc || "").slice(0, 160),
    tags: tagsOf(tool).slice(0, 6)
  });
  const active = state.tools.find(tool => tool.id === state.activeId && !tool.deleted);
  if (!active) {
    return { activeTool: null, tools: state.tools.filter(tool => !tool.deleted).slice(0, 100).map(slim) };
  }
  const fields = Array.isArray(active.fields) ? active.fields.slice(0, 20).map(field => ({
    label: field.label || field.name || "",
    type: field.type || "",
    options: String(field.options || "").slice(0, 120)
  })) : [];
  const others = state.tools
    .filter(tool => !tool.deleted && tool.id !== active.id)
    .slice(0, 99)
    .map(slim);
  return {
    activeTool: Object.assign(slim(active), { fields }),
    tools: [slim(active)].concat(others)
  };
}

async function openSettings() {
  try {
    await loadConfig();
  } catch (err) {
    showError(err.message || "读取设置失败");
    return;
  }
  els.baseUrl.value = config.base_url || "";
  els.model.value = config.model || "";
  els.apiKey.value = "";
  els.keyHint.textContent = config.has_key
    ? "已保存 API Key。留空表示不修改；如需更换，直接粘贴新 Key。"
    : "尚未保存 API Key。填写后才能开始对话。";
  els.settingsModal.classList.add("show");
}

async function saveSettings() {
  const payload = {
    base_url: (els.baseUrl.value || "").trim(),
    model: (els.model.value || "").trim(),
    api_key: (els.apiKey.value || "").trim()
  };
  if (!payload.base_url || !payload.model) {
    showError("接口地址和模型名称不能为空");
    return;
  }
  try {
    const resp = await localFetch("/assistant/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json || !json.ok) throw new Error((json && json.error) || "保存失败");
    config = json;
    els.settingsModal.classList.remove("show");
    showError("设置已保存", true);
  } catch (err) {
    showError(err.message || "保存失败");
  }
}

async function clearKey() {
  try {
    const resp = await localFetch("/assistant/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clear_key: true })
    });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json || !json.ok) throw new Error((json && json.error) || "清除失败");
    config = json;
    els.apiKey.value = "";
    els.keyHint.textContent = "已清除 API Key。填写后才能开始对话。";
  } catch (err) {
    showError(err.message || "清除失败");
  }
}

function showError(message, ok) {
  els.error.textContent = message || "";
  els.error.classList.toggle("ok", !!ok);
  els.error.style.display = message ? "block" : "none";
  if (ok) {
    setTimeout(() => {
      if (els.error.classList.contains("ok")) clearError();
    }, 2200);
  }
}

function clearError() {
  els.error.textContent = "";
  els.error.classList.remove("ok");
  els.error.style.display = "none";
}

function scrollToBottom() {
  els.messages.scrollTop = els.messages.scrollHeight;
}

function parseSse(raw) {
  const lines = String(raw || "").split("\n");
  const data = [];
  for (const line of lines) {
    if (line.startsWith("data:")) data.push(line.slice(5).trim());
  }
  if (!data.length) return null;
  try {
    return JSON.parse(data.join("\n"));
  } catch (e) {
    return null;
  }
}

function relativeTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const diff = Date.now() - date.getTime();
  if (diff < 60000) return "刚刚";
  if (diff < 3600000) return Math.floor(diff / 60000) + " 分钟前";
  if (diff < 86400000) return Math.floor(diff / 3600000) + " 小时前";
  if (diff < 86400000 * 7) return Math.floor(diff / 86400000) + " 天前";
  return date.toLocaleDateString();
}

function cssEscape(value) {
  if (window.CSS && CSS.escape) return CSS.escape(String(value));
  return String(value).replace(/["\\]/g, "\\$&");
}

function escapeHtml(value) {
  return String(value === undefined || value === null ? "" : value).replace(/[&<>"']/g, ch => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[ch]));
}

function renderMarkdown(text) {
  const blocks = [];
  let source = escapeHtml(text).replace(/```[^\n`]*\n?([\s\S]*?)```/g, (match, code) => {
    blocks.push(code.replace(/^\n+|\n+$/g, ""));
    return "\n@@ASSTBLOCK" + (blocks.length - 1) + "@@\n";
  });
  source = source
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');

  const output = [];
  let list = null;
  source.split("\n").forEach(rawLine => {
    const line = rawLine.replace(/\s+$/, "");
    const block = line.trim().match(/^@@ASSTBLOCK(\d+)@@$/);
    if (block) {
      if (list) { output.push("</" + list + ">"); list = null; }
      output.push("<pre><code>" + blocks[Number(block[1])] + "</code></pre>");
      return;
    }
    const item = line.match(/^\s*[-*]\s+(.+)$/) || line.match(/^\s*\d+\.\s+(.+)$/);
    if (item) {
      if (list !== "ul") {
        if (list) output.push("</" + list + ">");
        output.push("<ul>");
        list = "ul";
      }
      output.push("<li>" + item[1] + "</li>");
      return;
    }
    if (list) { output.push("</" + list + ">"); list = null; }
    const heading = line.match(/^#{2,4}\s+(.+)$/);
    if (heading) {
      output.push("<h4>" + heading[1] + "</h4>");
      return;
    }
    if (!line) {
      output.push('<div class="asst-line">&nbsp;</div>');
      return;
    }
    output.push('<div class="asst-line">' + line + "</div>");
  });
  if (list) output.push("</" + list + ">");
  return output.join("");
}
