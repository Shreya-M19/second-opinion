/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "system-ui", "sans-serif"],
      },
      colors: {
        google: {
          blue: "#1A73E8",
          red: "#D93025",
          yellow: "#F9AB00",
          green: "#188038",
        },
        primary: {
          DEFAULT: "#1967D2",
          hover: "#1557B0",
          soft: "#E8F0FE",
        },
        status: {
          danger: "#C5221F",
          success: "#137333",
          warning: "#B06000",
          info: "#1967D2",
        },
        brand: {
          panel: "#EEF4FF",
        },
        light: {
          bg: "#F4F7FB",
          surface: "#FFFFFF",
          subtle: "#F8FAFC",
          border: "#E2E8F0",
          "border-strong": "#CBD5E1",
          text: "#0F172A",
          muted: "#475569",
        },
        viewport: {
          bg: "#090D16",
          stage: "#E9EEF5",
        },
      },
      borderRadius: {
        sm: "8px",
        md: "10px",
        lg: "14px",
      },
      boxShadow: {
        card: "0 1px 3px rgba(15, 23, 42, 0.05), 0 1px 2px rgba(15, 23, 42, 0.03)",
        elevated: "0 12px 32px -8px rgba(15, 23, 42, 0.10), 0 4px 12px -4px rgba(15, 23, 42, 0.05)",
      },
    },
  },
  plugins: [],
};
