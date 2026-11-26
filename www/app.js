(function () {
  "use strict";

  const STORAGE_KEY = "imposter_game_state_v1";
  const BUILTIN = window.BUILTIN_CATEGORIES || [];

  const defaultState = {
    players: ["Player 1", "Player 2", "Player 3"],
    selectedCategoryIds: BUILTIN.map((c) => c.id),
    customCategories: [],
    giveHint: true,
    imposterCount: 1,
    timerMinutes: 2
  };

  let state = loadState();
  let editingPlayerIndex = null;
  let editingCategoryId = null;
  let lastWordKey = null;

  let round = {
    word: "",
    hint: "",
    categoryName: "",
    imposterIndices: new Set(),
    currentIndex: 0,
    flipped: false,
    busy: false
  };

  let timer = {
    minutes: state.timerMinutes,
    secondsLeft: state.timerMinutes * 60,
    running: false,
    intervalId: null
  };

  const $ = (id) => document.getElementById(id);

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return cloneDefault();
      const parsed = JSON.parse(raw);
      return {
        players: Array.isArray(parsed.players) ? parsed.players : defaultState.players.slice(),
        selectedCategoryIds: Array.isArray(parsed.selectedCategoryIds)
          ? parsed.selectedCategoryIds
          : defaultState.selectedCategoryIds.slice(),
        customCategories: Array.isArray(parsed.customCategories) ? parsed.customCategories : [],
        giveHint: typeof parsed.giveHint === "boolean" ? parsed.giveHint : true,
        imposterCount: Number.isInteger(parsed.imposterCount) ? parsed.imposterCount : 1,
        timerMinutes: Number.isInteger(parsed.timerMinutes) ? parsed.timerMinutes : 2
      };
    } catch {
      return cloneDefault();
    }
  }

  function cloneDefault() {
    return {
      players: defaultState.players.slice(),
      selectedCategoryIds: defaultState.selectedCategoryIds.slice(),
      customCategories: [],
      giveHint: defaultState.giveHint,
      imposterCount: defaultState.imposterCount,
      timerMinutes: defaultState.timerMinutes
    };
  }

  function saveState() {
    clampImposterCount();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }

  function getAllCategories() {
    return [...state.customCategories, ...BUILTIN];
  }

  function getMaxImposters() {
    if (state.players.length < 3) return 1;
    return Math.max(1, Math.floor((state.players.length - 1) / 2));
  }

  function clampImposterCount() {
    const max = getMaxImposters();
    if (state.imposterCount > max) state.imposterCount = max;
    if (state.imposterCount < 1) state.imposterCount = 1;
  }

  function getSelectedWordPool() {
    const selectedSet = new Set(state.selectedCategoryIds);
    const pool = [];
    for (const cat of getAllCategories()) {
      if (!selectedSet.has(cat.id)) continue;
      for (const entry of cat.words) {
        const cleanHint = (entry.hint || "").trim();
        pool.push({
          word: entry.word,
          hint: cleanHint || cat.name,
          categoryName: cat.name
        });
      }
    }
    return pool;
  }

  function getStartBlocker() {
    if (state.players.length < 3) {
      return "Add at least 3 players in Players to start a round.";
    }
    const validIds = new Set(getAllCategories().map((c) => c.id));
    const selectedValid = state.selectedCategoryIds.filter((id) => validIds.has(id));
    if (selectedValid.length === 0) {
      return "Select at least one category in Categories.";
    }
    if (getSelectedWordPool().length === 0) {
      return "Your selected categories have no words. Add words or select another category.";
    }
    if (state.imposterCount >= state.players.length / 2) {
      return "Too many imposters for the current player count.";
    }
    return "";
  }

  function showScreen(name) {
    stopTimer();
    document.querySelectorAll(".screen").forEach((el) => {
      el.classList.toggle("active", el.id === "screen-" + name);
    });
    window.scrollTo(0, 0);

    if (name === "home") renderHome();
    if (name === "players") renderPlayers();
    if (name === "categories") renderCategories();
    if (name === "settings") renderSettings();
  }

  function setAlert(elId, message) {
    const el = $(elId);
    if (!message) {
      el.textContent = "";
      el.classList.add("hidden");
    } else {
      el.textContent = message;
      el.classList.remove("hidden");
    }
  }

  // ---- HOME ----
  function renderHome() {
    clampImposterCount();
    const allCats = getAllCategories();
    const validIds = new Set(allCats.map((c) => c.id));
    state.selectedCategoryIds = state.selectedCategoryIds.filter((id) => validIds.has(id));

    const pool = getSelectedWordPool();
    $("stat-players").textContent = String(state.players.length);
    $("stat-categories").textContent = String(state.selectedCategoryIds.length);
    $("stat-imposters").textContent = String(state.imposterCount);
    $("stat-hint").textContent = state.giveHint ? "On" : "Off";

    $("nav-players-meta").textContent =
      state.players.length + (state.players.length === 1 ? " player saved" : " players saved");
    $("nav-categories-meta").textContent =
      state.selectedCategoryIds.length + " selected · " + pool.length + " words";
    $("nav-settings-meta").textContent =
      state.imposterCount +
      (state.imposterCount === 1 ? " imposter" : " imposters") +
      " · Hint " +
      (state.giveHint ? "on" : "off");

    const blocker = getStartBlocker();
    setAlert("home-warning", blocker);
    $("btn-start-round").disabled = Boolean(blocker);
  }

  // ---- PLAYERS ----
  function renderPlayers() {
    $("players-count-pill").textContent = String(state.players.length);
    const list = $("players-list");
    list.innerHTML = "";

    state.players.forEach((name, index) => {
      const li = document.createElement("li");
      li.className = "list-row";

      if (editingPlayerIndex === index) {
        const input = document.createElement("input");
        input.type = "text";
        input.className = "input";
        input.value = name;
        input.maxLength = 28;
        input.setAttribute("aria-label", "Edit player name");

        const actions = document.createElement("div");
        actions.className = "row-actions";

        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "btn-mini";
        saveBtn.textContent = "Save";
        saveBtn.addEventListener("click", () => commitPlayerRename(index, input.value));

        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "btn-mini";
        cancelBtn.textContent = "Cancel";
        cancelBtn.addEventListener("click", () => {
          editingPlayerIndex = null;
          setAlert("players-error", "");
          renderPlayers();
        });

        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commitPlayerRename(index, input.value);
          }
        });

        actions.append(saveBtn, cancelBtn);
        li.append(input, actions);
        setTimeout(() => input.focus(), 0);
      } else {
        const main = document.createElement("div");
        main.className = "row-text";
        const title = document.createElement("span");
        title.className = "row-title";
        title.textContent = name;
        main.appendChild(title);

        const actions = document.createElement("div");
        actions.className = "row-actions";

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn-mini";
        editBtn.textContent = "Edit";
        editBtn.addEventListener("click", () => {
          editingPlayerIndex = index;
          setAlert("players-error", "");
          renderPlayers();
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn-mini";
        delBtn.textContent = "Remove";
        delBtn.addEventListener("click", () => {
          state.players.splice(index, 1);
          editingPlayerIndex = null;
          saveState();
          setAlert("players-error", "");
          renderPlayers();
        });

        actions.append(editBtn, delBtn);
        li.append(main, actions);
      }

      list.appendChild(li);
    });
  }

  function commitPlayerRename(index, rawName) {
    const trimmed = rawName.trim();
    if (!trimmed) {
      setAlert("players-error", "Player name cannot be empty.");
      return;
    }
    const duplicate = state.players.some(
      (p, i) => i !== index && p.toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) {
      setAlert("players-error", "A player with that name already exists.");
      return;
    }
    state.players[index] = trimmed;
    editingPlayerIndex = null;
    saveState();
    setAlert("players-error", "");
    renderPlayers();
  }

  $("form-add-player").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("input-player-name");
    const trimmed = input.value.trim();
    if (!trimmed) {
      setAlert("players-error", "Enter a player name.");
      return;
    }
    const duplicate = state.players.some((p) => p.toLowerCase() === trimmed.toLowerCase());
    if (duplicate) {
      setAlert("players-error", "Duplicate player name. Choose a different name.");
      return;
    }
    state.players.push(trimmed);
    input.value = "";
    saveState();
    setAlert("players-error", "");
    renderPlayers();
  });

  // ---- CATEGORIES ----
  function renderCategories() {
    const selectedSet = new Set(state.selectedCategoryIds);
    $("categories-selected-pill").textContent = String(state.selectedCategoryIds.length);

    const customSection = $("custom-categories-section");
    const customList = $("custom-categories-list");
    customList.innerHTML = "";
    customSection.classList.toggle("hidden", state.customCategories.length === 0);

    state.customCategories.forEach((cat) => {
      customList.appendChild(buildCategoryRow(cat, selectedSet.has(cat.id), true));
    });

    const builtinList = $("builtin-categories-list");
    builtinList.innerHTML = "";
    BUILTIN.forEach((cat) => {
      builtinList.appendChild(buildCategoryRow(cat, selectedSet.has(cat.id), false));
    });

    renderCategoryEditor();
  }

  function buildCategoryRow(cat, isSelected, isCustom) {
    const li = document.createElement("li");
    li.className = "list-row" + (isSelected ? " selected" : "");

    const label = document.createElement("label");
    label.className = "row-main";

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.className = "checkbox-input";
    cb.checked = isSelected;
    cb.addEventListener("change", () => {
      toggleCategory(cat.id, cb.checked);
    });

    const text = document.createElement("div");
    text.className = "row-text";

    const title = document.createElement("span");
    title.className = "row-title";
    title.textContent = cat.name;

    const sub = document.createElement("span");
    sub.className = "row-sub";
    sub.textContent = cat.words.length + (cat.words.length === 1 ? " word" : " words");

    text.append(title, sub);
    label.append(cb, text);
    li.appendChild(label);

    if (isCustom) {
      const actions = document.createElement("div");
      actions.className = "row-actions";

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn-mini";
      editBtn.textContent = editingCategoryId === cat.id ? "Editing" : "Edit";
      editBtn.addEventListener("click", () => {
        editingCategoryId = cat.id;
        setAlert("editor-error", "");
        renderCategories();
      });

      actions.appendChild(editBtn);
      li.appendChild(actions);
    }

    return li;
  }

  function toggleCategory(id, checked) {
    const set = new Set(state.selectedCategoryIds);
    if (checked) set.add(id);
    else set.delete(id);
    state.selectedCategoryIds = Array.from(set);
    saveState();
    renderCategories();
  }

  function renderCategoryEditor() {
    const panel = $("custom-cat-editor");
    const cat = state.customCategories.find((c) => c.id === editingCategoryId);
    if (!cat) {
      panel.classList.add("hidden");
      editingCategoryId = null;
      return;
    }

    panel.classList.remove("hidden");
    $("editor-cat-title").textContent = "Edit: " + cat.name;
    $("input-rename-category").value = cat.name;

    const list = $("editor-words-list");
    list.innerHTML = "";

    if (cat.words.length === 0) {
      const empty = document.createElement("li");
      empty.className = "helper-text";
      empty.textContent = "No words yet. Add words above.";
      list.appendChild(empty);
      return;
    }

    cat.words.forEach((entry, idx) => {
      const li = document.createElement("li");
      li.className = "list-row";

      const text = document.createElement("div");
      text.className = "row-text";

      const title = document.createElement("span");
      title.className = "row-title";
      title.textContent = entry.word;

      const sub = document.createElement("span");
      sub.className = "row-sub";
      sub.textContent = "Hint: " + (entry.hint ? entry.hint : cat.name + " (category)");

      text.append(title, sub);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn-mini";
      delBtn.textContent = "Remove";
      delBtn.addEventListener("click", () => {
        cat.words.splice(idx, 1);
        saveState();
        renderCategories();
      });

      li.append(text, delBtn);
      list.appendChild(li);
    });
  }

  $("btn-select-all-cats").addEventListener("click", () => {
    state.selectedCategoryIds = getAllCategories().map((c) => c.id);
    saveState();
    renderCategories();
  });

  $("btn-clear-all-cats").addEventListener("click", () => {
    state.selectedCategoryIds = [];
    saveState();
    renderCategories();
  });

  $("form-add-category").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("input-category-name");
    const trimmed = input.value.trim();
    if (!trimmed) {
      setAlert("categories-error", "Enter a category name.");
      return;
    }
    const duplicate = getAllCategories().some(
      (c) => c.name.toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) {
      setAlert("categories-error", "A category with that name already exists.");
      return;
    }
    const newCat = {
      id: "custom-" + Date.now(),
      name: trimmed,
      words: []
    };
    state.customCategories.unshift(newCat);
    state.selectedCategoryIds.push(newCat.id);
    editingCategoryId = newCat.id;
    input.value = "";
    saveState();
    setAlert("categories-error", "");
    setAlert("editor-error", "");
    renderCategories();
  });

  $("btn-close-editor").addEventListener("click", () => {
    editingCategoryId = null;
    setAlert("editor-error", "");
    renderCategories();
  });

  $("form-rename-category").addEventListener("submit", (e) => {
    e.preventDefault();
    const cat = state.customCategories.find((c) => c.id === editingCategoryId);
    if (!cat) return;
    const trimmed = $("input-rename-category").value.trim();
    if (!trimmed) {
      setAlert("editor-error", "Category name cannot be empty.");
      return;
    }
    const duplicate = getAllCategories().some(
      (c) => c.id !== cat.id && c.name.toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) {
      setAlert("editor-error", "Another category already uses that name.");
      return;
    }
    cat.name = trimmed;
    saveState();
    setAlert("editor-error", "");
    renderCategories();
  });

  $("form-add-word").addEventListener("submit", (e) => {
    e.preventDefault();
    const cat = state.customCategories.find((c) => c.id === editingCategoryId);
    if (!cat) return;

    const wordInput = $("input-custom-word");
    const hintInput = $("input-custom-hint");
    const word = wordInput.value.trim();
    const hint = hintInput.value.trim();

    if (!word) {
      setAlert("editor-error", "Enter a secret word.");
      return;
    }
    if (cat.words.some((w) => w.word.toLowerCase() === word.toLowerCase())) {
      setAlert("editor-error", "That word is already in this category.");
      return;
    }
    if (hint) {
      if (/\s/.test(hint)) {
        setAlert("editor-error", "Hint must be a single word with no spaces.");
        return;
      }
      const wl = word.toLowerCase();
      const hl = hint.toLowerCase();
      if (hl === wl || wl.includes(hl) || hl.includes(wl)) {
        setAlert("editor-error", "Hint cannot be the secret word or part of it.");
        return;
      }
    }

    cat.words.push({ word, hint });
    wordInput.value = "";
    hintInput.value = "";
    saveState();
    setAlert("editor-error", "");
    renderCategories();
  });

  $("btn-delete-category").addEventListener("click", () => {
    if (!editingCategoryId) return;
    state.customCategories = state.customCategories.filter((c) => c.id !== editingCategoryId);
    state.selectedCategoryIds = state.selectedCategoryIds.filter((id) => id !== editingCategoryId);
    editingCategoryId = null;
    saveState();
    setAlert("editor-error", "");
    renderCategories();
  });

  // ---- SETTINGS ----
  function renderSettings() {
    clampImposterCount();
    const max = getMaxImposters();

    $("checkbox-give-hint").checked = state.giveHint;
    $("setting-imposter-count").textContent = String(state.imposterCount);
    $("btn-imposter-dec").disabled = state.imposterCount <= 1;
    $("btn-imposter-inc").disabled = state.imposterCount >= max;
    $("imposter-limit-desc").textContent =
      "Maximum " + max + " for " + state.players.length + " players (less than half).";

    document.querySelectorAll("#settings-timer-chips .chip").forEach((chip) => {
      chip.classList.toggle("active", Number(chip.dataset.minutes) === state.timerMinutes);
    });
  }

  $("checkbox-give-hint").addEventListener("change", (e) => {
    state.giveHint = e.target.checked;
    saveState();
  });

  $("btn-imposter-dec").addEventListener("click", () => {
    if (state.imposterCount > 1) {
      state.imposterCount -= 1;
      saveState();
      renderSettings();
    }
  });

  $("btn-imposter-inc").addEventListener("click", () => {
    if (state.imposterCount < getMaxImposters()) {
      state.imposterCount += 1;
      saveState();
      renderSettings();
    }
  });

  document.querySelectorAll("#settings-timer-chips .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      state.timerMinutes = Number(chip.dataset.minutes);
      saveState();
      renderSettings();
    });
  });

  // ---- ROUND FLOW ----
  function startNewRound() {
    clampImposterCount();
    const blocker = getStartBlocker();
    if (blocker) {
      renderHome();
      return;
    }

    const pool = getSelectedWordPool();
    let picked = pool[Math.floor(Math.random() * pool.length)];
    if (pool.length > 1) {
      let attempts = 0;
      while (picked.categoryName + "|" + picked.word === lastWordKey && attempts < 10) {
        picked = pool[Math.floor(Math.random() * pool.length)];
        attempts += 1;
      }
    }
    lastWordKey = picked.categoryName + "|" + picked.word;

    const indices = state.players.map((_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }

    round = {
      word: picked.word,
      hint: picked.hint,
      categoryName: picked.categoryName,
      imposterIndices: new Set(indices.slice(0, state.imposterCount)),
      currentIndex: 0,
      flipped: false,
      busy: false
    };

    showScreen("reveal");
    renderCurrentCard();
  }

  function renderCurrentCard() {
    const total = state.players.length;
    const idx = round.currentIndex;
    const isImposter = round.imposterIndices.has(idx);

    $("reveal-progress").textContent = idx + 1 + " / " + total;
    $("card-player-name").textContent = state.players[idx];

    const card = $("role-card");
    const back = card.querySelector(".card-back");
    const eyebrow = $("card-role-eyebrow");
    const main = $("card-secret-main");
    const sub = $("card-secret-sub");

    card.classList.remove("flipped");
    back.classList.toggle("imposter-face", isImposter);

    if (isImposter) {
      eyebrow.textContent = "YOUR ROLE";
      main.textContent = "You are the IMPOSTER";
      sub.innerHTML = "";
      if (state.giveHint) {
        const label = document.createElement("div");
        label.textContent = "HINT";
        label.className = "card-eyebrow";
        label.style.marginBottom = "6px";

        const badge = document.createElement("span");
        badge.className = "hint-badge";
        badge.textContent = round.hint;

        sub.append(label, badge);
      }
    } else {
      eyebrow.textContent = round.categoryName;
      main.textContent = round.word;
      sub.textContent = "Remember the word and blend in.";
    }

    round.flipped = false;
    const nextBtn = $("btn-hide-next");
    nextBtn.disabled = true;
    nextBtn.textContent =
      idx === total - 1 ? "Hide & Start Discussion" : "Hide & Next";
  }

  function flipCard() {
    if (round.busy || round.flipped) return;
    round.flipped = true;
    $("role-card").classList.add("flipped");
    $("btn-hide-next").disabled = false;
  }

  $("role-card").addEventListener("click", flipCard);
  $("role-card").addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      flipCard();
    }
  });

  $("btn-hide-next").addEventListener("click", () => {
    if (round.busy || !round.flipped) return;
    round.busy = true;
    $("role-card").classList.remove("flipped");
    $("btn-hide-next").disabled = true;

    setTimeout(() => {
      round.busy = false;
      if (round.currentIndex < state.players.length - 1) {
        round.currentIndex += 1;
        renderCurrentCard();
      } else {
        openDiscussion();
      }
    }, 360);
  });

  $("btn-abort-round").addEventListener("click", () => showScreen("home"));
  $("btn-start-round").addEventListener("click", startNewRound);

  // ---- DISCUSSION & TIMER ----
  function openDiscussion() {
    showScreen("discussion");
    setDiscussionTimer(state.timerMinutes);
  }

  function setDiscussionTimer(minutes) {
    stopTimer();
    timer.minutes = minutes;
    timer.secondsLeft = minutes * 60;
    renderTimer();
  }

  function renderTimer() {
    document.querySelectorAll("#disc-timer-chips .chip").forEach((chip) => {
      chip.classList.toggle("active", Number(chip.dataset.minutes) === timer.minutes);
    });

    const display = $("timer-display");
    const status = $("timer-status");
    const toggleBtn = $("btn-timer-toggle");
    const resetBtn = $("btn-timer-reset");

    if (timer.minutes === 0) {
      display.textContent = "--:--";
      status.textContent = "Timer off";
      toggleBtn.disabled = true;
      toggleBtn.textContent = "Start Timer";
      resetBtn.disabled = true;
      return;
    }

    const mins = String(Math.floor(timer.secondsLeft / 60)).padStart(2, "0");
    const secs = String(timer.secondsLeft % 60).padStart(2, "0");
    display.textContent = mins + ":" + secs;

    toggleBtn.disabled = timer.secondsLeft === 0;
    resetBtn.disabled = false;

    if (timer.secondsLeft === 0) {
      status.textContent = "Time is up. Vote now.";
      toggleBtn.textContent = "Start Timer";
    } else if (timer.running) {
      status.textContent = "Timer running";
      toggleBtn.textContent = "Pause";
    } else {
      status.textContent = "Ready";
      toggleBtn.textContent = "Start Timer";
    }
  }

  function stopTimer() {
    if (timer.intervalId !== null) {
      clearInterval(timer.intervalId);
      timer.intervalId = null;
    }
    timer.running = false;
  }

  document.querySelectorAll("#disc-timer-chips .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      setDiscussionTimer(Number(chip.dataset.minutes));
    });
  });

  $("btn-timer-toggle").addEventListener("click", () => {
    if (timer.minutes === 0 || timer.secondsLeft === 0) return;
    if (timer.running) {
      stopTimer();
      renderTimer();
      return;
    }
    timer.running = true;
    renderTimer();
    timer.intervalId = setInterval(() => {
      timer.secondsLeft -= 1;
      if (timer.secondsLeft <= 0) {
        timer.secondsLeft = 0;
        stopTimer();
      }
      renderTimer();
    }, 1000);
  });

  $("btn-timer-reset").addEventListener("click", () => {
    setDiscussionTimer(timer.minutes);
  });

  $("btn-disc-home").addEventListener("click", () => showScreen("home"));

  // ---- RESULT ----
  $("btn-reveal-imposter").addEventListener("click", () => {
    stopTimer();
    const imposterNames = Array.from(round.imposterIndices).map((i) => state.players[i]);
    $("result-imposter-label").textContent =
      imposterNames.length === 1 ? "IMPOSTER" : "IMPOSTERS";
    $("result-imposters").textContent = imposterNames.join(", ");
    $("result-word").textContent = round.word;
    $("result-meta").textContent = state.giveHint
      ? "Category: " + round.categoryName + " · Hint: " + round.hint
      : "Category: " + round.categoryName;

    showScreen("result");
  });

  $("btn-play-again").addEventListener("click", startNewRound);
  $("btn-result-home").addEventListener("click", () => showScreen("home"));

  // ---- NAVIGATION ----
  document.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => {
      editingPlayerIndex = null;
      editingCategoryId = null;
      setAlert("players-error", "");
      setAlert("categories-error", "");
      setAlert("editor-error", "");
      showScreen(btn.dataset.nav);
    });
  });

  // Initial render
  saveState();
  renderHome();
})();