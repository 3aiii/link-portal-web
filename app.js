// Renders the link cards from config.js and drives the mouse spotlight.
// Plain script (no modules) so index.html also works opened straight from disk.
(function () {
  "use strict";

  const config = window.PORTAL_CONFIG || { links: [] };
  const root = document.documentElement;

  if (config.accent) root.style.setProperty("--accent", config.accent);
  const accent = getComputedStyle(root).getPropertyValue("--accent").trim();

  // Inner SVG markup per icon name, 24x24 viewBox, stroke-drawn.
  const ICONS = {
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21.2l8.8-8.8a5.5 5.5 0 0 0 0-7.8z"></path>',
    users: '<path d="M17 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-3A3.5 3.5 0 0 0 7 18.5V20"></path><circle cx="12" cy="9" r="3"></circle><path d="M20 19v-1a3 3 0 0 0-2.2-2.9M16.5 6.2a3 3 0 0 1 0 5.6M4 19v-1a3 3 0 0 1 2.2-2.9M7.5 6.2a3 3 0 0 0 0 5.6"></path>',
    music: '<path d="M9 18V5l11-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="17" cy="16" r="3"></circle>',
    twitch: '<path d="M4 3h16v11l-4 4h-4l-3 3v-3H4z"></path><path d="M11 8v4M16 8v4"></path>',
    play: '<rect x="2" y="5" width="20" height="14" rx="4"></rect><path d="M10 9l5 3-5 3z" fill="currentColor"></path>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="M3 7l9 6 9-6"></path>',
  };
  // Brand logos (Simple Icons, 24x24 viewBox) -- solid shapes, drawn filled
  // instead of stroked. See tileIcon below.
  const BRANDS = {
    discord: '<path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"></path>',
    tiktok: '<path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"></path>',
    twitch: '<path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714Z"></path>',
    youtube: '<path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"></path>',
  };
  const ARROW = '<path d="M7 17L17 7M8 7h9v9"></path>';
  const LOCK = '<rect x="5" y="11" width="14" height="10" rx="2"></rect><path d="M8 11V8a4 4 0 0 1 8 0v3"></path>';
  const COPY = '<rect x="9" y="9" width="11" height="11" rx="2"></rect><path d="M5 15V6a2 2 0 0 1 2-2h9"></path>';

  // `fill` is a parameter rather than part of `attrs`: a second fill="" on the
  // same tag is ignored by the parser, so it couldn't be overridden that way.
  const svg = (size, inner, attrs, fill = "none") =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" ` +
    `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${attrs || ""}>${inner}</svg>`;

  // Icon for a grid card's tile: brand logos filled (a touch smaller, since
  // they run edge to edge of the viewBox), everything else stroked.
  const tileIcon = (name) =>
    BRANDS[name]
      ? svg(22, BRANDS[name], 'stroke-width="0"', "currentColor")
      : svg(24, ICONS[name] || ICONS.mail, 'stroke-width="2"');

  // The oversized logo cropped off a card's bottom-right corner.
  const markIcon = (name) =>
    `<span class="mark" aria-hidden="true">` +
    (BRANDS[name]
      ? svg(120, BRANDS[name], 'stroke-width="0"', "currentColor")
      : svg(120, ICONS[name] || ICONS.mail, 'stroke-width="1.4"')) +
    `</span>`;

  // What the card shows as its address: `handle` from config if given, else
  // the @name in the URL (TikTok, YouTube) or host + path (twitch.tv/0_phase).
  function handleOf(link) {
    if (link.handle) return link.handle;
    try {
      const u = new URL(link.url);
      const at = u.pathname.split("/").find((p) => p.startsWith("@"));
      return at || (u.hostname.replace(/^www\./, "") + u.pathname).replace(/\/$/, "");
    } catch {
      return "";
    }
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Opens off-site links in a new tab; "#" placeholders stay put.
  function linkAttrs(url) {
    const safe = /^(https?:|mailto:|#|\/)/i.test(url || "") ? url : "#";
    const external = /^https?:/i.test(safe);
    return `href="${esc(safe)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ""}`;
  }

  function featuredCard(link, delay) {
    return (
      `<a class="cd cd-featured in" ${linkAttrs(link.url)} style="animation-delay:${delay}s">` +
      markIcon(link.icon || "heart") +
      `<div class="tile" style="color:${accent}">${svg(28, ICONS[link.icon] || ICONS.heart, 'class="heart" stroke-width="1.5"', "currentColor")}</div>` +
      `<div class="text"><span class="title">${esc(link.title)}</span><span class="desc">${esc(link.desc)}</span></div>` +
      `<span class="handle">${esc(handleOf(link))}${svg(16, ARROW, 'class="arr" stroke-width="2.4"')}</span>` +
      `</a>`
    );
  }

  // A link with no real URL yet ("#" or missing) or marked `soon: true` shows
  // as a dimmed "coming soon" card that goes nowhere.
  const isSoon = (link) => !link.copy && (link.soon || !link.url || link.url === "#");

  function soonCard(link, delay) {
    const fg = !link.tileFg || link.tileFg === "accent" ? accent : link.tileFg;
    return (
      `<div class="cd cd-small cd-soon in" role="link" aria-disabled="true" tabindex="0" ` +
      `title="ยังไม่เปิดให้บริการ" style="animation-delay:${delay}s">` +
      `<div class="top">` +
      `<div class="tile" style="background:${esc(link.tileBg || "#3A2614")};color:${esc(fg)}">${tileIcon(link.icon)}</div>` +
      `<span class="soon-badge">${svg(11, LOCK, 'stroke-width="2.4"')}เร็วๆ นี้</span>` +
      `</div>` +
      `<div class="text"><span class="title">${esc(link.title)}</span>` +
      `<span class="desc soon-desc">${esc(link.desc)}</span><span class="desc soon-msg" aria-live="polite"></span></div>` +
      `</div>`
    );
  }

  function smallCard(link, delay) {
    if (isSoon(link)) return soonCard(link, delay);
    const fg = !link.tileFg || link.tileFg === "accent" ? accent : link.tileFg;
    const isCopy = Boolean(link.copy);
    // A copy card is a <button>: it does something on the page rather than
    // going anywhere, and shows the text itself in place of a description.
    // --brand drives the card's hover border, hard shadow and corner logo.
    const style = `animation-delay:${delay}s;--brand:${esc(fg)};--brand-bg:${esc(link.tileBg || "#3A2614")}`;
    const open = isCopy
      ? `<button type="button" class="cd cd-small cd-copy in" data-copy="${esc(link.copy)}" style="${style}">`
      : `<a class="cd cd-small in" ${linkAttrs(link.url)} style="${style}">`;
    const desc = isCopy
      ? `<span class="desc copy-text">${esc(link.copy)}</span><span class="desc copied-text" aria-live="polite"></span>`
      : `<span class="desc">${esc(link.desc)}</span>`;
    const meta = isCopy
      ? `<span class="handle">คัดลอก${svg(15, COPY, 'class="arr" stroke-width="2.2"')}</span>`
      : `<span class="handle go">${svg(18, ARROW, 'class="arr" stroke-width="2.4"')}</span>`;
    // the address goes under the description, where it always has room
    const address = isCopy ? "" : `<span class="handle address">${esc(handleOf(link))}</span>`;
    return (
      open +
      markIcon(link.icon) +
      `<div class="top">` +
      `<div class="tile">${tileIcon(link.icon)}</div>` +
      meta +
      `</div>` +
      `<div class="text"><span class="title">${esc(link.title)}</span>${desc}${address}</div>` +
      (isCopy ? `</button>` : `</a>`)
    );
  }

  // Entrance stagger: hero at 0-0.1s, then each card 80ms after the last.
  const featured = config.links.filter((l) => l.featured);
  const rest = config.links.filter((l) => !l.featured);
  let delay = 0.28;
  let html = "";
  for (const link of featured) {
    html += featuredCard(link, delay.toFixed(2));
    delay += 0.08;
  }
  if (rest.length) {
    html += '<div class="links-grid">';
    for (const link of rest) {
      html += smallCard(link, delay.toFixed(2));
      delay += 0.08;
    }
    html += "</div>";
  }
  document.getElementById("links").innerHTML = html;

  // Copy cards: copy the text, flash "คัดลอกแล้ว" in place of it for a moment.
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Clipboard API needs a secure context (https/localhost); opening
      // index.html from disk lands here, so fall back to execCommand.
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;opacity:0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    }
  }
  // Coming-soon cards: a little shake and "ยังไม่เปิดให้บริการ" in place of
  // the description, so a click doesn't just feel broken.
  function nudgeSoon(card) {
    card.querySelector(".soon-msg").textContent = "ยังไม่เปิดให้บริการ";
    card.classList.remove("nudge");
    void card.offsetWidth; // restart the shake
    card.classList.add("nudge", "told");
    clearTimeout(card._soonTimer);
    card._soonTimer = setTimeout(() => card.classList.remove("told"), 1800);
  }
  const linksEl = document.getElementById("links");
  linksEl.addEventListener("click", (e) => {
    const card = e.target.closest(".cd-soon");
    if (card) nudgeSoon(card);
  });
  linksEl.addEventListener("keydown", (e) => {
    const card = e.target.closest(".cd-soon");
    if (card && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      nudgeSoon(card);
    }
  });

  document.getElementById("links").addEventListener("click", async (e) => {
    const card = e.target.closest(".cd-copy");
    if (!card) return;
    const ok = await copyText(card.dataset.copy);
    card.querySelector(".copied-text").textContent = ok ? "คัดลอกแล้ว ✓" : "คัดลอกไม่ได้ — เลือกข้อความเอง";
    card.classList.add("copied");
    clearTimeout(card._copiedTimer);
    card._copiedTimer = setTimeout(() => card.classList.remove("copied"), 1600);
  });

  const footer = document.getElementById("footer");
  if (config.footer) footer.textContent = config.footer;
  footer.style.animationDelay = `${(delay + 0.07).toFixed(2)}s`;

  if (config.name) {
    document.title = config.name;
  }

  // ---------- time of day ----------
  // The sky follows the visitor's clock: a rosy sunrise, a pale gold day, the
  // orange sunset, then a cream moon with a few stars. Colours are 0..1 RGB;
  // the CSS sun uses them through custom properties, the 3D scene reads `sky`.
  // Preview any hour with ?hour=22.5 in the address.
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const blend = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  const warm = rgb(/^#[0-9a-f]{6}$/i.test(accent) ? accent : "#FF7A1A");
  const SKIES = {
    // hot, mid, low: the disc from top to bottom. rim, rim2: light round the
    // edges, sun side and far side. air: glow around it. key: front light.
    dawn: { hot: rgb("#FFE2B4"), mid: rgb("#FF9C7C"), low: rgb("#D45C78"), rim: rgb("#FF9F80"), rim2: rgb("#6A5AA0"), air: [0.95, 0.4, 0.34], key: rgb("#FFF0E6"), night: [0] },
    day: { hot: rgb("#FFF7D8"), mid: rgb("#FFD673"), low: rgb("#FFA23C"), rim: rgb("#FFC67A"), rim2: rgb("#7A6A8C"), air: [0.95, 0.58, 0.2], key: rgb("#FFF6E8"), night: [0] },
    dusk: { hot: rgb("#FFC66B"), mid: warm, low: blend(warm, [0.55, 0.06, 0], 0.4), rim: blend(warm, rgb("#FFB86C"), 0.22), rim2: rgb("#5A4A8C"), air: [1, 0.4, 0.1], key: rgb("#FFF1DF"), night: [0] },
    night: { hot: rgb("#FFFAEA"), mid: rgb("#FFEBC8"), low: rgb("#E3B78C"), rim: rgb("#EBC49A"), rim2: rgb("#4C568F"), air: [0.62, 0.42, 0.42], key: rgb("#DDD0CC"), night: [1] },
  };
  const HOURS = [[0, "night"], [4.8, "night"], [5.8, "dawn"], [7.5, "dawn"], [9.5, "day"], [15, "day"], [17, "dusk"], [19, "dusk"], [20, "night"], [24, "night"]];
  const askedHour = parseFloat(new URLSearchParams(location.search).get("hour"));
  const sky = {};
  function setSky() {
    const d = new Date();
    const h = askedHour >= 0 && askedHour <= 24 ? askedHour : d.getHours() + d.getMinutes() / 60;
    const i = Math.max(1, HOURS.findIndex(([at]) => at >= h));
    const [[t0, a], [t1, b]] = [HOURS[i - 1], HOURS[i]];
    for (const k in SKIES.dusk) sky[k] = blend(SKIES[a][k], SKIES[b][k], (h - t0) / (t1 - t0));
    sky.version = (sky.version || 0) + 1;
    const css = document.documentElement.style;
    for (const k of ["hot", "mid", "low", "air"]) css.setProperty(`--sky-${k}`, sky[k].map((v) => Math.round(v * 255)).join(", "));
    css.setProperty("--night", sky.night[0].toFixed(3));
  }
  setSky();
  setInterval(setSky, 60000);

  // Stars: two still layers of dots (they fade in at night, in CSS).
  for (const layer of document.querySelectorAll(".stars")) {
    layer.style.backgroundImage = Array.from({ length: 26 }, () => {
      const size = 0.6 + Math.random() * 0.9;
      return `radial-gradient(circle at ${(Math.random() * 100).toFixed(2)}% ${(Math.random() * 100).toFixed(2)}%, rgba(255, 240, 220, ${(0.35 + Math.random() * 0.6).toFixed(2)}) ${size.toFixed(1)}px, transparent ${(size + 0.7).toFixed(1)}px)`;
    }).join(",");
  }

  // ---------- poster ----------
  // The name is split into letters so the cat can sit in the dip: the pair of
  // neighbouring letters with the lowest tops (nearest the middle on a tie).
  // For "Esahp" that's "sa", between the tall E and h.
  const poster = document.getElementById("poster");
  const ballBtn = document.getElementById("ball");
  const word = document.getElementById("name");
  const chars = [...(config.name || word.textContent.trim())];
  word.setAttribute("aria-label", chars.join(""));
  word.innerHTML =
    chars.map((c, i) => `<span class="ch" aria-hidden="true" style="--i:${i}">${esc(c)}</span>`).join("") +
    '<span class="baseline" aria-hidden="true"></span>';
  const letters = [...word.querySelectorAll(".ch")];
  let perch = [];

  // Measures the letters (offset*, so running entrance animations don't
  // matter) and returns, in poster pixels, where the cat sits and where the
  // ball rests. cat3d.js calls it on every resize.
  function layoutPoster() {
    const em = parseFloat(getComputedStyle(word).fontSize);
    const row = document.getElementById("word-row");
    const ox = row.offsetLeft + word.offsetLeft;
    const oy = row.offsetTop + word.offsetTop;
    const mark = word.querySelector(".baseline");
    const baseline = oy + mark.offsetTop + mark.offsetHeight;
    const g = document.createElement("canvas").getContext("2d");
    g.font = '700 100px "Space Grotesk", sans-serif';
    const tops = chars.map((c) => g.measureText(c).actualBoundingBoxAscent / 100);
    let best = 0;
    let bestScore = Infinity;
    for (let i = 0; i < Math.max(1, chars.length - 1); i++) {
      const top = Math.max(tops[i], tops[i + 1] ?? 0);
      const score = top * 10 + Math.abs(i + 0.5 - (chars.length - 1) / 2) * 0.1;
      if (score < bestScore) [best, bestScore] = [i, score];
    }
    perch = letters.slice(best, best + 2);
    letters.forEach((l) => l.classList.toggle("perch", perch.includes(l)));
    const last = perch[perch.length - 1];
    const perchX = ox + (perch[0].offsetLeft + last.offsetLeft + last.offsetWidth) / 2;
    const perchY = baseline - Math.max(tops[best], tops[best + 1] ?? 0) * em;
    poster.style.setProperty("--px", `${perchX}px`);
    poster.style.setProperty("--py", `${perchY}px`);
    const d = ballBtn.offsetWidth;
    const end = letters[letters.length - 1];
    const ballX = ox + end.offsetLeft + end.offsetWidth + 0.05 * em + d / 2;
    ballBtn.style.left = `${ballX - d / 2}px`;
    ballBtn.style.top = `${baseline - d}px`;
    return { em, width: poster.offsetWidth, height: poster.offsetHeight, perchX, perchY, ballX, ballY: baseline - d / 2, ballR: d / 2,
      baseline, letters: letters.map((l) => ({ x: ox + l.offsetLeft, w: l.offsetWidth, perch: perch.includes(l) })) };
  }
  layoutPoster();
  document.fonts?.ready.then(layoutPoster);
  window.addEventListener("resize", layoutPoster);


  // Embers: fixed positions/sizes/timings from the design.
  const EMBERS = [
    [8, 4, "accent", 11, 0], [17, 3, "alt", 14, 3], [26, 5, "accent", 12, 6], [38, 3, "alt", 16, 1.5],
    [52, 4, "accent", 13, 8], [63, 3, "alt", 10, 4], [72, 5, "accent", 15, 2], [81, 3, "alt", 12, 7],
    [90, 4, "accent", 14, 5], [45, 2, "#FFD2A6", 9, 9],
  ];
  const embersEl = document.getElementById("embers");
  for (const [left, size, color, dur, wait] of EMBERS) {
    const span = document.createElement("span");
    span.className = "ember";
    const bg = color === "accent" ? "var(--accent)" : color === "alt" ? "var(--ember-alt)" : color;
    span.style.cssText = `left:${left}%;width:${size}px;height:${size}px;background:${bg};animation-duration:${dur}s;animation-delay:${wait}s`;
    embersEl.appendChild(span);
  }

  // fadeUp holds its end state (fill-mode both), and an animation's transform
  // outranks the :hover/:active ones, so the cards would never lift or press.
  // Dropping .in once the entrance is done hands transform back to CSS.
  document.addEventListener("animationend", (e) => {
    if (e.animationName === "fadeUp") e.target.classList.remove("in");
  });

  setupAvatar();

  // Spotlight follows the pointer; batched to one write per frame.
  const wrap = document.getElementById("wrap");
  let pending = null;
  wrap.addEventListener("mousemove", (e) => {
    const r = wrap.getBoundingClientRect();
    const x = Math.round(e.clientX - r.left);
    const y = Math.round(e.clientY - r.top);
    if (pending) return void (pending = [x, y]);
    pending = [x, y];
    requestAnimationFrame(() => {
      wrap.style.setProperty("--sx", `${pending[0]}px`);
      wrap.style.setProperty("--sy", `${pending[1]}px`);
      pending = null;
    });
  });

  // ---------- avatar: 3D cat, SVG cat as fallback ----------
  // Three.js (~600 KB) loads after the links are on screen, so it never holds
  // up the page. Until it's ready the avatar spot shows just the glow; if
  // anything fails (no WebGL, script error) the SVG cat comes back.
  function setupAvatar() {
    const avatar = document.getElementById("avatar");
    if (!avatar || !window.WebGLRenderingContext) return setupCat();

    const loadScript = (src) =>
      new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = src;
        s.onload = resolve;
        s.onerror = () => reject(new Error(`failed to load ${src}`));
        document.body.appendChild(s);
      });

    const fallBack = (err) => {
      console.warn(err);
      avatar.classList.remove("avatar-3d");
      setupCat();
    };

    avatar.classList.add("avatar-3d");
    loadScript("vendor/three.min.js")
      .then(() => loadScript("cat3d.js"))
      .then(() => {
        const ok =
          window.Cat3D &&
          window.Cat3D.mount({
            accent,
            poster,
            ball: ballBtn,
            hit: document.getElementById("cat-hit"),
            links: document.getElementById("links"),
            layout: layoutPoster,
            backdrop: document.getElementById("wrap"),
            chars,
            letters,
            sky,
            onFail: fallBack,
          });
        if (!ok) throw new Error("3D cat unavailable");
      })
      .catch(fallBack);
  }

  // ---------- cat ----------
  // Eyes and head follow the pointer; when the pointer goes quiet (or there
  // is none, on a phone) the cat looks around on its own. On top of that:
  // random blinks and ear twitches, wide pupils while a link is hovered, and
  // a happy face on hover / a boop with hearts on click.
  function setupCat() {
    const cat = document.getElementById("cat");
    const avatar = document.getElementById("avatar");
    const face = document.getElementById("avatar-face");
    if (!cat || !avatar) return;

    const head = cat.querySelector(".head");
    const pupils = cat.querySelectorAll(".pupil");
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const rand = (min, max) => min + Math.random() * (max - min);
    // Moods that just play once: set the class, clear it after `ms`.
    function flash(cls, ms) {
      cat.classList.remove(cls);
      void cat.getBoundingClientRect(); // restart the CSS animation if it was mid-way
      cat.classList.add(cls);
      setTimeout(() => cat.classList.remove(cls), ms);
    }

    // `x`/`y` in -1..1: where the cat is looking, relative to straight ahead.
    function look(x, y) {
      for (const p of pupils) p.style.transform = `translate(${(x * 2.6).toFixed(2)}px, ${(y * 2.2).toFixed(2)}px)`;
      head.style.transform = `translate(${(x * 1.6).toFixed(2)}px, ${(y * 1.2).toFixed(2)}px) rotate(${(x * 6).toFixed(2)}deg)`;
    }

    // ---- happy / boop (kept even with reduced motion: they're user-triggered) ----
    const canHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    let happyTimer = null;
    if (canHover) {
      avatar.addEventListener("pointerenter", () => cat.classList.add("happy"));
      avatar.addEventListener("pointerleave", () => {
        if (!happyTimer) cat.classList.remove("happy");
      });
    }
    const HEART = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21.2l8.8-8.8a5.5 5.5 0 0 0 0-7.8z"/></svg>';
    avatar.addEventListener("click", () => {
      cat.classList.add("happy");
      clearTimeout(happyTimer);
      happyTimer = setTimeout(() => {
        happyTimer = null;
        if (!(canHover && avatar.matches(":hover"))) cat.classList.remove("happy");
      }, 1400);
      if (reduceMotion) return;
      face.classList.remove("boop");
      void face.offsetWidth;
      face.classList.add("boop");
      for (let i = 0; i < 3; i++) {
        const h = document.createElement("span");
        h.className = "heart-pop";
        h.innerHTML = HEART;
        h.style.setProperty("--hx", `${Math.round(rand(-34, 34))}px`);
        h.style.setProperty("--hr", `${Math.round(rand(-25, 25))}deg`);
        h.style.animationDelay = `${i * 90}ms`;
        avatar.appendChild(h);
        setTimeout(() => h.remove(), 1300 + i * 90);
      }
    });

    // ---- excited pupils while a link card is hovered or focused ----
    const links = document.getElementById("links");
    const setExcited = (on) => cat.classList.toggle("excited", on);
    // Not for coming-soon cards -- nothing there to get excited about.
    links.addEventListener("pointerover", (e) => setExcited(!!e.target.closest(".cd:not(.cd-soon)")));
    links.addEventListener("pointerleave", () => setExcited(false));
    links.addEventListener("focusin", (e) => setExcited(!e.target.closest(".cd-soon")));
    links.addEventListener("focusout", () => setExcited(false));

    if (reduceMotion) return; // no idle motion beyond this point

    // ---- blinks: every 2.5-6s, sometimes a double ----
    (function scheduleBlink() {
      setTimeout(() => {
        flash("blink", 170);
        if (Math.random() < 0.25) setTimeout(() => flash("blink", 170), 260);
        scheduleBlink();
      }, rand(2500, 6000));
    })();

    // ---- ear twitches: one ear every 4-9s ----
    (function scheduleTwitch() {
      setTimeout(() => {
        flash(Math.random() < 0.5 ? "twitch-l" : "twitch-r", 400);
        scheduleTwitch();
      }, rand(4000, 9000));
    })();

    // ---- looking: follow the pointer, wander when it's idle ----
    let lastPointerAt = 0;
    let frame = 0;
    let target = [0, 0];
    window.addEventListener("pointermove", (e) => {
      lastPointerAt = Date.now();
      const r = avatar.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const dist = Math.hypot(dx, dy) || 1;
      // Full deflection once the pointer is ~250px away; gentler up close.
      const reach = Math.min(1, dist / 250);
      target = [(dx / dist) * reach, (dy / dist) * reach];
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; look(target[0], target[1]); });
    }, { passive: true });

    (function wander() {
      setTimeout(() => {
        if (Date.now() - lastPointerAt > 3500) {
          // Mostly glance somewhere, now and then settle back to the middle.
          if (Math.random() < 0.3) look(0, 0);
          else look(rand(-1, 1), rand(-0.6, 0.8));
        }
        wander();
      }, rand(1600, 3200));
    })();
  }
})();
