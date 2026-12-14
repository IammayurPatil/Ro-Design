/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      boxShadow: { card: 'var(--shadow-card)' },
      // colour-mix lets the opacity modifiers (border-accent/50, bg-danger/10 ...) work on the theme's CSS variables
      colors: Object.fromEntries(
        ['surface', 'panel', 'border', 'frame', 'ink', 'muted', 'accent', 'accent-ink', 'danger'].map((name) => [
          name,
          `color-mix(in srgb, var(--${name}) calc(<alpha-value> * 100%), transparent)`,
        ]),
      ),
    },
  },
  plugins: [],
}
