(() => {
  "use strict";

  const root = document.documentElement;
  const isEnglish = root.lang.toLowerCase().indexOf("en") === 0;
  const themeKey = "wc-site-theme";
  const themeToggle = document.querySelector(".theme-toggle");
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  const applyTheme = (theme) => {
    const next = theme === "light" ? "light" : "dark";
    root.dataset.theme = next;

    if (themeMeta) {
      themeMeta.setAttribute("content", next === "light" ? "#f6f8fb" : "#05080f");
    }

    if (themeToggle) {
      const label = next === "light"
        ? (isEnglish ? "Switch to dark theme" : "切换到深色主题")
        : (isEnglish ? "Switch to light theme" : "切换到浅色主题");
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

  // Remember an explicit language choice so the boot script does not redirect again.
  document.querySelectorAll("[data-lang-switch]").forEach((link) => {
    link.addEventListener("click", () => {
      try {
        localStorage.setItem("wc-site-lang", link.dataset.langSwitch);
      } catch (error) {
        /* Storage may be unavailable; the link still switches the page. */
      }
    });
  });

  // Mobile navigation menu.
  const menuToggle = document.querySelector(".menu-toggle");
  const mobileMenu = document.getElementById("mobile-menu");

  const setMenu = (open) => {
    if (!menuToggle || !mobileMenu) return;
    mobileMenu.hidden = !open;
    menuToggle.setAttribute("aria-expanded", String(open));
    const label = open
      ? (isEnglish ? "Close menu" : "关闭菜单")
      : (isEnglish ? "Open menu" : "打开菜单");
    menuToggle.setAttribute("aria-label", label);
  };

  if (menuToggle && mobileMenu) {
    menuToggle.addEventListener("click", () => setMenu(mobileMenu.hidden));

    mobileMenu.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => setMenu(false));
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !mobileMenu.hidden) {
        setMenu(false);
        menuToggle.focus();
      }
    });

    const desktopQuery = window.matchMedia("(min-width: 1061px)");
    const closeOnDesktop = () => {
      if (desktopQuery.matches && !mobileMenu.hidden) setMenu(false);
    };
    if (typeof desktopQuery.addEventListener === "function") {
      desktopQuery.addEventListener("change", closeOnDesktop);
    }
  }

  // Copy the install command. The button labels come from the page language.
  document.querySelectorAll("[data-copy-target]").forEach((button) => {
    const target = document.getElementById(button.dataset.copyTarget);
    const label = button.querySelector("span");
    if (!target || !label) return;

    const originalLabel = label.textContent;
    const originalAria = button.getAttribute("aria-label") || originalLabel;
    const copiedLabel = button.dataset.copiedLabel || originalLabel;
    let resetTimer = null;

    const markCopied = () => {
      window.clearTimeout(resetTimer);
      label.textContent = copiedLabel;
      button.setAttribute("aria-label", copiedLabel);
      resetTimer = window.setTimeout(() => {
        label.textContent = originalLabel;
        button.setAttribute("aria-label", originalAria);
      }, 1800);
    };

    const fallbackCopy = (text) => {
      const helper = document.createElement("textarea");
      helper.value = text;
      helper.setAttribute("readonly", "");
      helper.style.position = "fixed";
      helper.style.opacity = "0";
      document.body.appendChild(helper);
      helper.select();
      let copied = false;
      try {
        copied = document.execCommand("copy");
      } catch (error) {
        copied = false;
      }
      document.body.removeChild(helper);
      return copied;
    };

    button.addEventListener("click", async () => {
      const text = target.textContent;
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          markCopied();
        } else if (fallbackCopy(text)) {
          markCopied();
        }
      } catch (error) {
        if (fallbackCopy(text)) markCopied();
      }
    });
  });

  // Promo film: start playback with sound, then leave the native controls in charge.
  Array.from(document.querySelectorAll("[data-film]")).forEach((filmRoot) => {
    const video = filmRoot.querySelector("[data-film-video]");
    const playButton = filmRoot.querySelector("[data-film-play]");
    if (!video || !playButton) return;

    const syncPlaybackState = () => {
      filmRoot.classList.toggle("is-playing", !video.paused && !video.ended);
    };

    playButton.addEventListener("click", () => {
      video.controls = true;
      filmRoot.classList.add("has-controls");
      const started = video.play();
      if (started && typeof started.catch === "function") {
        started.catch(() => {
          /* Keep the visible controls so playback can be started manually. */
        });
      }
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

  // Mark the current section in the desktop navigation.
  const navLinks = Array.from(document.querySelectorAll(".nav-links a[href^='#']"));
  const navSections = navLinks
    .map((link) => document.querySelector(link.getAttribute("href")))
    .filter(Boolean);

  if ("IntersectionObserver" in window && navSections.length) {
    const navObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          navLinks.forEach((link) => {
            const current = link.getAttribute("href") === `#${entry.target.id}`;
            link.classList.toggle("current", current);
            if (current) link.setAttribute("aria-current", "true");
            else link.removeAttribute("aria-current");
          });
        });
      },
      { rootMargin: "-40% 0px -50% 0px", threshold: 0 }
    );
    navSections.forEach((section) => navObserver.observe(section));
  }

  const year = document.getElementById("year");
  if (year) year.textContent = String(new Date().getFullYear());
})();
