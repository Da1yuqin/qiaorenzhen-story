(() => {
  "use strict";

  const names = { huahua: "花花", goudan: "狗蛋", dahuang: "大黄" };
  const fields = [
    ["currentName", "此刻使用的名字"], ["location", "现在在哪里"],
    ["activity", "正在做什么"], ["intention", "此刻想要什么"],
    ["knows", "视野内已知"], ["misunderstanding", "误会与未知"],
  ];
  const apiSetting = window.QIAORENZHEN_AUTHOR_API_BASE === undefined
    ? window.QIAORENZHEN_STORY_API_BASE || window.QIAORENZHEN_API_BASE || ""
    : window.QIAORENZHEN_AUTHOR_API_BASE;
  const apiBase = validApiBase(apiSetting);
  const publicApiBase = validApiBase(window.QIAORENZHEN_STORY_API_BASE || window.QIAORENZHEN_API_BASE || "");
  const modeButtons = [...document.querySelectorAll("[data-story-mode]")];
  const authorExit = document.querySelector("#author-exit");
  const loginPanel = document.querySelector("#author-login");
  const loginForm = document.querySelector("#author-login-form");
  const loginNote = document.querySelector("#author-login-note");
  const lorePanel = document.querySelector("#author-before-story");
  const workshopPanel = document.querySelector("#author-workshop");
  const cards = [...document.querySelectorAll(".intro-card[data-character-id]")];
  const fronts = new Map(cards.map((card) => [card.dataset.characterId, card.querySelector(".intro-card-copy")]));
  const portraits = new Map(cards.map((card) => [card.dataset.characterId, card.querySelector(".intro-portrait")]));
  let mode = "reader";
  let selectedAuthor = "huahua";
  let token = readToken();
  let session = null;
  let workshop = null;
  let lore = null;
  let portraitUrl = null;
  let requestSignature = null;
  let publicationId = null;
  const chapterCache = new Map();
  let activeChapterEditor = null;
  let pendingEditorOpen = false;
  const illustrations = (() => {
    try {
      const entries = JSON.parse(document.querySelector("#chapter-illustrations")?.textContent || "[]");
      if (!Array.isArray(entries)) return new Map();
      return new Map(entries.filter((item) => item && /^[a-z0-9-]+$/.test(item.chapterId)
        && /^assets\/[a-z0-9-]+\.(?:png|jpg|webp)\?v=[0-9a-f]{10}$/.test(item.src)
        && typeof item.after === "string" && typeof item.alt === "string" && typeof item.caption === "string")
        .map((item) => [item.chapterId, item]));
    } catch { return new Map(); }
  })();

  function validApiBase(value) {
    if (typeof value !== "string" || !value.trim()) return "";
    try {
      const url = new URL(value.trim(), location.href);
      if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) return "";
      return url.href.replace(/\/+$/, "");
    } catch { return ""; }
  }

  function readToken() {
    try { return sessionStorage.getItem("qiaorenzhen-author-token") || ""; }
    catch { return ""; }
  }

  function saveToken(value) {
    token = value;
    try {
      if (value) sessionStorage.setItem("qiaorenzhen-author-token", value);
      else sessionStorage.removeItem("qiaorenzhen-author-token");
    } catch { /* A private window may block storage; the current tab still works. */ }
  }

  async function api(path, method = "GET", payload) {
    if (!apiBase) throw new Error("作者口令尚未配置，暂时无法登录或续写。");
    const headers = { Accept: "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (payload !== undefined) headers["Content-Type"] = "application/json";
    let response;
    try {
      response = await fetch(apiBase + path, {
        method, headers, body: payload === undefined ? undefined : JSON.stringify(payload),
        cache: "no-store", mode: "cors",
      });
    } catch { throw new Error("作者服务暂时无法连接，请稍后再试。"); }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && path !== "/api/login") saveToken("");
      throw new Error(typeof data.error === "string" ? data.error : `请求未完成（${response.status}）。`);
    }
    return data;
  }

  function el(tag, className, textValue) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (textValue !== undefined) node.textContent = String(textValue);
    return node;
  }

  function section(label, title, className) {
    const root = el("section", `lore-section ${className}`);
    const small = el("div", "section-label");
    small.append(el("span", "", label), el("i"));
    root.append(small, el("h2", "", title));
    return root;
  }

  function storyDate(value) {
    const match = /^(\d{4})-(\d\d)-(\d\d)/.exec(value || "");
    return match ? `${Number(match[1])}年${Number(match[2])}月${Number(match[3])}日` : value || "";
  }

  function realDate(value) {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.valueOf()) ? "" : new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai", year: "numeric", month: "long", day: "numeric",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).format(date);
  }

  function dayStamp(value) {
    const match = /^(\d{4}-\d\d-\d\d)/.exec(value || "");
    return match ? Date.parse(`${match[1]}T00:00:00Z`) : NaN;
  }

  function fromStamp(value) {
    return new Date(value).toISOString().slice(0, 10) + "T00:00";
  }

  function selectedCharacter(wrapper) {
    return workshop?.characters.find((person) => person.id === wrapper.querySelector("#writing-character")?.value)
      || workshop?.characters[0];
  }

  function setMode(next) {
    mode = next;
    if (authorExit) authorExit.hidden = next !== "author" || !session;
    for (const button of modeButtons) {
      const active = button.dataset.storyMode === next;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    if (next === "reader") {
      loginPanel.hidden = true;
      lorePanel.hidden = true;
      workshopPanel.hidden = true;
      closeChapterEditor();
      document.querySelectorAll(".chapter-edit-button").forEach((button) => button.remove());
      for (const card of cards) {
        showFront(card);
        card.classList.remove("intro-card--author");
        card.querySelector(".intro-card-flip").hidden = true;
      }
      return;
    }
    if (!apiBase) {
      loginPanel.hidden = false;
      loginNote.textContent = "作者口令正在安全配置，续写入口暂未开放；正文可以继续阅读。";
      loginForm.querySelector('button[type="submit"]').disabled = true;
      loginPanel.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (session && workshop && lore) {
      revealAuthor();
    } else if (token) {
      loginPanel.hidden = false;
      loginNote.textContent = "正在取回作者设定……";
      void restoreSession();
    } else {
      loginPanel.hidden = false;
      loginNote.textContent = "";
      loginPanel.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function showFront(card) {
    if (!card.classList.contains("intro-card--flipped")) return;
    const id = card.dataset.characterId;
    card.querySelector(".intro-card-copy")?.replaceWith(fronts.get(id));
    card.classList.remove("intro-card--flipped");
    const portrait = portraits.get(id);
    portrait.classList.remove("intro-portrait--author");
    portrait.style.removeProperty("background-image");
    portrait.setAttribute("aria-label", `${fronts.get(id)?.querySelector("h3")?.textContent || "人物"}的彩色正脸像`);
    const button = card.querySelector(".intro-card-flip");
    button.setAttribute("aria-pressed", "false");
    button.firstChild.textContent = "翻看完整设定";
  }

  function showBack(card) {
    if (!workshop || !lore || card.classList.contains("intro-card--flipped")) return;
    const id = card.dataset.characterId;
    const profile = lore.profiles.find((item) => item.id === id);
    const status = workshop.characters.find((item) => item.id === id);
    const back = el("div", "intro-card-copy intro-card-copy--back");
    back.tabIndex = 0;
    back.setAttribute("aria-label", `${fronts.get(id)?.querySelector("h3")?.textContent || id}的完整人物设定，可滚动阅读`);
    back.append(el("span", "intro-number", `${String(Number(card.dataset.characterIndex) + 1).padStart(2, "0")} · 作者手记`));
    back.append(el("small", "", profile?.identity || status?.currentName || "完整设定"));
    const title = el("div", "intro-name-row");
    title.append(el("h3", "", fronts.get(id)?.querySelector("h3")?.textContent || id));
    const seal = el("span", "intro-name-seal", card.dataset.characterSeal || "");
    seal.setAttribute("aria-hidden", "true");
    title.append(seal);
    back.append(title);
    if (profile?.background) back.append(el("p", "profile-paragraph", profile.background));
    if (profile?.innerConflict) {
      const paragraph = el("p", "profile-paragraph");
      paragraph.append(el("strong", "", "心中所困"), document.createTextNode(profile.innerConflict));
      back.append(paragraph);
    }
    if (status) {
      const facts = el("dl", "profile-facts");
      for (const [key, label] of fields) {
        if (!status[key]) continue;
        const row = el("div");
        row.append(el("dt", "", label), el("dd", "", status[key]));
        facts.append(row);
      }
      back.append(facts);
    }
    card.querySelector(".intro-card-copy")?.replaceWith(back);
    card.classList.add("intro-card--flipped");
    const portrait = portraits.get(id);
    if (portraitUrl) {
      portrait.classList.add("intro-portrait--author");
      portrait.style.backgroundImage = `url("${portraitUrl}")`;
      portrait.setAttribute("aria-label", "作者设定肖像");
    }
    const button = card.querySelector(".intro-card-flip");
    button.setAttribute("aria-pressed", "true");
    button.firstChild.textContent = "翻回初见";
  }

  async function loadProtectedPortrait(info) {
    if (!info || typeof info.url !== "string" || !/^\/api\/portrait\/[a-z-]+$/.test(info.url) || !apiBase || !token) return;
    try {
      const response = await fetch(apiBase + info.url, {
        headers: { Authorization: `Bearer ${token}` }, cache: "no-store", mode: "cors",
      });
      if (!response.ok || !/^image\/(png|jpeg|webp)$/.test(response.headers.get("Content-Type")?.split(";")[0] || "")) return;
      const blob = await response.blob();
      if (portraitUrl) URL.revokeObjectURL(portraitUrl);
      portraitUrl = URL.createObjectURL(blob);
    } catch { /* Text lore remains available when optional artwork cannot load. */ }
  }

  function renderSetting() {
    const root = section("卷内设定", "故事的另一面。", "setting-section");
    const prose = el("div", "setting-prose");
    for (const paragraph of lore.setting || []) prose.append(el("p", "", paragraph));
    root.append(prose);
    return root;
  }

  function renderOutline(outline) {
    const root = section("作者大纲", outline.title, "outline-section");
    const prose = el("div", "setting-prose");
    for (const entry of outline.sections) {
      prose.append(el("h3", "", entry.title));
      for (const paragraph of entry.items) prose.append(el("p", "", paragraph));
    }
    root.append(prose);
    return root;
  }

  function renderSupporting() {
    const seen = new Set(cards.map((card) => card.dataset.characterId));
    const profiles = (lore.profiles || []).filter((item) => !seen.has(item.id));
    if (!profiles.length) return null;
    const root = section("其余人物", "尚未站在卷首，也牵动着故事。", "supporting-section");
    const grid = el("div", "supporting-grid");
    for (const profile of profiles) {
      const item = el("article", "supporting-profile");
      const person = workshop.characters.find((entry) => entry.id === profile.id);
      item.append(el("span", "", person?.name || profile.name || profile.id), el("h3", "", profile.identity), el("p", "", profile.background));
      const conflict = el("p");
      conflict.append(el("strong", "", "心中所困"), document.createTextNode(profile.innerConflict || ""));
      item.append(conflict);
      grid.append(item);
    }
    root.append(grid);
    return root;
  }

  function svgNode(tag, attributes, content) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    if (content !== undefined) node.textContent = content;
    return node;
  }

  function renderRelations() {
    const root = section("人物关系", "此刻，他们如何牵连。", "relation-section");
    const known = new Map(workshop.characters.map((person) => [person.id, person.name]));
    const relations = (lore.relations || []).filter((item) => known.has(item.from) && known.has(item.to));
    const ids = [...new Set(relations.flatMap((item) => [item.from, item.to]))];
    const expanded = ids.length > 14;
    const width = expanded ? 1500 : 1000, height = expanded ? 1120 : 600;
    const positions = new Map(ids.map((id, index) => [id, {
      x: width / 2 + (expanded ? 620 : 385) * Math.cos(2 * Math.PI * index / ids.length - Math.PI / 2),
      y: height / 2 + (expanded ? 450 : 215) * Math.sin(2 * Math.PI * index / ids.length - Math.PI / 2),
    }]));
    const map = el("div", "relation-map");
    if (expanded) map.classList.add("relation-map--expanded");
    const svg = svgNode("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": "人物关系节点与连线图", preserveAspectRatio: "xMidYMid meet" });
    for (const [index, relation] of relations.entries()) {
      const from = positions.get(relation.from), to = positions.get(relation.to);
      if (!from || !to) continue;
      const dx = to.x - from.x, dy = to.y - from.y, length = Math.hypot(dx, dy) || 1;
      const x1 = from.x + dx / length * 49, y1 = from.y + dy / length * 49;
      const x2 = to.x - dx / length * 49, y2 = to.y - dy / length * 49;
      const middleX = (x1 + x2) / 2, middleY = (y1 + y2) / 2;
      svg.append(svgNode("line", { x1, y1, x2, y2, class: "relation-line" }));
      svg.append(svgNode("circle", { cx: middleX, cy: middleY, r: 16, class: "relation-index" }));
      svg.append(svgNode("text", { x: middleX, y: middleY + 4, class: "relation-index-text" }, String(index + 1)));
    }
    for (const [id, pos] of positions) {
      svg.append(svgNode("circle", { cx: pos.x, cy: pos.y, r: 47, class: "relation-node" }));
      svg.append(svgNode("text", { x: pos.x, y: pos.y + 6, class: "relation-node-name" }, known.get(id)));
    }
    map.append(svg);
    const notes = el("ol", "relation-notes");
    for (const [index, relation] of relations.entries()) {
      const item = el("li");
      const body = el("div");
      body.append(el("strong", "", `${known.get(relation.from)} → ${known.get(relation.to)} · ${relation.label}`), el("p", "", relation.note));
      item.append(el("span", "", String(index + 1).padStart(2, "0")), body);
      notes.append(item);
    }
    root.append(map, notes);
    return root;
  }

  function renderEvents() {
    const root = section("事件草图", "写到此处，时间怎样流动。", "event-section");
    root.append(el("p", "sketch-hint", "沿线向右看后续事件 →"));
    const track = el("ol", "event-track");
    for (const [index, event] of (lore.events || []).entries()) {
      const item = el("li");
      item.append(el("span", "event-index", String(index + 1).padStart(2, "0")));
      if (/^\d{4}-\d\d-\d\d/.test(event.at || "")) {
        const phase = event.at.slice(10);
        const time = el("time", "", storyDate(event.at) + (phase.startsWith("T") ? "" : phase));
        time.dateTime = event.at.slice(0, 10);
        item.append(time);
      } else item.append(el("span", "event-time", event.at));
      item.append(el("h3", "", event.label), el("p", "", event.note));
      track.append(item);
    }
    root.append(track);
    return root;
  }

  function renderWorkshop() {
    const wrapper = el("section", "author-section");
    wrapper.innerHTML = `<div class="workshop-shell"><div class="workshop-top"><div><div class="section-label"><span>作者模式</span><i></i></div><h2>故事写到这里。</h2><p>选好视角与故事时间，续写的正文就会接在文末。修改已发布内容，可在正文对应章节点击「修改本章」。</p></div><div class="signed-in"><span class="author-avatar"></span><div><strong></strong><small>正在执笔</small></div><button type="button" id="author-logout">退出作者模式</button></div></div><section class="workshop-card writing-card"><div class="card-eyebrow">✎ 续写正文</div><div class="writing-overview"><div class="writing-progress"><div class="progress-main"><strong id="current-story-time"></strong><span id="selected-story-time"></span></div><p id="story-summary"></p><div class="timeline-slider"><div class="slider-row"><span id="slider-min"></span><strong id="slider-now"></strong><span id="slider-max"></span></div><div class="range-wrap"><input id="writing-slider" type="range" aria-label="故事日期滑动条"><div class="range-marks" aria-hidden="true"></div></div><div class="slider-events" aria-label="故事事件路标"></div></div><div class="countdown" id="next-event-countdown"></div></div><aside class="selected-state" aria-label="当前人物状态"><label class="character-picker">这一段由谁讲述<select id="writing-character"></select></label><div class="card-eyebrow">这一视角中的人物</div><h3 id="selected-character-name"></h3><dl class="character-facts" id="selected-character-facts"></dl></aside></div><form id="chapter-publish-form"><div class="writing-fields"><label>正文标题中的名字<input id="writing-heading" maxlength="40" required></label><label>故事发生日期<input id="writing-date" type="date" required></label></div><div class="heading-preview">生成标题 <strong id="heading-preview"></strong></div><textarea class="chapter-editor" id="writing-body" aria-label="续写正文" placeholder="这天的故事，从这里往下写……" maxlength="100000" required></textarea><div class="editor-footer"><span id="writing-count">0 字 · 发布后接到文末，显示你的头像与更新日期</span><button type="submit" class="main-button">发布到文末 →</button></div><p class="author-publish-note" id="author-publish-note" role="status"></p></form></section></div>`;
    wrapper.querySelector(".signed-in .author-avatar").classList.add(`author-avatar--${session.author}`);
    wrapper.querySelector(".signed-in strong").textContent = session.name;
    wrapper.querySelector("#author-logout").addEventListener("click", logout);
    const selected = wrapper.querySelector("#writing-character");
    for (const person of workshop.characters) {
      const option = el("option", "", person.name);
      option.value = person.id;
      selected.append(option);
    }
    let preferred = "";
    try { preferred = localStorage.getItem("story-character") || ""; } catch { /* ignore */ }
    if (preferred && workshop.characters.some((person) => person.id === preferred)) selected.value = preferred;
    else if (workshop.characters.some((person) => person.id === "jinyun")) selected.value = "jinyun";
    selected.addEventListener("change", () => {
      try { localStorage.setItem("story-character", selected.value); } catch { /* ignore */ }
      updateCharacter(wrapper, true);
    });
    const current = workshop.timeline.currentStoryTime;
    const milestones = [...(workshop.timeline.milestones || [])].sort((a, b) => a.at.localeCompare(b.at));
    const currentStamp = dayStamp(current);
    const firstStamp = dayStamp(milestones[0]?.at);
    const lastStamp = dayStamp(milestones.at(-1)?.at);
    const min = Number.isFinite(firstStamp) ? Math.min(firstStamp, currentStamp) : currentStamp;
    const max = Math.max(Number.isFinite(lastStamp) ? lastStamp : currentStamp, currentStamp) + 30 * 86400000;
    const slider = wrapper.querySelector("#writing-slider");
    slider.min = String(min); slider.max = String(max); slider.step = String(86400000);
    slider.value = String(currentStamp);
    wrapper.querySelector("#slider-min").textContent = storyDate(fromStamp(min));
    wrapper.querySelector("#slider-max").textContent = storyDate(fromStamp(max));
    wrapper.querySelector("#current-story-time").textContent = storyDate(current);
    wrapper.querySelector("#story-summary").textContent = workshop.summary || "";
    const reference = el("p", "workshop-reference");
    let rounds = [];
    try { rounds = JSON.parse(document.querySelector("#story-rounds")?.textContent || "[]"); } catch { /* A date-only site can still load the workshop. */ }
    const round = rounds.find((item) => item.chapterIds.includes(workshop.sourceChapterId));
    if (round) {
      const link = el("a", "", `资料对照：${round.label} · ${round.titleLines.join(" / ")}`);
      link.href = `#${round.id}`;
      reference.append(link);
    } else if (workshop.sourceChapterId) {
      const heading = document.getElementById(workshop.sourceChapterId)?.querySelector(":scope > h3");
      const link = el("a", "", heading ? `资料对照：${heading.textContent}` : "查看资料对应的章节");
      link.href = `#${workshop.sourceChapterId}`;
      reference.append(link);
    }
    if (workshop.contentUpdatedAt) {
      const time = el("time", "", `资料同步于 ${realDate(workshop.contentUpdatedAt)}`);
      time.dateTime = workshop.contentUpdatedAt;
      reference.append(time);
    }
    if (reference.childElementCount) wrapper.querySelector("#story-summary").after(reference);
    const marks = wrapper.querySelector(".range-marks");
    const labels = wrapper.querySelector(".slider-events");
    for (const item of milestones) {
      const stamp = dayStamp(item.at);
      if (!Number.isFinite(stamp)) continue;
      const mark = el("span", `range-mark ${item.kind || "past"}`);
      mark.style.left = `${Math.min(100, Math.max(0, (stamp - min) / (max - min) * 100))}%`;
      mark.title = `${storyDate(item.at)} ${item.label}`;
      marks.append(mark);
    }
    for (const item of milestones.slice(-4)) {
      const label = el("span", "slider-event");
      label.append(el("i", item.kind || "past"), document.createTextNode(item.label));
      label.title = storyDate(item.at);
      labels.append(label);
    }
    slider.addEventListener("input", () => updateTime(wrapper, fromStamp(Number(slider.value))));
    wrapper.querySelector("#writing-date").addEventListener("change", (event) => updateTime(wrapper, `${event.target.value}T00:00`));
    wrapper.querySelector("#writing-heading").addEventListener("input", () => updatePreview(wrapper));
    wrapper.querySelector("#writing-body").addEventListener("input", (event) => {
      wrapper.querySelector("#writing-count").textContent = `${event.target.value.replace(/\s/g, "").length} 字 · 发布后接到文末，显示你的头像与更新日期`;
    });
    wrapper.querySelector("#chapter-publish-form").addEventListener("submit", publish);
    updateCharacter(wrapper, true);
    updateTime(wrapper, current);
    return wrapper;
  }

  function updateCharacter(wrapper, suggestHeading) {
    const person = selectedCharacter(wrapper);
    if (!person) return;
    wrapper.querySelector("#selected-character-name").textContent = person.name;
    const facts = wrapper.querySelector("#selected-character-facts");
    facts.replaceChildren();
    for (const [key, label] of fields) {
      const row = el("div", "state-line");
      row.append(el("dt", "", label), el("dd", "", person[key] || ""));
      facts.append(row);
    }
    if (suggestHeading) wrapper.querySelector("#writing-heading").value = person.currentName?.split("／")[0].replace(/（[^）]*）/g, "").trim() || person.name;
    updatePreview(wrapper);
  }

  function updateTime(wrapper, value) {
    const slider = wrapper.querySelector("#writing-slider");
    const stamp = dayStamp(value);
    if (!Number.isFinite(stamp)) return;
    const clamped = Math.max(Number(slider.min), Math.min(Number(slider.max), stamp));
    slider.value = String(clamped);
    const date = fromStamp(clamped).slice(0, 10);
    wrapper.querySelector("#writing-date").value = date;
    wrapper.querySelector("#selected-story-time").textContent = `本次写作：${storyDate(date)}`;
    wrapper.querySelector("#slider-now").textContent = storyDate(date);
    const next = [...(workshop.timeline.milestones || [])]
      .sort((a, b) => a.at.localeCompare(b.at))
      .find((item) => item.kind === "planned" && dayStamp(item.at) > clamped);
    wrapper.querySelector("#next-event-countdown").textContent = next
      ? `✦ 距「${next.label}」还有约 ${Math.round((dayStamp(next.at) - clamped) / 86400000)} 天`
      : "✦ 暂未设置下一处预定事件。";
    updatePreview(wrapper);
  }

  function updatePreview(wrapper) {
    const date = wrapper.querySelector("#writing-date").value;
    const heading = wrapper.querySelector("#writing-heading").value.trim();
    wrapper.querySelector("#heading-preview").textContent = `${storyDate(date)} ${heading}`.trim();
  }

  function revealAuthor() {
    if (mode !== "author" || !session || !workshop || !lore) return;
    loginPanel.hidden = true;
    if (authorExit) authorExit.hidden = false;
    for (const card of cards) {
      card.classList.add("intro-card--author");
      card.querySelector(".intro-card-flip").hidden = false;
    }
    if (!lorePanel.firstElementChild) {
      const supporting = renderSupporting();
      lorePanel.replaceChildren(renderSetting(), ...(lore.outline ? [renderOutline(lore.outline)] : []),
        ...(supporting ? [supporting] : []), renderRelations(), renderEvents());
    }
    lorePanel.hidden = false;
    if (!workshopPanel.firstElementChild) workshopPanel.replaceChildren(renderWorkshop());
    workshopPanel.hidden = false;
    showChapterEditButtons();
  }

  async function restoreSession() {
    try {
      const [story, data] = await Promise.all([api("/api/story"), api("/api/workshop")]);
      if (!story.session || !data.state || !(data.state.lore || data.lore)) throw new Error("作者会话已过期，请重新登录。");
      if (Array.isArray(story.chapters)) for (const chapter of story.chapters) applyChapter(chapter);
      session = story.session;
      workshop = data.state;
      lore = data.state.lore || data.lore;
      await loadProtectedPortrait(data.portrait);
      revealAuthor();
    } catch (error) {
      saveToken("");
      session = null; workshop = null; lore = null;
      if (mode === "author") {
        loginPanel.hidden = false;
        loginNote.textContent = error.message;
      }
    }
  }

  async function login(event) {
    event.preventDefault();
    const button = loginForm.querySelector('button[type="submit"]');
    button.disabled = true;
    loginNote.textContent = "正在进入作者模式……";
    try {
      const data = await api("/api/login", "POST", {
        author: selectedAuthor, password: loginForm.querySelector("#author-password").value,
      });
      if (!data.token || !data.session) throw new Error("登录服务没有返回有效会话。");
      saveToken(data.token);
      session = data.session;
      const privateData = await api("/api/workshop");
      if (!privateData.state || !(privateData.state.lore || privateData.lore)) throw new Error("作者设定暂时无法读取。");
      workshop = privateData.state;
      lore = privateData.state.lore || privateData.lore;
      loginForm.reset();
      await loadProtectedPortrait(privateData.portrait);
      revealAuthor();
      document.querySelector("#characters")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) {
      loginNote.textContent = error.message;
    } finally { button.disabled = false; }
  }

  async function logout() {
    const revoke = token ? api("/api/logout", "POST", {}).catch(() => {}) : Promise.resolve();
    saveToken("");
    session = null; workshop = null; lore = null;
    lorePanel.replaceChildren();
    workshopPanel.replaceChildren();
    if (portraitUrl) URL.revokeObjectURL(portraitUrl);
    portraitUrl = null;
    setMode("reader");
    void revoke;
  }

  function showChapterEditButtons() {
    if (mode !== "author" || !session) return;
    document.querySelectorAll("article.chapter").forEach((article) => {
      const actions = article.querySelector(".chapter-actions");
      if (!actions || actions.querySelector(".chapter-edit-button")) return;
      const button = el("button", "chapter-action chapter-edit-button", "修改本章");
      button.type = "button";
      button.setAttribute("aria-label", `修改${article.querySelector(".chapter-kicker")?.textContent?.split("·")[0].trim() || "本章"}`);
      button.setAttribute("aria-expanded", "false");
      button.addEventListener("click", () => void openChapterEditor(article, button));
      actions.append(button);
    });
  }

  function closeChapterEditor() {
    if (!activeChapterEditor) return;
    activeChapterEditor.button.setAttribute("aria-expanded", "false");
    activeChapterEditor.button.removeAttribute("aria-controls");
    activeChapterEditor.panel.remove();
    activeChapterEditor = null;
  }

  function displayChapterText(text) {
    return text.replaceAll("佟鼒", "佟一");
  }

  function renderChapterBody(article, body) {
    const prose = article.querySelector(".prose");
    if (!prose) return;
    const oldParagraphs = [...prose.children].filter((node) => node.tagName === "P");
    const art = [...prose.children].filter((node) => node.matches("figure.chapter-illustration")).map((figure) => {
      const before = figure.previousElementSibling;
      return { figure, afterText: before?.tagName === "P" ? before.textContent : "", index: oldParagraphs.indexOf(before) };
    });
    const paragraphs = displayChapterText(body).split(/\n+/).map((piece) => piece.trim()).filter(Boolean);
    const figuresAfter = new Map();
    for (const item of art) {
      let index = paragraphs.findIndex((text) => text === item.afterText);
      if (index < 0) index = Math.max(0, Math.min(paragraphs.length - 1, item.index));
      if (!figuresAfter.has(index)) figuresAfter.set(index, []);
      figuresAfter.get(index).push(item.figure);
    }
    const nodes = [];
    paragraphs.forEach((paragraph, index) => {
      nodes.push(el("p", "", paragraph), ...(figuresAfter.get(index) || []));
    });
    prose.replaceChildren(...nodes);
  }

  function renderChapterIllustration(prose, chapterId) {
    const art = illustrations.get(chapterId);
    if (!art || prose.querySelector("figure.chapter-illustration")) return;
    const figure = el("figure", "chapter-illustration");
    const picture = el("img");
    picture.src = art.src;
    picture.alt = art.alt;
    picture.loading = "lazy";
    picture.decoding = "async";
    picture.width = 1536;
    picture.height = 1024;
    const caption = el("figcaption");
    const line = el("i");
    line.setAttribute("aria-hidden", "true");
    caption.append(el("span", "", "卷中一景"), line, document.createTextNode(art.caption));
    figure.append(picture, caption);
    const anchorText = displayChapterText(art.after);
    const anchor = [...prose.children].find((node) => node.tagName === "P" && node.textContent.includes(anchorText));
    if (anchor) anchor.after(figure);
    else prose.append(figure);
  }

  function renderEditHistory(article, chapter) {
    const previous = article.querySelector(".chapter-last-edited");
    const oldDetails = article.querySelector(".chapter-edit-history");
    previous?.remove();
    oldDetails?.remove();
    const history = Array.isArray(chapter.editHistory) ? chapter.editHistory : [];
    if (!history.length) return;
    const editedAt = chapter.updatedAt || history.at(-1)?.editedAt;
    if (editedAt) {
      const lastEdited = el("p", "chapter-last-edited");
      lastEdited.append(document.createTextNode("最近修改 · "));
      const time = el("time", "", realDate(editedAt));
      time.dateTime = editedAt;
      lastEdited.append(time);
      article.querySelector(".prose")?.before(lastEdited);
    }
    const details = el("details", "chapter-edit-history");
    details.append(el("summary", "", `修改记录 · ${history.length} 次`));
    const list = el("ol");
    for (const item of [...history].reverse()) {
      const row = el("li");
      row.append(el("span", "chapter-edit-revision", `第 ${item.revision} 次修改`));
      const time = el("time", "", realDate(item.editedAt));
      time.dateTime = item.editedAt;
      row.append(time);
      if (names[item.editor]) row.append(el("span", "chapter-edit-history-author", names[item.editor]));
      list.append(row);
    }
    details.append(list);
    article.querySelector(".chapter-interactions")?.before(details);
  }

  function applyChapter(chapter) {
    if (!chapter || !/^[a-z0-9-]+$/.test(chapter.id) || typeof chapter.heading !== "string" || typeof chapter.body !== "string") return;
    const previous = chapterCache.get(chapter.id);
    const revision = Number.isInteger(chapter.revision) ? chapter.revision : 0;
    if (previous && Number.isInteger(previous.revision) && previous.revision > revision) return;
    chapterCache.set(chapter.id, chapter);
    const article = document.getElementById(chapter.id);
    if (!article) {
      appendChapter(chapter);
      return;
    }
    if (chapter.publishedAt) {
      const byline = article.querySelector(".chapter-byline:not(.chapter-byline--unverified)");
      if (byline) {
        const published = byline.querySelector("time") || el("time");
        published.dateTime = chapter.publishedAt;
        published.textContent = `${realDate(chapter.publishedAt)} 发布`;
        if (!published.isConnected) byline.append(published);
      }
    }
    // The static chapter HTML is the offline fallback. Only replace its prose
    // when the API has an actual edit; keep illustrations, likes, and comments.
    if (revision > 0) {
      const headingText = displayChapterText(chapter.heading);
      const heading = article.querySelector(":scope > h3");
      if (heading) heading.textContent = headingText;
      renderChapterBody(article, chapter.body);
      const rail = [...document.querySelectorAll(".chapter-rail a")].find((link) => link.hash === `#${chapter.id}`);
      if (rail) {
        const number = rail.querySelector("span")?.cloneNode(true);
        rail.replaceChildren(...(number ? [number] : []), document.createTextNode(headingText));
      }
    }
    renderEditHistory(article, chapter);
  }

  async function openChapterEditor(article, button) {
    if (mode !== "author" || !session) return;
    if (pendingEditorOpen) return;
    if (activeChapterEditor?.article === article) {
      activeChapterEditor.panel.querySelector("textarea")?.focus();
      return;
    }
    if (activeChapterEditor) {
      const current = activeChapterEditor;
      const changed = current.panel.querySelector(".chapter-edit-heading").value !== current.base.heading
        || current.panel.querySelector(".chapter-edit-body").value !== current.base.body;
      if (changed && !window.confirm("当前章节的修改尚未保存，确定放弃并切换吗？")) return;
      closeChapterEditor();
    }
    const originalLabel = button.textContent;
    pendingEditorOpen = true;
    button.disabled = true;
    button.textContent = "读取本章……";
    try {
      const data = await api("/api/story");
      if (mode !== "author" || !session || !button.isConnected) return;
      const chapter = data.chapters?.find((item) => item.id === article.id);
      if (!chapter) throw new Error("没有找到这一章，请刷新后重试。");
      applyChapter(chapter);
      const panel = el("section", "chapter-edit-panel");
      panel.id = `chapter-edit-${article.id}`;
      panel.setAttribute("aria-label", `修改${article.querySelector(".chapter-kicker")?.textContent?.split("·")[0].trim() || "本章"}`);
      panel.innerHTML = '<div class="chapter-edit-heading-row"><div><span class="card-eyebrow">✎ 修改已发布章节</span><h4>修改这一段。</h4></div><button type="button" class="chapter-edit-cancel" aria-label="取消修改">取消</button></div><form class="chapter-edit-form"><label>章节标题<input class="chapter-edit-heading" maxlength="100" required></label><label>章节正文<textarea class="chapter-editor chapter-edit-body" maxlength="100000" required></textarea></label><div class="chapter-edit-footer"><span class="chapter-edit-count"></span><button type="submit" class="main-button">保存修改 →</button></div><p class="author-publish-note chapter-edit-note" role="status"></p></form>';
      const heading = panel.querySelector(".chapter-edit-heading");
      const body = panel.querySelector(".chapter-edit-body");
      heading.value = chapter.heading;
      body.value = chapter.body;
      const count = panel.querySelector(".chapter-edit-count");
      const updateCount = () => { count.textContent = `${body.value.replace(/\s/g, "").length} 字 · 原发布时间会保留`; };
      body.addEventListener("input", updateCount);
      updateCount();
      panel.querySelector(".chapter-edit-cancel").addEventListener("click", () => {
        closeChapterEditor();
        button.focus();
      });
      const editor = { article, button, panel, base: chapter, requestSignature: "", requestId: "" };
      panel.querySelector("form").addEventListener("submit", (event) => void saveChapterEdit(event, editor));
      article.querySelector(".chapter-interactions")?.before(panel);
      activeChapterEditor = editor;
      button.setAttribute("aria-expanded", "true");
      button.setAttribute("aria-controls", panel.id);
      body.focus();
      panel.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (error) {
      const note = el("p", "chapter-edit-error", error.message);
      button.after(note);
      setTimeout(() => note.remove(), 8000);
    } finally {
      pendingEditorOpen = false;
      button.disabled = false;
      button.textContent = originalLabel;
    }
  }

  async function saveChapterEdit(event, editor) {
    event.preventDefault();
    if (activeChapterEditor !== editor || mode !== "author" || !session) return;
    const heading = editor.panel.querySelector(".chapter-edit-heading").value.trim();
    const body = editor.panel.querySelector(".chapter-edit-body").value;
    const note = editor.panel.querySelector(".chapter-edit-note");
    const button = editor.panel.querySelector('button[type="submit"]');
    if (!heading || !body.trim()) {
      note.textContent = "章节标题和正文都不能留空。";
      return;
    }
    if (heading === editor.base.heading && body === editor.base.body) {
      note.textContent = "还没有修改内容。";
      return;
    }
    const signature = JSON.stringify({ heading, body, revision: editor.base.revision || 0 });
    if (signature !== editor.requestSignature) {
      editor.requestSignature = signature;
      editor.requestId = crypto.randomUUID();
    }
    button.disabled = true;
    note.textContent = "正在保存修改……";
    try {
      const data = await api(`/api/chapters/${editor.article.id}/edit`, "POST", {
        heading, body, revision: editor.base.revision || 0, requestId: editor.requestId,
      });
      if (!data.chapter) throw new Error("修改已提交，但尚未收到章节信息；请刷新页面确认。");
      applyChapter(data.chapter);
      closeChapterEditor();
      editor.button.focus();
      const status = el("p", "chapter-edit-saved", `已保存修改 · ${realDate(data.chapter.updatedAt)}`);
      editor.button.after(status);
      setTimeout(() => status.remove(), 8000);
    } catch (error) {
      note.textContent = error.message;
    } finally { button.disabled = false; }
  }

  function appendChapter(chapter) {
    if (!chapter || !/^[a-z0-9-]+$/.test(chapter.id) || document.getElementById(chapter.id)) return;
    const chapters = document.querySelector(".chapters");
    const index = chapters.querySelectorAll("article.chapter").length + 1;
    const article = el("article", "chapter");
    article.id = chapter.id;
    const headingText = displayChapterText(chapter.heading);
    article.append(el("div", "chapter-kicker", `第 ${String(index).padStart(2, "0")} 段 · 半日闲记事`), el("h3", "", headingText));
    const verified = Boolean(names[chapter.author]);
    const byline = el("div", verified ? "chapter-byline" : "chapter-byline chapter-byline--unverified");
    const seal = el("span", "chapter-author-seal", verified ? { huahua: "花", goudan: "蛋", dahuang: "黄" }[chapter.author] : "考");
    seal.setAttribute("aria-hidden", "true");
    byline.append(seal);
    if (verified) {
      const avatar = el("span", `author-avatar tiny author-avatar--${chapter.author}`);
      avatar.setAttribute("role", "img");
      avatar.setAttribute("aria-label", `${names[chapter.author]}的头像`);
      byline.append(avatar, el("strong", "", `执笔 · ${names[chapter.author]}`));
      if (chapter.publishedAt) {
        const time = el("time", "", `${realDate(chapter.publishedAt)} 发布`);
        time.dateTime = chapter.publishedAt;
        byline.append(time);
      }
    } else {
      byline.append(el("strong", "", "执笔待考"));
    }
    article.append(byline);
    const prose = el("div", "prose");
    for (const text of displayChapterText(chapter.body).split(/\n+/).map((piece) => piece.trim()).filter(Boolean)) prose.append(el("p", "", text));
    renderChapterIllustration(prose, chapter.id);
    article.append(prose);
    const interactions = el("div", "chapter-interactions");
    const actions = el("div", "chapter-actions");
    const like = el("button", "chapter-action chapter-like");
    like.type = "button"; like.dataset.chapter = chapter.id; like.setAttribute("aria-pressed", "false");
    like.setAttribute("aria-label", `喜欢第${index}段`);
    like.append(el("span", "heart-mark", "♡"), document.createTextNode(" 喜欢这一章"));
    const toggle = el("button", "chapter-action chapter-comment-toggle", "评论这一章");
    toggle.type = "button"; toggle.dataset.chapter = chapter.id;
    toggle.setAttribute("aria-expanded", "false"); toggle.setAttribute("aria-controls", `chapter-comments-${chapter.id}`);
    actions.append(like, toggle);
    const discussion = el("div", "chapter-discussion");
    discussion.id = `chapter-comments-${chapter.id}`;
    discussion.dataset.commentPage = `/qiaorenzhen-story/chapter/${chapter.id}/`;
    discussion.hidden = true;
    interactions.append(actions, discussion);
    article.append(interactions);
    chapters.append(article);
    renderEditHistory(article, chapter);
    const rail = document.querySelector(".chapter-rail > div");
    const link = el("a", "", headingText);
    link.href = `#${chapter.id}`;
    link.prepend(el("span", "", String(index).padStart(2, "0")));
    rail?.append(link);
    const count = document.querySelector(".chapter-count");
    if (count) count.textContent = `共 ${index} 段 · 持续连载`;
    document.dispatchEvent(new CustomEvent("story:chapter-added", { detail: { chapterId: chapter.id } }));
    showChapterEditButtons();
  }

  async function syncPublicChapters() {
    if (!publicApiBase) return;
    // A shared link may point to a chapter or round that arrives with the API.
    const fragment = location.hash;
    const pending = /^#(?:chapter|round)-\d+$/.test(fragment) && !document.getElementById(fragment.slice(1));
    try {
      const response = await fetch(`${publicApiBase}/api/story`, { cache: "no-store", mode: "cors" });
      if (!response.ok) return;
      const data = await response.json();
      if (Array.isArray(data.chapters)) for (const chapter of data.chapters) applyChapter(chapter);
      if (pending && location.hash === fragment && window.scrollY === 0) {
        document.getElementById(fragment.slice(1))?.scrollIntoView({ behavior: "instant" });
      }
    } catch { /* The published static chapters stay readable if the API is offline. */ }
  }

  async function publish(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = form.querySelector("#writing-body").value;
    const date = form.querySelector("#writing-date").value;
    const viewpoint = form.querySelector("#writing-heading").value.trim();
    const note = form.querySelector("#author-publish-note");
    const button = form.querySelector('button[type="submit"]');
    const signature = JSON.stringify({ body, date, viewpoint });
    if (signature !== requestSignature) {
      requestSignature = signature;
      publicationId = crypto.randomUUID();
    }
    button.disabled = true;
    note.textContent = "正在发布……";
    try {
      const data = await api("/api/chapters", "POST", {
        body, storyTime: `${date}T00:00`, viewpoint, requestId: publicationId,
      });
      if (!data.chapter) throw new Error("章节已经提交，但尚未收到章节信息；请刷新检查文末。");
      applyChapter(data.chapter);
      form.querySelector("#writing-body").value = "";
      form.querySelector("#writing-count").textContent = "0 字 · 发布后接到文末，显示你的头像与更新日期";
      requestSignature = null; publicationId = null;
      note.textContent = "这一段已接在文末。";
      document.getElementById(data.chapter.id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) {
      note.textContent = error.message;
    } finally { button.disabled = false; }
  }

  for (const button of modeButtons) button.addEventListener("click", () => setMode(button.dataset.storyMode));
  authorExit?.addEventListener("click", logout);
  for (const button of document.querySelectorAll(".author-choices [data-author]")) {
    button.addEventListener("click", () => {
      selectedAuthor = button.dataset.author;
      for (const choice of document.querySelectorAll(".author-choices [data-author]")) {
        const active = choice === button;
        choice.classList.toggle("selected", active);
        choice.setAttribute("aria-pressed", String(active));
      }
      document.querySelector("#author-password-label").textContent = names[selectedAuthor];
    });
  }
  for (const card of cards) card.querySelector(".intro-card-flip").addEventListener("click", () => {
    if (card.classList.contains("intro-card--flipped")) showFront(card);
    else showBack(card);
  });
  loginForm.addEventListener("submit", login);
  void syncPublicChapters();
})();
