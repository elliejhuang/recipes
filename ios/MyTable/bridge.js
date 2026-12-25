/*
 * Injected by the iPhone app before the page loads. It replaces the browser's
 * SpeechRecognition, speechSynthesis and navigator.wakeLock with versions
 * backed by the app (NativeBridge.swift), keeping the same shapes the site
 * already uses (src/lib/voice/use-voice.ts, cook-screen.tsx). In Safari none
 * of this runs, so the site behaves exactly as before.
 */
(() => {
  if (window.__myTableNative) return;
  const post = (msg) => window.webkit.messageHandlers.myTable.postMessage(msg);
  const listeners = new Map();
  const utterances = new Map();
  const healthReads = new Map();
  let nextId = 1;

  const call = (fn, arg) => {
    try {
      if (typeof fn === "function") fn(arg);
    } catch (err) {
      setTimeout(() => {
        throw err;
      });
    }
  };

  window.__myTableNative = {
    // Apple Health, read only (src/lib/plan/health.ts). Resolves to { data } or { error }.
    readHealth() {
      return new Promise((resolve) => {
        const id = nextId++;
        healthReads.set(id, resolve);
        post({ type: "health.read", id });
      });
    },
    receive(e) {
      if (e.type === "health.result") {
        const resolve = healthReads.get(e.id);
        healthReads.delete(e.id);
        if (resolve) resolve(e.data ? { data: e.data } : { error: String(e.error || "not-allowed") });
        return;
      }
      if (e.type.startsWith("speak.")) {
        const u = utterances.get(e.id);
        if (!u) return;
        const type = e.type.slice("speak.".length);
        if (type !== "start") utterances.delete(e.id);
        if (type === "start") call(u.onstart, { type, utterance: u, muted: !!e.muted });
        else if (type === "end") call(u.onend, { type, utterance: u });
        else call(u.onerror, { type, utterance: u, error: "synthesis-failed", detail: String(e.detail ?? "") });
        return;
      }
      const r = listeners.get(e.id);
      if (!r) return;
      if (e.type === "result") {
        const alternative = { transcript: e.text, confidence: 1 };
        const result = [alternative];
        result.isFinal = !!e.isFinal;
        call(r.onresult, { results: [result], resultIndex: 0 });
      } else if (e.type === "alive") {
        call(r.onalive);
      } else if (e.type === "level") {
        call(r.onlevel, Number(e.level) || 0);
      } else if (e.type === "error") {
        call(r.onerror, { error: e.error });
      } else if (e.type === "end") {
        listeners.delete(e.id);
        r._id = 0;
        call(r.onend);
      }
    },
  };

  class NativeSpeechRecognition {
    constructor() {
      this.lang = "en-US";
      this.continuous = false;
      this.interimResults = true;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
      this.onalive = null;
      this.onlevel = null;
      this._id = 0;
    }
    start() {
      if (this._id) return;
      this._id = nextId++;
      listeners.set(this._id, this);
      post({ type: "listen.start", id: this._id, continuous: !!this.continuous, hints: Array.isArray(this.hints) ? this.hints.slice(0, 80).map(String) : [] });
    }
    stop() {
      if (this._id) post({ type: "listen.stop", id: this._id });
    }
    abort() {
      if (this._id) post({ type: "listen.abort", id: this._id });
    }
  }

  const define = (target, key, value) => {
    try {
      Object.defineProperty(target, key, { value, configurable: true, writable: true });
    } catch {
      /* leave the browser's own */
    }
  };
  define(window, "SpeechRecognition", NativeSpeechRecognition);
  define(window, "webkitSpeechRecognition", NativeSpeechRecognition);

  if (typeof window.SpeechSynthesisUtterance !== "function") {
    define(
      window,
      "SpeechSynthesisUtterance",
      class {
        constructor(text = "") {
          this.text = text;
          this.lang = "en-US";
          this.rate = 1;
          this.pitch = 1;
          this.volume = 1;
          this.voice = null;
          this.onstart = this.onend = this.onerror = null;
        }
      },
    );
  }

  const synth = {
    get speaking() {
      return utterances.size > 0;
    },
    pending: false,
    paused: false,
    onvoiceschanged: null,
    speak(u) {
      const id = nextId++;
      utterances.set(id, u);
      post({ type: "speak", id, text: String(u.text ?? ""), rate: Number(u.rate ?? 1), volume: Number(u.volume ?? 1) });
    },
    cancel() {
      utterances.clear();
      post({ type: "speak.cancel" });
    },
    pause() {},
    resume() {},
    // The app picks its own best English voice.
    getVoices: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
  define(window, "speechSynthesis", synth);

  const wakeLock = {
    async request() {
      post({ type: "awake", on: true });
      let released = false;
      return {
        type: "screen",
        get released() {
          return released;
        },
        async release() {
          if (released) return;
          released = true;
          post({ type: "awake", on: false });
        },
        addEventListener() {},
        removeEventListener() {},
      };
    },
  };
  define(navigator, "wakeLock", wakeLock);
  define(window, "print", () => post({ type: "print" }));

  // The page paints under the clock. A strip the height of the status bar keeps
  // scrolled text from showing through it; sheets and cook mode sit above it.
  if (typeof document !== "undefined" && document.adoptedStyleSheets && typeof CSSStyleSheet === "function") {
    const strip = new CSSStyleSheet();
    strip.replaceSync(`
      html::before {
        content: "";
        position: fixed;
        inset: 0 0 auto 0;
        height: env(safe-area-inset-top);
        z-index: 25;
        pointer-events: none;
        background: rgb(255 255 255 / 0.92);
        -webkit-backdrop-filter: blur(20px);
        backdrop-filter: blur(20px);
      }
      html:has(section.bg-sky-soft.min-h-dvh)::before { background: rgb(211 231 244 / 0.92); }
    `);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, strip];
  }
})();
