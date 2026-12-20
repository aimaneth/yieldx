import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: "var(--bg-canvas)",
        surface: "var(--bg-surface)",
        inset: "var(--bg-inset)",
        elevated: "var(--bg-elevated)",
        row: "var(--bg-row)",
        rowHover: "var(--bg-row-hover)",
        code: "var(--bg-code)",
        fg: "var(--fg-primary)",
        fgSecondary: "var(--fg-secondary)",
        fgMuted: "var(--fg-muted)",
        cta: "var(--cta-bg)",
        ctaFg: "var(--cta-fg)",
        ctaHover: "var(--cta-hover)",
        success: "var(--success)",
        danger: "var(--danger)",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "-apple-system", "sans-serif"],
        mono: ["var(--font-sans)", "system-ui", "-apple-system", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
