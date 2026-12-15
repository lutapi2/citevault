import type { Config } from "tailwindcss";

function withAlpha(variableName: string): string {
  return `rgb(var(${variableName}) / <alpha-value>)`;
}

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        canvas: withAlpha("--cv-bg-canvas"),
        surface: {
          panel: withAlpha("--cv-surface-panel"),
          card: withAlpha("--cv-surface-card"),
          elevated: withAlpha("--cv-surface-elevated"),
          subtle: withAlpha("--cv-surface-subtle"),
        },
        ink: {
          primary: withAlpha("--cv-text-primary"),
          secondary: withAlpha("--cv-text-secondary"),
          muted: withAlpha("--cv-text-muted"),
        },
        accent: {
          50: withAlpha("--cv-accent-50"),
          100: withAlpha("--cv-accent-100"),
          200: withAlpha("--cv-accent-200"),
          400: withAlpha("--cv-accent-400"),
          500: withAlpha("--cv-accent-500"),
          600: withAlpha("--cv-accent-600"),
          700: withAlpha("--cv-accent-700"),
          900: withAlpha("--cv-accent-900"),
          contrast: withAlpha("--cv-accent-contrast"),
        },
        line: {
          subtle: withAlpha("--cv-border-subtle"),
          strong: withAlpha("--cv-border-strong"),
        },
        status: {
          "success-bg": withAlpha("--cv-success-bg"),
          "success-border": withAlpha("--cv-success-border"),
          "success-text": withAlpha("--cv-success-text"),
          "success-dot": withAlpha("--cv-success-dot"),
          "warning-bg": withAlpha("--cv-warning-bg"),
          "warning-border": withAlpha("--cv-warning-border"),
          "warning-text": withAlpha("--cv-warning-text"),
          "warning-dot": withAlpha("--cv-warning-dot"),
          "error-bg": withAlpha("--cv-error-bg"),
          "error-border": withAlpha("--cv-error-border"),
          "error-text": withAlpha("--cv-error-text"),
          "error-dot": withAlpha("--cv-error-dot"),
          "info-bg": withAlpha("--cv-info-bg"),
          "info-border": withAlpha("--cv-info-border"),
          "info-text": withAlpha("--cv-info-text"),
          "info-bar": withAlpha("--cv-info-bar"),
        },
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "-apple-system", "sans-serif"],
        display: ["var(--font-display)", "Georgia", "serif"],
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      borderRadius: {
        sm: "var(--cv-radius-sm)",
        md: "var(--cv-radius-md)",
        lg: "var(--cv-radius-lg)",
        xl: "var(--cv-radius-xl)",
        pill: "var(--cv-radius-pill)",
      },
      boxShadow: {
        panel: "var(--cv-shadow-panel)",
        card: "var(--cv-shadow-card)",
        elevated: "var(--cv-shadow-elevated)",
      },
    },
  },
  plugins: [],
};

export default config;
