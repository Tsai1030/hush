import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: "var(--font-sans)",
        serif: "var(--font-serif)",
      },
      colors: {
        app: "var(--bg-app)",
        sidebar: "var(--bg-sidebar)",
        chat: "var(--bg-chat)",
        "bubble-peer": "var(--bg-bubble-peer)",
        "bubble-own": "var(--bg-bubble-own)",
        system: "var(--bg-system)",
        input: "var(--bg-input)",
        hover: "var(--bg-hover)",
        active: "var(--bg-active)",
        overlay: "var(--bg-overlay)",
        "quote-on-own": "var(--bg-quote-on-own)",
        "quote-on-peer": "var(--bg-quote-on-peer)",
        ink: {
          DEFAULT: "var(--text-primary)",
          muted: "var(--text-secondary)",
          subtle: "var(--text-tertiary)",
          own: "var(--text-on-own)",
          "own-soft": "var(--text-on-own-soft)",
          accent: "var(--text-on-accent)",
        },
        accent: {
          DEFAULT: "var(--accent)",
          strong: "var(--accent-strong)",
          soft: "var(--accent-soft)",
        },
        line: "var(--border)",
        "line-subtle": "var(--border-subtle)",
        presence: "var(--presence-online)",
        danger: {
          DEFAULT: "var(--danger)",
          soft: "var(--danger-soft)",
        },
      },
      borderRadius: {
        bubble: "var(--radius-bubble)",
        "bubble-tight": "var(--radius-bubble-tight)",
        card: "var(--radius-card)",
      },
      boxShadow: {
        "hush-sm": "var(--shadow-sm)",
        "hush-md": "var(--shadow-md)",
        "hush-lg": "var(--shadow-lg)",
      },
    },
  },
  plugins: [],
};

export default config;
