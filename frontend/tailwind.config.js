/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Roboto", "system-ui", "sans-serif"],
      },
      colors: {
        google: {
          blue: "#4285F4",
          red: "#EA4335",
          yellow: "#FBBC05",
          green: "#34A853",
        },
        primary: {
          DEFAULT: "#1A73E8",
          hover: "#1765CC",
        },
        status: {
          danger: "#D93025",
          success: "#188038",
          warning: "#F9AB00",
          info: "#1A73E8",
        },
        brand: {
          panel: "#0B1A33",
        },
        dark: {
          bg: "#0B0F17",
          surface: "#111827",
          "surface-2": "#1A2232",
          border: "#2A3344",
          text: "#E8EAED",
          muted: "#9AA0A6",
        },
        light: {
          bg: "#F6F8FB",
          surface: "#FFFFFF",
          border: "#DADCE0",
          text: "#202124",
          muted: "#5F6368",
        },
      },
      borderRadius: {
        sm: "8px",
        md: "10px",
        lg: "12px",
      },
    },
  },
  plugins: [],
};
