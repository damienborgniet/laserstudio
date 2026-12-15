/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#15191F',
        panel: '#202630',
        panel2: '#262E39',
        accent: '#12D6C5',
        warn: '#F28A35',
        danger: '#E74C4C',
        ink: '#F3F5F7',
        muted: '#9BA6B5',
        line: '#343E4A'
      },
      fontFamily: { sans: ['Inter', 'Segoe UI', 'system-ui', 'sans-serif'] },
      boxShadow: { panel: '0 2px 10px rgba(0,0,0,.25)', glow: '0 0 18px rgba(18,214,197,.35)' }
    }
  },
  plugins: []
}
