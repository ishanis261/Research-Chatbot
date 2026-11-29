import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: "#F6F7F9",
        surface: {
          DEFAULT: "#FFFFFF",
          subtle: "#F9FAFB",
          muted: "#F1F3F7",
        },
        ink: {
          primary: "#172033",
          secondary: "#697386",
          muted: "#8792A2",
        },
        accent: {
          DEFAULT: "#635BFF",
          hover: "#5249F5",
          secondary: "#8B7CF6",
          soft: "#F0EFFD",
          border: "#D9D6FE",
        },
        border: {
          DEFAULT: "#E6E8EF",
          strong: "#D0D5E2",
        },
        status: {
          success: "#16A34A",
          successBg: "#F0FDF4",
          successBorder: "#BBF7D0",
          warning: "#F59E0B",
          warningBg: "#FFFBEB",
          warningBorder: "#FDE68A",
          error: "#DC2626",
          errorBg: "#FEF2F2",
          errorBorder: "#FECACA",
        },
      },
      fontFamily: {
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          '"Inter"',
          '"Segoe UI"',
          "Roboto",
          '"Helvetica Neue"',
          "Arial",
          "sans-serif",
        ],
        mono: [
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Monaco",
          "Consolas",
          "monospace",
        ],
      },
      boxShadow: {
        subtle: "0 1px 2px 0 rgba(23, 32, 51, 0.04)",
        card: "0 1px 3px 0 rgba(23, 32, 51, 0.05), 0 1px 2px -1px rgba(23, 32, 51, 0.03)",
        popover: "0 10px 25px -5px rgba(23, 32, 51, 0.08), 0 4px 10px -4px rgba(23, 32, 51, 0.04)",
      },
    },
  },
  plugins: [],
};
export default config;
