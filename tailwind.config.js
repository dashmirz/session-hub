/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        primary: { DEFAULT: '#2196F3', dark: '#1976D2', light: '#42A5F5' },
        dark: { DEFAULT: '#0a0a0a', lighter: '#141414', card: '#1a1a1a', line: '#262626' },
      },
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['Cascadia Code', 'Consolas', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
}
