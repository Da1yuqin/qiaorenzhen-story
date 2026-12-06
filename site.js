(() => {
  const authors = { huahua: "花花", goudan: "狗蛋", dahuang: "大黄" };
  const authorToggle = document.querySelector("#chapter-author-toggle");
  const authorDisplayKey = "qiaorenzhen-show-chapter-authors";
  let showChapterAuthors = true;
  try { showChapterAuthors = localStorage.getItem(authorDisplayKey) !== "false"; } catch { /* Use the visible default. */ }
  function setAuthorDisplay(visible) {
    document.documentElement.classList.toggle("hide-chapter-authors", !visible);
    if (authorToggle) authorToggle.checked = visible;
  }
  setAuthorDisplay(showChapterAuthors);
  authorToggle?.addEventListener("change", () => {
    setAuthorDisplay(authorToggle.checked);
    try { localStorage.setItem(authorDisplayKey, String(authorToggle.checked)); } catch { /* The toggle still works for this visit. */ }
  });
  const chapterRail = document.querySelector(".chapter-rail");
  chapterRail?.addEventListener("click", (event) => {
    if (event.target.closest("a[href^='#']")) chapterRail.open = false;
  });
  document.addEventListener("pointerdown", (event) => {
    if (chapterRail?.open && !chapterRail.contains(event.target)) chapterRail.open = false;
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !chapterRail?.open) return;
    chapterRail.open = false;
    chapterRail.querySelector("summary")?.focus();
  });

  const roundsManifest = document.querySelector("#story-rounds");
  let storyRounds = [];
  try {
    const records = JSON.parse(roundsManifest?.textContent || "[]");
    if (Array.isArray(records)) storyRounds = records;
  } catch { /* The original date-based directory remains usable. */ }

  function syncStoryRounds() {
    const chapters = document.querySelector(".chapters");
    const directory = chapterRail?.querySelector(":scope > div");
    if (!chapters || !directory || !storyRounds.length) return;
    const articles = [...chapters.querySelectorAll("article.chapter")];
    const byId = new Map(articles.map((article) => [article.id, article]));
    const links = new Map([...directory.querySelectorAll("a")]
      .filter((link) => byId.has(link.hash.slice(1)))
      .map((link) => [link.hash.slice(1), link]));
    const chapterLinks = new Map(articles.map((article, index) => {
      const link = links.get(article.id) || document.createElement("a");
      link.href = `#${article.id}`;
      const number = document.createElement("span");
      number.textContent = String(index + 1).padStart(2, "0");
      link.replaceChildren(number, document.createTextNode(article.querySelector(":scope > h3")?.textContent || ""));
      return [article.id, link];
    }));
    const groups = document.createDocumentFragment();
    const grouped = new Set();
    const visibleRounds = new Set();
    for (const round of storyRounds) {
      const present = round.chapterIds.map((id) => byId.get(id)).filter(Boolean);
      if (!present.length) continue;
      visibleRounds.add(round.id);
      let heading = document.getElementById(round.id);
      if (!heading) {
        heading = document.createElement("header");
        heading.id = round.id;
        heading.className = "story-round-heading";
        const number = document.createElement("p");
        number.className = "story-round-number";
        number.textContent = round.label;
        const title = document.createElement("h3");
        for (const line of round.titleLines) {
          const span = document.createElement("span");
          span.textContent = line;
          title.append(span);
        }
        heading.append(number, title);
      }
      present[0].before(heading);
      const group = document.createElement("section");
      group.className = "round-rail-group";
      group.dataset.roundId = round.id;
      const roundLink = document.createElement("a");
      roundLink.className = "round-rail-title";
      roundLink.href = `#${round.id}`;
      const label = document.createElement("span");
      label.textContent = round.label;
      const title = document.createElement("strong");
      for (const line of round.titleLines) {
        const span = document.createElement("span");
        span.textContent = line;
        title.append(span);
      }
      roundLink.append(label, title);
      const dates = document.createElement("div");
      dates.className = "round-rail-chapters";
      for (const article of present) {
        dates.append(chapterLinks.get(article.id));
        grouped.add(article.id);
      }
      group.append(roundLink, dates);
      groups.append(group);
    }
    const next = articles.filter((article) => !grouped.has(article.id));
    if (next.length) {
      const group = document.createElement("section");
      group.className = "round-rail-group";
      const label = roundsManifest?.dataset.nextLabel;
      if (label) {
        const title = document.createElement("p");
        title.className = "round-rail-next";
        title.textContent = label;
        group.append(title);
      }
      for (const article of next) group.append(chapterLinks.get(article.id));
      groups.append(group);
    }
    for (const heading of chapters.querySelectorAll(":scope > .story-round-heading")) {
      if (!visibleRounds.has(heading.id)) heading.remove();
    }
    directory.replaceChildren(groups);
  }

  syncStoryRounds();
  document.addEventListener("story:chapter-added", syncStoryRounds);
  const popup = document.querySelector("#like-popup");
  const portrait = popup.querySelector(".like-popup > .author-avatar");
  const title = popup.querySelector("#popup-title");
  const close = popup.querySelector(".popup-close");
  let returnFocus = null;

  function readLikes() {
    try {
      return new Set(JSON.parse(localStorage.getItem("qiaorenzhen-liked") || "[]"));
    } catch {
      return new Set();
    }
  }

  function saveLikes(likes) {
    try {
      localStorage.setItem("qiaorenzhen-liked", JSON.stringify([...likes]));
    } catch {
      // Reading and the author portrait still work when storage is unavailable.
    }
  }

  function selectAuthor(id) {
    portrait.className = `author-avatar large author-avatar--${id}`;
    portrait.setAttribute("aria-label", `${authors[id]}的头像`);
    title.textContent = authors[id];
    popup.querySelectorAll("[data-author]").forEach((button) => {
      button.classList.toggle("active", button.dataset.author === id);
    });
  }

  function openPopup() {
    const names = Object.keys(authors);
    selectAuthor(names[Math.floor(Math.random() * names.length)]);
    popup.querySelector(".like-popup p").textContent = "谢谢你的喜欢，故事会继续写下去。";
    returnFocus = document.activeElement;
    popup.hidden = false;
    close.focus();
  }

  function closePopup() {
    popup.hidden = true;
    if (returnFocus && returnFocus.isConnected) returnFocus.focus();
  }

  const liked = readLikes();
  const bound = new WeakSet();

  function showLikeState(key) {
    document.querySelectorAll(".story-like, .chapter-like").forEach((button) => {
      if ((button.dataset.chapter || "story") !== key) return;
      const isLiked = liked.has(key);
      button.setAttribute("aria-pressed", String(isLiked));
      const heart = button.querySelector(".heart-mark");
      if (heart) heart.textContent = isLiked ? "♥" : "♡";
    });
  }

  function bindLikeButtons() {
    document.querySelectorAll(".story-like, .chapter-like").forEach((button) => {
      if (bound.has(button)) return;
      bound.add(button);
      const key = button.dataset.chapter || "story";
      showLikeState(key);
      button.addEventListener("click", () => {
        const firstLike = !liked.has(key);
        if (firstLike) {
          liked.add(key);
          saveLikes(liked);
          showLikeState(key);
        }
        window.dispatchEvent(new CustomEvent("story:liked", {
          detail: { key, chapterId: key === "story" ? null : key, firstLike }
        }));
        openPopup();
      });
    });
  }

  bindLikeButtons();
  document.addEventListener("story:chapter-added", bindLikeButtons);
  close.addEventListener("click", closePopup);
  popup.addEventListener("click", (event) => { if (event.target === popup) closePopup(); });
  popup.querySelectorAll("[data-author]").forEach((button) => {
    button.addEventListener("click", () => selectAuthor(button.dataset.author));
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !popup.hidden) closePopup();
  });
})();
