/** @type {import('tailwindcss').Config} */
export default {
  content: ["./src/**/*.{astro,html,js,jsx,md,mdx,svelte,ts,tsx,vue}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        canvas: "var(--canvas)",
        surface: "var(--surface)",
        ink: "var(--text)",
        muted: "var(--text-muted)",
        accent: "var(--accent)",
        primary: {
          50: "#eef4f8",
          100: "#dce8f1",
          200: "#bdd4e4",
          300: "#94bdd4",
          400: "#6ca0be",
          500: "#477fa0",
          600: "#285b7a",
          700: "#214b65",
          800: "#1b3d52",
          900: "#142f40",
          950: "#0c1e2a",
        },
      },
      fontFamily: {
        sans: ["var(--font-ui)"],
        mono: ["var(--font-code)"],
      },
      borderRadius: {
        card: "var(--radius-card)",
        control: "var(--radius-control)",
      },
    },
  },
  plugins: [],
};
