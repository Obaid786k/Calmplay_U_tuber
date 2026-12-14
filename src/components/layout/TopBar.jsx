import { useState } from "react";
import {
  SearchIcon,
  LinkIcon,
  FilmIcon,
  PanelIcon,
  MoonIcon,
  SunIcon,
  PasteIcon,
} from "@/components/icons";
import Logo from "@/components/layout/Logo";
import { useUi } from "@/features/ui/UiProvider";
import { useAddLinks } from "@/features/link-input/useAddLinks";
import { looksLikeLink } from "@/lib/youtubeUrl";
import { notify } from "@/lib/notify";
import { useSetting } from "@/features/settings/settingsRepo";
import { SEARCH_MIN_CHARS } from "@/config/app";
import InstallButton from "@/features/pwa/InstallButton";
import { useMedia } from "@/lib/useMedia";

// The theme button cycles through every theme in Settings order (without System):
// dark → light → dim → aurora → paper → dark. From System it starts again at Dark.
const NEXT_THEME = {
  dark: "light",
  light: "dim",
  dim: "aurora",
  aurora: "paper",
  paper: "dark",
  system: "dark",
};
const THEME_LABEL = {
  dark: "Dark",
  light: "Light",
  dim: "Dim",
  aurora: "Aurora",
  paper: "Paper",
  system: "System",
};
// Light-coloured themes show the sun icon, the rest the moon.
const LIGHT_THEMES = new Set(["light", "aurora", "paper"]);

// Phones: a tap anywhere on a field (its icon too, or the narrow field next to the one you're
// typing in) puts the cursor in it.
const focusField = (e) => {
  if (e.target.tagName !== "INPUT") e.currentTarget.querySelector("input")?.focus();
};

/** Header row: brand · one box with Search | Paste link · actions. */
export default function TopBar() {
  const { runSearch, focusMode, toggleFocus, rightOpen, toggleRight, closePage } =
    useUi();
  const addLinks = useAddLinks();
  const [autoSubmit] = useSetting("autoSubmitPaste");
  const [theme, setTheme] = useSetting("theme");
  const [q, setQ] = useState("");
  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState("");
  const [busy, setBusy] = useState(false);
  // Phones: one field — "Search or paste a link" (a link there plays / queues, as it always did),
  // with a Paste button that takes a copied YouTube link in one tap. Like an app's search bar.
  const narrow = useMedia("(max-width: 639.98px)");
  const canReadClipboard = typeof navigator !== "undefined" && !!navigator.clipboard?.readText;

  // After a search / link goes through, leave the box: keys are shortcuts again (Space, F, ←…),
  // instead of being typed into the box until you click somewhere else.
  const leaveBox = () => {
    const el = document.activeElement;
    if (el && (el.id === "search-input" || el.id === "link-input")) el.blur();
  };

  async function submitLink(text, mode = "auto") {
    if (!text.trim()) return null;
    setBusy(true);
    const r = await addLinks(text, mode);
    setBusy(false);
    if (r.ok) {
      setLink("");
      setLinkError("");
      leaveBox();
    } else if (r.message) setLinkError(r.message);
    return r;
  }

  async function submitSearch(e) {
    e.preventDefault();
    const text = q.trim().replace(/\s+/g, " ");
    if (!text) return;
    // A link typed into search plays (or queues) instead of wasting a search.
    if (looksLikeLink(text)) {
      setQ("");
      const r = await submitLink(text);
      // When it was queued, useAddLinks already shows "Added to queue".
      // (Phones: the one field is meant for links too — no need to say so.)
      if (r?.ok && r.played && !narrow) {
        notify.info("That looks like a link, so we played it", {
          id: "link-in-search",
        });
      }
      return;
    }
    if (text.length < SEARCH_MIN_CHARS) return;
    runSearch(text);
    leaveBox();
  }

  // Phones: a link pasted into the one field goes straight in (when "submit on paste" is on).
  function onSearchPaste(e) {
    if (!narrow) return;
    const pasted = e.clipboardData.getData("text");
    if (!autoSubmit || q.trim() || !looksLikeLink(pasted)) return;
    e.preventDefault();
    submitLink(pasted);
  }

  async function pasteFromClipboard() {
    let text = "";
    try {
      text = (await navigator.clipboard.readText()).trim();
    } catch {
      notify.info("Couldn't read what you copied", { id: "clipboard", detail: "Long-press the box and choose Paste." });
      return;
    }
    if (!text) {
      notify.info("Nothing copied yet", { id: "clipboard", detail: "Copy a YouTube link (Share → Copy link), then tap Paste." });
      return;
    }
    if (looksLikeLink(text)) { await submitLink(text); return; }
    setQ(text);
    document.getElementById("search-input")?.focus();
  }

  function onPaste(e) {
    const pasted = e.clipboardData.getData("text");
    if (!autoSubmit || link.trim() || !looksLikeLink(pasted)) return;
    e.preventDefault();
    submitLink(pasted);
  }

  return (
    <header className="flex h-16 shrink-0 sm:h-17 items-center gap-3 border-b border-line bg-panel px-3 sm:gap-4 sm:pl-4 sm:pr-5">
      <a
        href="/"
        onClick={(e) => {
          e.preventDefault();
          closePage();
        }}
        className="flex shrink-0 items-center gap-2.5 text-ink no-underline hover:no-underline lg:min-w-45"
        aria-label="Calmplay home"
      >
        <Logo nameClassName="hidden sm:inline" />
      </a>

      {/* In cinema mode (T) this bar is replaced by the cinema bar (features/player/Cinema.jsx). */}
      <div className="topbar-box chrome-fade relative mx-auto flex h-11 min-w-0 max-w-220 flex-1 items-stretch rounded-xl border border-line bg-surface">
        <form
          role="search"
          onSubmit={submitSearch}
          onClick={focusField}
          className="field flex min-w-0 flex-1 items-center gap-2.5 rounded-l-xl px-3.5 text-ink-muted"
        >
          <SearchIcon size={17} />
          <input
            id="search-input"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label={narrow ? "Search or paste a link" : "Search videos"}
            placeholder={narrow ? "Search or paste" : "Search videos"}
            onPaste={onSearchPaste}
            className="min-w-0 flex-1 border-0 bg-transparent text-sm text-ink outline-none"
            autoComplete="off"
            enterKeyHint="search"
          />
          <kbd className="hidden md:inline">/</kbd>
          {narrow && busy ? (
            <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-line-strong border-t-primary" aria-label="Adding" />
          ) : narrow && canReadClipboard && !q ? (
            <button type="button" className="ib ib-ghost field-paste" onClick={pasteFromClipboard} aria-label="Paste a copied link" title="Paste a copied link">
              <PasteIcon size={18} />
            </button>
          ) : null}
        </form>
        <div className={narrow ? "hidden" : "my-2.5 w-px bg-line-strong"} />
        <form
          hidden={narrow}
          onSubmit={(e) => {
            e.preventDefault();
            submitLink(link, e.nativeEvent.submitter?.dataset.mode || "auto");
          }}
          onClick={focusField}
          className="field flex min-w-0 flex-1 items-center gap-2.5 rounded-r-xl px-3.5 text-ink-muted"
        >
          <LinkIcon size={17} />
          <input
            id="link-input"
            value={link}
            onChange={(e) => {
              setLink(e.target.value);
              setLinkError("");
            }}
            onPaste={onPaste}
            onKeyDown={(e) => {
              if (e.key === "Enter" && e.shiftKey) {
                e.preventDefault();
                submitLink(link, "play");
              }
            }}
            aria-label="Paste a YouTube link"
            aria-invalid={!!linkError}
            aria-describedby={linkError ? "link-error" : undefined}
            placeholder="Paste link — plays now, or joins the queue"
            className="min-w-0 flex-1 border-0 bg-transparent text-sm text-ink outline-none"
            autoComplete="off"
            disabled={busy}
            enterKeyHint="go"
          />
          {busy ? (
            <span
              className="h-4 w-4 animate-spin rounded-full border-2 border-line-strong border-t-primary"
              aria-label="Adding"
            />
          ) : (
            <kbd className="hidden md:inline">L</kbd>
          )}
        </form>
        {linkError ? (
          <div
            id="link-error"
            role="alert"
            className="absolute right-0 top-[calc(100%+6px)] z-20 rounded-lg border border-line-strong bg-surface-raised px-3 py-1.5 text-xs text-warning shadow-float"
          >
            {linkError}
          </div>
        ) : null}
      </div>

      <div className="chrome-fade flex shrink-0 items-center justify-end gap-2 lg:min-w-45">
        <InstallButton compact />
        <button
          type="button"
          className="ib ib-md"
          onClick={() => setTheme(NEXT_THEME[theme] ?? "dark")}
          aria-label={`Theme: ${THEME_LABEL[theme]}. Switch to ${THEME_LABEL[NEXT_THEME[theme] ?? "dark"]}`}
          title={`Theme: ${THEME_LABEL[theme]}`}
        >
          {LIGHT_THEMES.has(theme) ? (
            <SunIcon size={18} />
          ) : (
            <MoonIcon size={18} />
          )}
        </button>
        <button
          type="button"
          className="ib ib-md"
          onClick={toggleFocus}
          aria-pressed={focusMode}
          aria-label="Cinema mode"
          title="Cinema mode  T"
        >
          <FilmIcon size={18} />
        </button>
        {!rightOpen || focusMode ? (
          <button
            type="button"
            className="ib ib-md"
            onClick={() => {
              if (focusMode) toggleFocus();
              else toggleRight();
            }}
            aria-label="Show panel"
            title="Show panel  ]"
          >
            <PanelIcon size={18} />
          </button>
        ) : null}
      </div>
    </header>
  );
}
