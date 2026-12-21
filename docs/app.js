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

})();
