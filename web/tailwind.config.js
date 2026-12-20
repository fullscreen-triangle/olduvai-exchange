/** @type {import('tailwindcss').Config} */
const { fontFamily } = require("tailwindcss/defaultTheme");

module.exports = {
  content: ["./src/**/*.{js,ts,jsx,tsx}"],

  // ⭐ Not "class", and not "media": the `dark:` variant is switched off entirely.
  //
  // The site has one theme, near-black (`styles/globals.css`). If the variant still existed,
  // `dark:` classes would be authorable and would silently never match: styles that look
  // intentional in the source and do nothing in the browser. Disabling it makes any `dark:`
  // an unknown-variant build error instead.
  darkMode: [],

  theme: {
    extend: {
      fontFamily: {
        // The system's own type, as the extensions use. The name is kept for the classes
        // that carry it.
        mont: ["system-ui", "-apple-system", "Segoe UI", "Roboto", ...fontFamily.sans],
        mono: ["ui-monospace", "Cascadia Code", "Consolas", ...fontFamily.mono],
      },
      colors: {
        // The site's own near-black palette, from the variables in `styles/globals.css`:
        // `dark` is the page, `surface` a panel, `light` the text, `primary` the accent.
        dark: "rgb(var(--wash-rgb) / <alpha-value>)",
        surface: "rgb(var(--paper-rgb) / <alpha-value>)",
        surfaceHover: "rgb(var(--raise-rgb) / <alpha-value>)",
        border: "rgb(var(--line-rgb) / <alpha-value>)",
        light: "rgb(var(--ink-rgb) / <alpha-value>)",
        muted: "rgb(var(--muted-rgb) / <alpha-value>)",
        primary: "rgb(var(--accent-rgb) / <alpha-value>)",
        primaryDark: "rgb(var(--accent-rgb) / <alpha-value>)",
        wash: "rgb(var(--accent-wash-rgb) / <alpha-value>)",
        warn: "rgb(var(--warn-rgb) / <alpha-value>)",
        ok: "rgb(var(--ok-rgb) / <alpha-value>)",
      },
      animation: {
        "spin-slow": "spin 8s linear infinite",
        "fade-in": "fadeIn 0.5s ease-out both",
      },
      keyframes: {
        fadeIn: {
          from: { opacity: 0, transform: "translateY(6px)" },
          to: { opacity: 1, transform: "none" },
        },
      },
    },

    // The template inverted every breakpoint to `max-width`, which silently reverses what
    // `md:` means and traps anyone writing a new component against Tailwind's own docs.
    // Restored to the standard mobile-first direction.
    screens: {
      sm: "640px",
      md: "768px",
      lg: "1024px",
      xl: "1280px",
      "2xl": "1536px",
    },
  },

  plugins: [
    function ({ addVariant }) {
      addVariant("child", "& > *");
      addVariant("child-hover", "& > *:hover");
    },
  ],
};
