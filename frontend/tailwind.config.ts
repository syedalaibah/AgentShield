import type { Config } from "tailwindcss";
const config: Config = { content: ["./app/**/*.{js,ts,jsx,tsx}", "./components/**/*.{js,ts,jsx,tsx}"], theme: { extend: { colors: { ink: "#090812", panel: "#11101d", violet: "#9b7bff", mint: "#72e2c2" }, boxShadow: { glow: "0 0 70px rgba(139,92,246,.18)" }, fontFamily: { sans: ["Inter", "ui-sans-serif", "system-ui"] } } }, plugins: [] };
export default config;
