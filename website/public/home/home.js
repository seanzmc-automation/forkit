"use strict";

(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const all = (selector, root = document) => [...root.querySelectorAll(selector)];
  const motionQuery = "(prefers-reduced-motion: reduce)";
  const prefersReducedMotion = () => window.matchMedia(motionQuery).matches;
  const template = $("#dish");
  const deck = template.parentElement;
  let card;
  const demo = $(".demo-inner");
  const resultTemplate = $(".result");
  let result;
  const status = $("#vote-status");
  const undo = $(".undo");
  const sound = $(".sound");
  const data = JSON.parse($("#demo-data").textContent);
  const modes = Object.fromEntries(["cook-in", "dine-out"].map(mode => [
    mode, { cards: data.filter(dish => dish.mode === mode), votes: [] },
  ]));
  // Alex is the other voter in this local, two-person preview.
  const alexLikes = new Set(["r7", "r3", "d3", "d8"]);
  const cues = { like: "yum_bell", pass: "nope_drop", match: "match_chime" };
  const players = new Map();
  let mode = "cook-in";
  let audible = false;
  let busy = false;
  let drag = null;
  let slide = 0;
  let frame = 0;
  // The vote count rolls to its new digit. A deck is short, so one digit is enough.
  const tally = $(".tally");
  $(".roll-wheel", tally).textContent = [...Array(10).keys()].join("\n");
  function showTally(count, total) {
    $(".roll-size", tally).textContent = count;
    $(".roll-wheel", tally).style.setProperty("--digit", count);
    $(".tally-total", tally).textContent = "/" + total + (mode === "cook-in" ? " recipes" : " dishes");
  }
  const photo = dish => "/home-media/" + dish.id + ".webp";
  const modeLabel = () => mode === "cook-in" ? "Cook In" : "Dine Out";

  function playCue(cue) {
    if (!audible) return;
    if (!players.has(cue)) players.set(cue, new Audio("/assets/sounds/" + cues[cue] + ".wav"));
    const player = players.get(cue);
    player.currentTime = 0;
    player.play().catch(() => {});
  }

  function celebrate() {
    if (prefersReducedMotion()) return;
    const colors = ["#ff6b35", "#ffd93d", "#ff6b9d", "#4ecdc4", "#fff", "#9b5de5"];
    const layer = $(".confetti");
    const travel = layer.clientWidth;
    for (let i = 0; i < 40; i++) {
      const piece = document.createElement("i");
      const side = i % 2 ? 1 : -1;
      const dx = side * travel * (.16 + Math.random() * .8);
      const dy = layer.clientHeight * (.35 + Math.random() * .58);
      piece.style.left = side > 0 ? "0" : "98%";
      piece.style.background = colors[i % colors.length];
      layer.append(piece);
      const flight = piece.animate([
        { transform: "translate(0, 0) rotate(0deg)", opacity: 0 },
        { opacity: 1, offset: .05 },
        { transform: 'translate(' + dx * .65 + 'px,' + -dy + 'px) rotate(170deg)', offset: .48, easing: "ease-in" },
        { transform: 'translate(' + dx + 'px,30px) rotate(480deg)', opacity: 0 },
      ], { duration: 1100 + Math.random() * 450, delay: Math.random() * 180, easing: "ease-out" });
      flight.onfinish = () => piece.remove();
    }
  }

  function createCard(dish, index) {
    const view = template.cloneNode(true);
    view.removeAttribute("id");
    view.tabIndex = 0;
    view.setAttribute("aria-label", "Dish card. Use the left arrow to pass or the right arrow to like.");
    const image = $(".dish-photo", view);
    image.fetchPriority = index === 0 ? "high" : "auto";
    image.src = photo(dish);
    $(".dish-name", view).textContent = dish.name;
    $(".dish-meta", view).textContent = dish.cookTime ? dish.cuisine + " · " + dish.cookTime : dish.restaurant + " · Sample place";
    $(".dish-detail", view).textContent = dish.description;
    $(".card-tag", view).textContent = modeLabel();
    const recipeButton = $(".card-recipe", view);
    recipeButton.hidden = !dish.recipe;
    recipeButton.addEventListener("click", () => { if (!busy && !frame) showRecipe(dish); });
    modes[mode].page.insertBefore(view, result);
    return view;
  }

  function resetPosition() {
    drag = null;
    card.classList.remove("dragging");
    card.style.transform = "";
    card.style.boxShadow = "";
    $(".stamp", card).style.opacity = "0";
  }

  function setResult(dish, match) {
    $(".matched-recipe", result).hidden = !match || !dish.recipe;
    $(".result-label", result).textContent = match ? "It’s a match" : "Round complete";
    const winner = mode === "cook-in" ? dish.name : dish.restaurant;
    $("h2", result).textContent = match ? winner : "Different tastes this round.";
    $("p", result).textContent = match ? "You and Alex both liked " + winner + "." : "You and Alex didn’t pick the same dinner. Try the deck again.";
    $(".result-art", result).style.backgroundImage = match ? 'url("' + photo(dish) + '")' : "";
  }

  function render() {
    const state = modes[mode];
    const { cards, votes } = state;
    const last = votes.at(-1);
    const match = last?.vote === "like" && alexLikes.has(last.dish.id);
    const ended = match || votes.length === cards.length;
    // Each dish keeps its own image and transform as it moves up the stack.
    result = $(".result", state.page);
    state.views ??= cards.map(createCard);
    const remaining = ended ? [] : state.views.slice(votes.length, votes.length + 3);
    if (card) {
      resetPosition();
      card.removeAttribute("id");
    }
    for (const view of state.views) {
      const depth = remaining.indexOf(view);
      view.hidden = depth < 0;
      view.inert = depth !== 0;
      view.setAttribute("aria-hidden", String(depth !== 0));
      view.dataset.depth = depth;
    }
    card = remaining[0];
    if (card) card.id = "dish";
    $(".confetti").replaceChildren();
    undo.disabled = !votes.length;
    all("[data-mode]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.mode === mode)));
    all("[data-vote]").forEach(button => { button.disabled = ended; });
    showTally(votes.length, cards.length);
    result.hidden = !ended;
    if (!ended) result.classList.remove("entering");
    result.inert = !ended;
    if (ended) {
      setResult(last?.dish, match);
      status.textContent = $(".result-label", result).textContent + ". " + $("p", result).textContent;
    } else {
      status.textContent = modeLabel() + ", card " + (votes.length + 1) + " of " + cards.length + ". " + cards[votes.length].name;
    }
  }

  function showDirection(direction, intensity) {
    card.dataset.direction = direction;
    const stamp = $(".stamp", card);
    stamp.textContent = direction === "like" ? "YUMMY" : "NOPE";
    stamp.style.opacity = intensity;
    const rgb = direction === "like" ? "72,225,156" : "255,95,85";
    card.style.boxShadow = 'inset 0 0 0 3px rgba(' + rgb + ',' + intensity + '), 0 0 0 3px rgba(' + rgb + ',' + intensity + ')';
  }

  async function vote(direction) {
    if (busy || frame || !card) return;
    busy = true;
    drag = null;
    const { cards, votes } = modes[mode];
    const dish = cards[votes.length];
    const isMatch = direction === "like" && alexLikes.has(dish.id);
    const focusInDeck = $(".demo-inner").contains(document.activeElement);
    const focusOnCard = card.contains(document.activeElement);
    $(".drag-hint").hidden = true;
    playCue(direction);
    showDirection(direction, 1);

    let flight;
    if (!prefersReducedMotion()) {
      const from = getComputedStyle(card).transform;
      const sign = direction === "like" ? 1 : -1;
      const width = card.offsetWidth;
      const startX = from === "none" ? 0 : new DOMMatrixReadOnly(from).m41;
      const endX = sign * (Math.max(width, sign * startX) + width * .35);
      if (isMatch || votes.length + 1 === cards.length) {
        setResult(dish, isMatch);
        result.classList.toggle("entering", isMatch);
        result.hidden = false;
      }
      deck.classList.add("advancing");
      flight = card.animate([
        { transform: from, opacity: 1 },
        { transform: 'translateX(' + endX + 'px) rotate(' + sign * 21 + 'deg)', opacity: 0 },
      ], { duration: 230, easing: "ease-in", fill: "forwards" });
      await flight.finished.catch(() => {});
    }
    votes.push({ dish, vote: direction });
    render();
    deck.classList.remove("advancing");
    flight?.cancel();
    busy = false;
    if (isMatch) { celebrate(); playCue("match"); }
    if (!result.hidden && focusInDeck) $(".restart", result).focus({ preventScroll: true });
    else if (focusOnCard) card?.focus({ preventScroll: true });
  }

  all("[data-vote]").forEach(button => button.addEventListener("click", () => vote(button.dataset.vote)));
  // Like the app, one 400 ms smoothstep drives the card pages, fill and label ink.
  // Reversals start from the current fraction. Keep both decks and votes mounted.
  function switchMode(next) {
    if (busy || drag || mode === next) return;
    cancelAnimationFrame(frame);
    // Coming back to a match shows it settled instead of playing it again.
    result.classList.remove("entering");
    mode = next;
    const from = slide;
    const to = mode === "cook-in" ? 0 : 1;
    const start = performance.now();
    render();
    for (const [key, state] of Object.entries(modes)) {
      state.page.hidden = false;
      state.page.inert = key !== mode;
    }
    function tick(now) {
      const t = prefersReducedMotion() || from === to ? 1 : Math.min(1, Math.max(0, (now - start) / 400));
      slide = from + (to - from) * t * t * (3 - 2 * t);
      demo.style.setProperty("--slide", slide);
      deck.classList.toggle("sliding", t < 1);
      if (t < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        frame = 0;
        for (const state of Object.values(modes)) state.page.hidden = state.page.inert;
      }
    }
    tick(start);
  }
  all("[data-mode]").forEach(button => button.addEventListener("click", () => switchMode(button.dataset.mode)));
  undo.addEventListener("click", () => {
    if (busy || frame || drag) return;
    modes[mode].votes.pop();
    render();
    if (undo.disabled) card?.focus({ preventScroll: true });
  });
  deck.addEventListener("click", event => {
    if (busy || frame || !result.contains(event.target)) return;
    if (event.target.closest(".matched-recipe")) showRecipe(modes[mode].votes.at(-1)?.dish);
    if (event.target.closest(".restart")) {
      modes[mode].votes = [];
      render();
      card?.focus({ preventScroll: true });
    }
  });
  sound.addEventListener("click", () => {
    audible = !audible;
    sound.setAttribute("aria-pressed", String(audible));
    sound.title = audible ? "Mute demo sound" : "Turn demo sound on";
    $("use", sound).setAttribute("href", audible ? "#i-speaker" : "#i-muted");
    if (!audible) players.forEach(player => player.pause());
  });

  deck.addEventListener("keydown", event => {
    if (event.target !== card) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    if (!event.repeat) vote(event.key === "ArrowRight" ? "like" : "pass");
  });
  deck.addEventListener("pointerdown", event => {
    if (!card?.contains(event.target) || event.target.closest("button") || busy || frame || !event.isPrimary || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    card.setPointerCapture(event.pointerId);
    card.classList.add("dragging");
  });
  deck.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    const x = event.clientX - drag.x;
    const y = event.clientY - drag.y;
    card.style.transform = 'translate(' + x + 'px,' + Math.max(-16, Math.min(16, y * .15)) + 'px) rotate(' + Math.max(-19, Math.min(19, x / 8)) + 'deg)';
    showDirection(x > 0 ? "like" : "pass", Math.min(1, Math.abs(x) / 85));
  });
  deck.addEventListener("pointerup", event => {
    if (drag?.id !== event.pointerId) return;
    const x = event.clientX - drag.x;
    const y = event.clientY - drag.y;
    if (Math.abs(x) > Math.min(68, card.clientWidth * .2) && Math.abs(x) > Math.abs(y)) vote(x > 0 ? "like" : "pass");
    else resetPosition();
  });
  deck.addEventListener("lostpointercapture", event => { if (drag?.id === event.pointerId) resetPosition(); });
  deck.addEventListener("pointercancel", event => { if (drag?.id === event.pointerId) resetPosition(); });

  // How a round goes: the step nearest the middle of the screen lights up and
  // the sticky phone shows its screen.
  const beats = all(".beat");
  const screens = all(".phone img");
  function showBeat(beat) {
    beats.forEach(other => other.classList.toggle("on", other === beat));
    screens.forEach(screen => screen.classList.toggle("on", screen.dataset.shot === beat.dataset.shot));
  }
  if (beats.length) showBeat(beats[0]);
  if ("IntersectionObserver" in window) {
    const beatObserver = new IntersectionObserver(entries => {
      const visible = entries.filter(entry => entry.isIntersecting);
      if (visible.length) showBeat(visible[0].target);
    }, { rootMargin: "-45% 0px -45% 0px" });
    beats.forEach(beat => beatObserver.observe(beat));
  }

  // Buttons give while held. Touch browsers apply :active late or not at all.
  document.addEventListener("pointerdown", event => {
    event.target.closest("button:enabled, .nav-cta, .store-badge, .coffee")?.classList.add("pressed");
  });
  for (const type of ["pointerup", "pointercancel"]) {
    document.addEventListener(type, () => all(".pressed").forEach(button => button.classList.remove("pressed")));
  }

  const dialog = $("#preview");
  const video = $("video", dialog);
  $("[data-preview]").addEventListener("click", event => {
    if (!dialog.showModal || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    dialog.showModal();
    if (!video.src) video.src = event.currentTarget.href;
    video.currentTime = 0;
    video.play().catch(() => {});
  });
  dialog.addEventListener("close", () => video.pause());

  const joinDialog = $("#join-dialog");
  const joinButton = $(".nav-join");
  const joinForm = $("form", joinDialog);
  const roomCode = $("#room-code");
  const roomError = $("#room-error");
  function clearRoomError() {
    roomCode.removeAttribute("aria-invalid");
    roomError.textContent = "";
  }
  joinButton.hidden = !joinDialog.showModal;
  joinButton.addEventListener("click", () => joinDialog.showModal());
  roomCode.addEventListener("input", clearRoomError);
  joinDialog.addEventListener("close", () => {
    joinForm.reset();
    clearRoomError();
  });
  joinForm.addEventListener("submit", event => {
    event.preventDefault();
    const code = roomCode.value.trim();
    if (!/^[a-zA-Z0-9]{6}$/.test(code)) {
      roomCode.setAttribute("aria-invalid", "true");
      roomError.textContent = "Use exactly 6 letters or numbers.";
      roomCode.focus();
      return;
    }
    joinDialog.close();
    // Browsers never send the fragment, so the code stays out of server logs.
    window.location.assign(joinForm.action + "#" + code.toUpperCase());
  });

  const recipeDialog = $("#recipe-dialog");
  const checked = new Set();
  function showRecipe(dish) {
    if (!dish?.recipe) return;
    $("#recipe-title").textContent = dish.name;
    $(".recipe-meta").textContent = dish.cookTime + " · Serves " + dish.servings;
    const ingredients = $(".ingredients");
    ingredients.replaceChildren();
    for (const group of dish.recipe.ingredients) {
      if (group.title) {
        const heading = document.createElement("h4");
        heading.textContent = group.title;
        ingredients.append(heading);
      }
      for (const item of group.items) {
        const label = document.createElement("label");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        const id = dish.id + "/" + item;
        checkbox.checked = checked.has(id);
        checkbox.addEventListener("change", () => {
          if (checkbox.checked) checked.add(id);
          else checked.delete(id);
        });
        const text = document.createElement("span");
        text.textContent = item;
        label.append(checkbox, text);
        ingredients.append(label);
      }
    }
    $(".steps").replaceChildren(...dish.recipe.steps.map(step => {
      const item = document.createElement("li");
      item.textContent = step;
      return item;
    }));
    recipeDialog.showModal();
    recipeDialog.scrollTop = 0;
  }

  all("dialog").forEach(modal => {
    $(".modal-bar button", modal).addEventListener("click", () => modal.close());
    modal.addEventListener("click", event => {
      if (event.target !== modal) return;
      const rect = modal.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) modal.close();
    });
  });

  const logoButton = $(".logo-play");
  const logo = $("video", logoButton);
  const styles = $(".launch .switcher");
  const choices = all("[data-animation]", styles);
  let selected = choices[0];
  let observer;

  function launch(choice = selected) {
    if (prefersReducedMotion()) return;
    observer?.disconnect();
    if (choice === selected && !logo.paused) return;
    selected = choice;
    choices.forEach(button => button.setAttribute("aria-pressed", String(button === selected)));
    const src = "/home-media/forks-" + selected.dataset.animation + ".mp4";
    if (logo.getAttribute("src") !== src || logo.error) logo.src = src;
    else logo.currentTime = 0;
    // Autoplay may be blocked on mobile. Leave the poster and allow a tap to retry.
    logo.play().catch(() => {});
  }

  function syncMotion() {
    logoButton.disabled = styles.hidden = prefersReducedMotion();
    if (logoButton.disabled && logo.hasAttribute("src")) {
      logo.removeAttribute("src");
      logo.load();
    }
  }
  window.matchMedia(motionQuery).addEventListener("change", syncMotion);
  syncMotion();
  choices.forEach(button => button.addEventListener("click", () => launch(button)));
  logoButton.addEventListener("click", () => launch());
  logoButton.addEventListener("pointerenter", event => {
    if (event.pointerType === "mouse") launch();
  });
  if ("IntersectionObserver" in window) {
    observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.intersectionRatio >= .5)) {
        observer.disconnect();
        launch();
      }
    }, { threshold: .5 });
    observer.observe(logoButton);
  }
  template.remove();
  $(".dish-photo", template).removeAttribute("src");
  all(".back-card", deck).forEach(view => view.remove());
  resultTemplate.remove();
  for (const [key, state] of Object.entries(modes)) {
    const page = document.createElement("div");
    page.className = "deck-page";
    page.style.setProperty("--page", key === "cook-in" ? 0 : 1);
    page.hidden = page.inert = key !== mode;
    page.append(resultTemplate.cloneNode(true));
    deck.append(page);
    state.page = page;
  }
  render();
  document.documentElement.classList.add("interactive");

  // Scrolling crosses out the hero's conversation. The hero is pinned for the
  // extra height of its track, and the last stretch holds the finished look.
  const hero = $(".hero");
  const track = $(".hero-track");
  let heroFrame = 0;
  function syncHero() {
    heroFrame = 0;
    const pinned = (track.offsetHeight - hero.offsetHeight) * .85;
    hero.style.setProperty("--scroll", pinned > 0 ? Math.max(0, Math.min(1, window.scrollY / pinned)) : 1);
  }
  const queueHero = () => { heroFrame ||= requestAnimationFrame(syncHero); };
  window.addEventListener("scroll", queueHero, { passive: true });
  window.addEventListener("resize", queueHero);
  syncHero();
})();
