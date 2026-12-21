(() => {
  "use strict";

  const root = document.documentElement;
  const themeKey = "wc-site-theme";
  const themeToggle = document.querySelector(".theme-toggle");
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  const applyTheme = (theme) => {
    root.dataset.theme = theme;
    if (themeMeta) {
      themeMeta.setAttribute("content", theme === "light" ? "#f6f8fc" : "#05080f");
    }
    if (themeToggle) {
      const label = theme === "light" ? "切换到深色主题" : "切换到浅色主题";
      themeToggle.setAttribute("aria-label", label);
      themeToggle.setAttribute("title", label);
    }
  };

  let storedTheme = null;
  try {
    storedTheme = localStorage.getItem(themeKey);
  } catch (error) {
    storedTheme = null;
  }
  applyTheme(storedTheme === "light" ? "light" : "dark");

  const urlParams = new URLSearchParams(window.location.search);
  const themeParam = urlParams.get("theme");
  if (themeParam === "light" || themeParam === "dark") applyTheme(themeParam);

  if (themeToggle) {
    themeToggle.addEventListener("click", () => {
      const next = root.dataset.theme === "light" ? "dark" : "light";
      applyTheme(next);
      try {
        localStorage.setItem(themeKey, next);
      } catch (error) {
        /* Storage may be unavailable; the theme still applies for this page. */
      }
    });
  }

  // Remember an explicit language choice so IP detection does not override it.
  document.querySelectorAll("[data-lang-switch]").forEach((link) => {
    link.addEventListener("click", () => {
      try {
        localStorage.setItem("wc-site-lang", link.dataset.langSwitch);
      } catch (error) {
        /* Storage may be unavailable; navigation still switches the page. */
      }
    });
  });

  const menuToggle = document.querySelector(".menu-toggle");
  const mobileMenu = document.getElementById("mobile-menu");

  const closeMenu = () => {
    if (!mobileMenu || !menuToggle) return;
    mobileMenu.hidden = true;
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "打开菜单");
  };

  if (menuToggle && mobileMenu) {
    menuToggle.addEventListener("click", () => {
      const willOpen = mobileMenu.hidden;
      mobileMenu.hidden = !willOpen;
      menuToggle.setAttribute("aria-expanded", String(willOpen));
      menuToggle.setAttribute("aria-label", willOpen ? "关闭菜单" : "打开菜单");
    });

    mobileMenu.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", closeMenu);
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !mobileMenu.hidden) {
        closeMenu();
        menuToggle.focus();
      }
    });

    window.addEventListener("resize", () => {
      if (window.innerWidth > 860 && !mobileMenu.hidden) closeMenu();
    });
  }

  // Tabs for the interface preview.
  const tabs = Array.from(document.querySelectorAll(".demo-tab"));
  const panels = Array.from(document.querySelectorAll(".demo-panel"));
  const sidePanels = Array.from(document.querySelectorAll(".demo-side-panel"));

  const activateTab = (tab, focus = false) => {
    tabs.forEach((item) => {
      const selected = item === tab;
      item.classList.toggle("active", selected);
      item.setAttribute("aria-selected", String(selected));
      item.tabIndex = selected ? 0 : -1;
    });

    const panelId = tab.getAttribute("aria-controls");
    panels.forEach((panel) => {
      const selected = panel.id === panelId;
      panel.hidden = !selected;
    });

    const index = tabs.indexOf(tab);
    sidePanels.forEach((item, itemIndex) => {
      item.classList.toggle("active", itemIndex === index);
    });

    if (focus) tab.focus();
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => activateTab(tab));

    tab.addEventListener("keydown", (event) => {
      let targetIndex = null;
      if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        targetIndex = (index + 1) % tabs.length;
      } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        targetIndex = (index - 1 + tabs.length) % tabs.length;
      } else if (event.key === "Home") {
        targetIndex = 0;
      } else if (event.key === "End") {
        targetIndex = tabs.length - 1;
      }
      if (targetIndex !== null) {
        event.preventDefault();
        activateTab(tabs[targetIndex], true);
      }
    });
  });

  const tabParam = urlParams.get("tab");
  if (tabParam) {
    const initialTab = tabs.find((tab) => tab.id === `tab-${tabParam}`);
    if (initialTab) activateTab(initialTab);
  }

  // Copy the repository marker example.
  const copyButton = document.querySelector("[data-copy-target]");
  if (copyButton) {
    const originalMarkup = copyButton.innerHTML;
    let resetTimer = null;

    copyButton.addEventListener("click", async () => {
      const target = document.getElementById(copyButton.dataset.copyTarget);
      if (!target) return;
      const text = target.textContent;

      const markCopied = () => {
        window.clearTimeout(resetTimer);
        copyButton.classList.add("copied");
        copyButton.textContent = "已复制";
        resetTimer = window.setTimeout(() => {
          copyButton.classList.remove("copied");
          copyButton.innerHTML = originalMarkup;
        }, 1800);
      };

      try {
        await navigator.clipboard.writeText(text);
        markCopied();
      } catch (error) {
        const helper = document.createElement("textarea");
        helper.value = text;
        helper.setAttribute("readonly", "");
        helper.style.position = "fixed";
        helper.style.opacity = "0";
        document.body.appendChild(helper);
        helper.select();
        try {
          document.execCommand("copy");
          markCopied();
        } catch (fallbackError) {
          /* Leave the button unchanged when copying is unavailable. */
        }
        document.body.removeChild(helper);
      }
    });
  }

  // Reveal sections as they enter the viewport.
  const revealItems = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            observer.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
    );
    revealItems.forEach((item) => observer.observe(item));
  } else {
    revealItems.forEach((item) => item.classList.add("in"));
  }

  // Safety net: never leave content hidden if the observer is unavailable
  // or a headless renderer does not deliver intersection callbacks.
  window.setTimeout(() => {
    revealItems.forEach((item) => item.classList.add("in"));
  }, 1800);

  // Mark the current navigation item while scrolling.
  const navLinks = Array.from(document.querySelectorAll(".nav-links a"));
  const sections = navLinks
    .map((link) => {
      const id = link.getAttribute("href");
      return id && id.startsWith("#") ? document.querySelector(id) : null;
    })
    .filter(Boolean);

  if ("IntersectionObserver" in window && sections.length) {
    const navObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          navLinks.forEach((link) => {
            link.classList.toggle("current", link.getAttribute("href") === `#${entry.target.id}`);
          });
        });
      },
      { rootMargin: "-40% 0px -50% 0px", threshold: 0 }
    );
    sections.forEach((section) => navObserver.observe(section));
  }

  const year = document.getElementById("year");
  if (year) year.textContent = String(new Date().getFullYear());

  // Onboarding flows carousel: 3D stage, side arrows, auto-advance every 5 s.
  const flowRoot = document.querySelector("[data-flow-carousel]");
  if (flowRoot) {
    const track = flowRoot.querySelector("[data-flow-track]");
    const slides = Array.from(flowRoot.querySelectorAll("[data-flow-slide]"));
    const prev = flowRoot.querySelector("[data-flow-prev]");
    const next = flowRoot.querySelector("[data-flow-next]");
    const tabsWrap = flowRoot.querySelector("[data-flow-tabs]");
    const status = flowRoot.querySelector("[data-flow-status]");
    const bar = flowRoot.querySelector("[data-flow-progress]");
    const interval = Number(flowRoot.dataset.flowInterval || 5000);
    const tabLabel = flowRoot.dataset.flowTabLabel || "Scenario";

    if (track && slides.length && prev && next && tabsWrap && status && bar) {
      let index = 0;
      const pauseReasons = new Set();

      const syncPaused = () => {
        bar.classList.toggle("is-paused", pauseReasons.size > 0);
      };

      const setReason = (key, active) => {
        if (active) pauseReasons.add(key);
        else pauseReasons.delete(key);
        syncPaused();
      };

      const tabs = slides.map((slide, i) => {
        if (!slide.id) slide.id = `flow-slide-${i + 1}`;
        const tab = document.createElement("button");
        tab.type = "button";
        tab.className = "flow-tab";
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-controls", slide.id);
        tab.setAttribute("aria-selected", "false");
        tab.setAttribute("tabindex", "-1");
        tab.textContent = `${String(i + 1).padStart(2, "0")} ${slide.dataset.tab || tabLabel}`;
        tab.addEventListener("click", () => go(i));
        tabsWrap.appendChild(tab);
        return tab;
      });

      const arm = () => {
        bar.style.animationDuration = `${interval}ms`;
        bar.classList.remove("is-running", "is-paused");
        void bar.offsetWidth;
        bar.classList.add("is-running");
        syncPaused();
      };

      const render = () => {
        track.style.transform = `translateX(-${index * 100}%)`;
        slides.forEach((slide, i) => {
          const active = i === index;
          slide.setAttribute("aria-hidden", active ? "false" : "true");
          if (active) slide.removeAttribute("inert");
          else slide.setAttribute("inert", "");
        });
        tabs.forEach((tab, i) => {
          tab.setAttribute("aria-selected", i === index ? "true" : "false");
          tab.setAttribute("tabindex", i === index ? "0" : "-1");
        });
        status.textContent = `${String(index + 1).padStart(2, "0")} / ${String(slides.length).padStart(2, "0")}`;
        arm();
      };

      const go = (target) => {
        index = ((target % slides.length) + slides.length) % slides.length;
        render();
      };

      prev.addEventListener("click", () => go(index - 1));
      next.addEventListener("click", () => go(index + 1));

      bar.addEventListener("animationend", () => {
        index = (index + 1) % slides.length;
        render();
      });

      flowRoot.addEventListener("mouseenter", () => setReason("hover", true));
      flowRoot.addEventListener("mouseleave", () => setReason("hover", false));
      flowRoot.addEventListener("focusin", () => setReason("focus", true));
      flowRoot.addEventListener("focusout", (event) => {
        if (!flowRoot.contains(event.relatedTarget)) setReason("focus", false);
      });

      flowRoot.addEventListener("keydown", (event) => {
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          go(index - 1);
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          go(index + 1);
        }
      });

      let touchStartX = null;
      flowRoot.addEventListener("pointerdown", (event) => {
        if (event.pointerType === "touch") touchStartX = event.clientX;
      });
      flowRoot.addEventListener("pointerup", (event) => {
        if (touchStartX === null) return;
        const delta = event.clientX - touchStartX;
        if (Math.abs(delta) > 40) go(index + (delta < 0 ? 1 : -1));
        touchStartX = null;
      });

      document.addEventListener("visibilitychange", () => setReason("hidden", document.hidden));

      if ("IntersectionObserver" in window) {
        const observer = new IntersectionObserver(
          (entries) => setReason("offscreen", !entries[0].isIntersecting),
          { threshold: 0.25 }
        );
        observer.observe(flowRoot);
      }

      render();
    }
  }

  // Reading-progress bar at the top of the page.
  const progressBar = document.querySelector("[data-scroll-progress]");
  if (progressBar) {
    let progressFrame = null;
    const updateProgress = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const value = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      root.style.setProperty("--scroll", value.toFixed(4));
      progressBar.dataset.value = value.toFixed(4);
      progressFrame = null;
    };
    window.addEventListener(
      "scroll",
      () => {
        if (progressFrame === null) progressFrame = window.requestAnimationFrame(updateProgress);
      },
      { passive: true }
    );
    window.addEventListener("resize", updateProgress);
    updateProgress();
  }

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Count the key numbers up when they scroll into view.
  const counters = Array.from(document.querySelectorAll("[data-count]"));
  if (counters.length) {
    const animateCounter = (element) => {
      const target = Number(element.dataset.count);
      if (!Number.isFinite(target)) return;
      if (reducedMotion) {
        element.textContent = String(target);
        return;
      }
      const duration = 1100;
      const start = performance.now();
      const step = (now) => {
        const progress = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        element.textContent = String(Math.round(target * eased));
        if (progress < 1) window.requestAnimationFrame(step);
        else element.textContent = String(target);
      };
      element.textContent = "0";
      window.requestAnimationFrame(step);
    };

    if ("IntersectionObserver" in window && !reducedMotion) {
      const counterObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            animateCounter(entry.target);
            counterObserver.unobserve(entry.target);
          });
        },
        { threshold: 0.6 }
      );
      counters.forEach((counter) => counterObserver.observe(counter));
    } else {
      counters.forEach(animateCounter);
    }
  }

  // Pointer parallax on the hero mock-up.
  const hero = document.querySelector(".hero");
  if (hero && !reducedMotion && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    const layers = Array.from(hero.querySelectorAll(".mock-window, .float-card"));
    const depthOf = (element) => {
      if (element.classList.contains("mock-window")) return 0.35;
      if (element.classList.contains("float-cal")) return 1;
      if (element.classList.contains("float-git")) return -0.8;
      return 1.15;
    };
    let parallaxFrame = null;
    let pointerX = 0;
    let pointerY = 0;

    const applyParallax = () => {
      parallaxFrame = null;
      layers.forEach((layer) => {
        const depth = depthOf(layer);
        layer.style.translate = `${(pointerX * depth * 9).toFixed(2)}px ${(pointerY * depth * 7).toFixed(2)}px`;
      });
    };

    hero.addEventListener("pointermove", (event) => {
      const rect = hero.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointerX = (event.clientX - rect.left) / rect.width - 0.5;
      pointerY = (event.clientY - rect.top) / rect.height - 0.5;
      if (parallaxFrame === null) parallaxFrame = window.requestAnimationFrame(applyParallax);
    });

    hero.addEventListener("pointerleave", () => {
      pointerX = 0;
      pointerY = 0;
      if (parallaxFrame === null) parallaxFrame = window.requestAnimationFrame(applyParallax);
    });
  }

  // Promo film: click to play with sound, pause when scrolled out of view.
  Array.from(document.querySelectorAll("[data-film]")).forEach((filmRoot) => {
    const video = filmRoot.querySelector("[data-film-video]");
    const playButton = filmRoot.querySelector("[data-film-play]");
    if (!video || !playButton) return;

    const syncPlaybackState = () => {
      filmRoot.classList.toggle("is-playing", !video.paused && !video.ended);
    };

    playButton.addEventListener("click", () => {
      video.controls = true;
      const started = video.play();
      if (started && typeof started.catch === "function") started.catch(() => {});
    });

    video.addEventListener("play", syncPlaybackState);
    video.addEventListener("pause", syncPlaybackState);
    video.addEventListener("ended", syncPlaybackState);

    if ("IntersectionObserver" in window) {
      const filmObserver = new IntersectionObserver(
        (entries) => {
          if (entries[0].isIntersecting || video.paused) return;
          video.pause();
        },
        { threshold: 0.15 }
      );
      filmObserver.observe(filmRoot);
    }
  });

})();
